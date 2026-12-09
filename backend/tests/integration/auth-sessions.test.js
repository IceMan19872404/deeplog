const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");
const app = require("../../src/app");
const database = require("../../src/config/database");
const runMigrations = require("../../src/database/migrate");

const email = `sessions-${Date.now()}-${process.pid}@example.com`;
const password = "DeepLog2026";

function cookieValue(response, name) {
  const cookie = response.headers["set-cookie"]?.find((value) => value.startsWith(`${name}=`));
  return cookie?.split(";", 1)[0].slice(name.length + 1);
}

// Moves a rotation far enough into the past for the grace period to be over.
function leaveGracePeriod(refreshToken) {
  return database.query(
    "UPDATE auth_sessions SET revoked_at = NOW() - INTERVAL '31 seconds' WHERE token_hash = $1",
    [crypto.createHash("sha256").update(refreshToken).digest("hex")]
  );
}

async function openSession() {
  const response = await request(app).post("/api/v1/auth/login").send({ email, password });
  return credentials(response);
}

function credentials(response) {
  return {
    refresh: cookieValue(response, "deeplog_refresh"),
    csrf: cookieValue(response, "deeplog_csrf"),
    accessToken: response.body.data?.accessToken
  };
}

function send(path, { refresh, csrf }) {
  return request(app).post(`/api/v1/auth/${path}`)
    .set("Cookie", `deeplog_refresh=${refresh}; deeplog_csrf=${csrf}`)
    .set("X-CSRF-Token", csrf);
}

before(async () => {
  await runMigrations();
  const registration = await request(app).post("/api/v1/auth/register").send({
    firstName: "Session",
    lastName: "Tester",
    email,
    password
  });
  assert.equal(registration.status, 201);
});

after(async () => {
  await database.query("DELETE FROM users WHERE email = $1", [email]);
  await database.pool.end();
});

test("registering signs the new account in with its own session (U11)", async () => {
  const newEmail = `sessions-new-${Date.now()}-${process.pid}@example.com`;
  try {
    const registration = await request(app).post("/api/v1/auth/register").send({
      firstName: "Nueva", lastName: "Cuenta", email: newEmail, password
    });
    assert.equal(registration.status, 201);
    assert.equal(registration.headers["cache-control"], "no-store");
    assert.equal(registration.body.data.user.email, newEmail);
    assert.equal(registration.body.data.user.password_hash, undefined);
    const session = credentials(registration);
    assert.ok(session.accessToken && session.refresh && session.csrf);

    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${session.accessToken}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, newEmail);
    // The refresh cookie works like one from a login.
    assert.equal((await send("refresh", session)).status, 200);

    // A repeated email creates neither an account nor a session.
    const repeated = await request(app).post("/api/v1/auth/register").send({
      firstName: "Otra", lastName: "Vez", email: newEmail, password
    });
    assert.equal(repeated.status, 409);
    assert.equal(repeated.headers["set-cookie"], undefined);
  } finally {
    await database.query("DELETE FROM users WHERE email = $1", [newEmail]);
  }
});

test("login sets protected refresh and readable CSRF cookies", async () => {
  const login = await request(app).post("/api/v1/auth/login").send({ email, password });
  assert.equal(login.status, 200);
  const cookies = login.headers["set-cookie"];
  assert.equal(cookies.length, 2);
  assert.match(cookies.find((value) => value.startsWith("deeplog_refresh=")), /HttpOnly/);
  assert.match(cookies.find((value) => value.startsWith("deeplog_refresh=")), /SameSite=Strict/);
  assert.match(cookies.find((value) => value.startsWith("deeplog_refresh=")), /Path=\/api\/v1\/auth/);
  const csrfCookie = cookies.find((value) => value.startsWith("deeplog_csrf="));
  assert.doesNotMatch(csrfCookie, /HttpOnly/);
  assert.match(csrfCookie, /Path=\/(?:;|$)/);
});

test("refresh requires CSRF, rotates once, and detects token reuse", async () => {
  const login = await request(app).post("/api/v1/auth/login").send({ email, password });
  const refresh = cookieValue(login, "deeplog_refresh");
  const csrf = cookieValue(login, "deeplog_csrf");
  const cookieHeader = `deeplog_refresh=${refresh}; deeplog_csrf=${csrf}`;

  const missingCsrf = await request(app).post("/api/v1/auth/refresh").set("Cookie", cookieHeader);
  assert.equal(missingCsrf.status, 403);
  assert.equal(missingCsrf.body.error.code, "CSRF_VALIDATION_FAILED");

  const rotated = await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", cookieHeader)
    .set("X-CSRF-Token", csrf);
  assert.equal(rotated.status, 200);
  assert.notEqual(cookieValue(rotated, "deeplog_refresh"), refresh);
  assert.notEqual(cookieValue(rotated, "deeplog_csrf"), csrf);

  await leaveGracePeriod(refresh);
  const reused = await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", cookieHeader)
    .set("X-CSRF-Token", csrf);
  assert.equal(reused.status, 401);
  assert.equal(reused.body.error.code, "REFRESH_TOKEN_REUSED");

  const revokedAccess = await request(app)
    .get("/api/v1/auth/me")
    .set("Authorization", `Bearer ${rotated.body.data.accessToken}`);
  assert.equal(revokedAccess.status, 401);
});

test("logout revokes only the current session family", async () => {
  const first = await request(app).post("/api/v1/auth/login").send({ email, password });
  const second = await request(app).post("/api/v1/auth/login").send({ email, password });
  const refresh = cookieValue(first, "deeplog_refresh");
  const csrf = cookieValue(first, "deeplog_csrf");

  const logout = await request(app)
    .post("/api/v1/auth/logout")
    .set("Cookie", `deeplog_refresh=${refresh}; deeplog_csrf=${csrf}`)
    .set("X-CSRF-Token", csrf);
  assert.equal(logout.status, 204);

  const revoked = await request(app).get("/api/v1/auth/me")
    .set("Authorization", `Bearer ${first.body.data.accessToken}`);
  const stillActive = await request(app).get("/api/v1/auth/me")
    .set("Authorization", `Bearer ${second.body.data.accessToken}`);
  assert.equal(revoked.status, 401);
  assert.equal(stillActive.status, 200);
});

test("logout-all revokes every session family for the user", async () => {
  const first = await request(app).post("/api/v1/auth/login").send({ email, password });
  const second = await request(app).post("/api/v1/auth/login").send({ email, password });
  const firstRefresh = cookieValue(first, "deeplog_refresh");
  const firstCsrf = cookieValue(first, "deeplog_csrf");

  const response = await request(app)
    .post("/api/v1/auth/logout-all")
    .set("Authorization", `Bearer ${first.body.data.accessToken}`)
    .set("Cookie", `deeplog_refresh=${firstRefresh}; deeplog_csrf=${firstCsrf}`)
    .set("X-CSRF-Token", firstCsrf);
  assert.equal(response.status, 204);

  for (const accessToken of [first.body.data.accessToken, second.body.data.accessToken]) {
    const me = await request(app).get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${accessToken}`);
    assert.equal(me.status, 401);
  }
});

test("a token rotated seconds ago can be exchanged again, sequentially or at once", async () => {
  const session = await openSession();
  const answers = await Promise.all([send("refresh", session), send("refresh", session)]);
  assert.deepEqual(answers.map(({ status }) => status), [200, 200]);
  assert.equal((await send("refresh", session)).status, 200);
  for (const answer of answers) assert.equal((await send("refresh", credentials(answer))).status, 200);
});

test("the grace period is not extended by using it, and later reuse revokes every sibling", async () => {
  const session = await openSession();
  const first = credentials(await send("refresh", session));
  const sibling = credentials(await send("refresh", session));
  await leaveGracePeriod(session.refresh);
  const reused = await send("refresh", session);
  assert.equal(reused.status, 401);
  assert.equal(reused.body.error.code, "REFRESH_TOKEN_REUSED");
  for (const { accessToken } of [first, sibling]) {
    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${accessToken}`);
    assert.equal(me.status, 401);
  }
});

test("the grace period never reopens a session closed by logout", async () => {
  const session = await openSession();
  const current = credentials(await send("refresh", session));
  assert.equal((await send("logout", current)).status, 204);
  assert.equal((await send("refresh", session)).status, 401);
  assert.equal((await send("refresh", current)).status, 401);
});

test("only a rejected token clears the session cookies", async () => {
  const session = await openSession();
  const wrongCsrf = await send("refresh", session).set("X-CSRF-Token", "otro");
  assert.equal(wrongCsrf.status, 403);
  assert.equal(wrongCsrf.headers["set-cookie"], undefined);
  const rejected = await send("refresh", { refresh: "f".repeat(64), csrf: session.csrf });
  assert.equal(rejected.status, 401);
  assert.equal(rejected.headers["set-cookie"].length, 2);

  const original = database.pool.connect;
  database.pool.connect = async () => { throw new Error("database down"); };
  try {
    const down = await send("refresh", session);
    assert.equal(down.status, 500);
    assert.equal(down.headers["set-cookie"], undefined);
  } finally {
    database.pool.connect = original;
  }
  assert.equal((await send("refresh", session)).status, 200);
});
