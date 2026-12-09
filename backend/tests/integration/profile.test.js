const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const app = require("../../src/app");
const database = require("../../src/config/database");
const runMigrations = require("../../src/database/migrate");

const runId = `${Date.now()}-${process.pid}`;
const emails = [`profile-${runId}@example.com`, `profile-other-${runId}@example.com`];
const password = "DeepLog2026";
let token;
let otherToken;

async function createSession(email, firstName) {
  await request(app).post("/api/v1/auth/register").send({ firstName, lastName: "Profile", email, password });
  const login = await request(app).post("/api/v1/auth/login").send({ email, password });
  return login.body.data.accessToken;
}

before(async () => {
  await runMigrations();
  token = await createSession(emails[0], "Marina");
  otherToken = await createSession(emails[1], "Ona");
});

after(async () => {
  await database.query("DELETE FROM users WHERE email = ANY($1::text[])", [emails]);
  await database.pool.end();
});

test("a profile is private and stores experience and sharing preference", async () => {
  const saved = await request(app).put("/api/v1/profile")
    .set("Authorization", `Bearer ${token}`)
    .send({
      bio: "Me interesan la fotografía submarina y los pecios.",
      certificationLevel: "advanced",
      divingSince: 2019,
      shareNameByDefault: true
    });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.profile.certificationLevel, "advanced");
  assert.equal(saved.body.data.profile.shareNameByDefault, true);

  const own = await request(app).get("/api/v1/profile").set("Authorization", `Bearer ${token}`);
  const other = await request(app).get("/api/v1/profile").set("Authorization", `Bearer ${otherToken}`);
  assert.equal(own.body.data.profile.bio, "Me interesan la fotografía submarina y los pecios.");
  assert.equal(other.body.data.profile.bio, null);
});

test("profile photo validates content and remains owner-only", async () => {
  const invalid = await request(app).put("/api/v1/profile/photo")
    .set("Authorization", `Bearer ${token}`)
    .attach("photo", Buffer.from("not an image"), { filename: "avatar.png", contentType: "image/png" });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, "INVALID_PROFILE_PHOTO");

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const uploaded = await request(app).put("/api/v1/profile/photo")
    .set("Authorization", `Bearer ${token}`)
    .attach("photo", png, { filename: "avatar.png", contentType: "image/png" });
  assert.equal(uploaded.status, 200);
  assert.equal(uploaded.body.data.profile.photoUrl, "/api/v1/profile/photo");

  const content = await request(app).get("/api/v1/profile/photo").set("Authorization", `Bearer ${token}`);
  assert.equal(content.status, 200);
  assert.equal(content.headers["content-type"], "image/png");
  const otherContent = await request(app).get("/api/v1/profile/photo").set("Authorization", `Bearer ${otherToken}`);
  assert.equal(otherContent.status, 404);

  const removed = await request(app).delete("/api/v1/profile/photo").set("Authorization", `Bearer ${token}`);
  assert.equal(removed.status, 204);
});

test("profile rejects unknown fields and future experience dates", async () => {
  const response = await request(app).put("/api/v1/profile")
    .set("Authorization", `Bearer ${token}`)
    .send({ shareNameByDefault: false, divingSince: 2099, ranking: 1 });
  assert.equal(response.status, 400);
});

test("replacing or deleting the profile photo removes the old file", async () => {
  const fs = require("fs/promises");
  const path = require("path");
  const env = require("../../src/config/env");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const storedKey = async () => (await database.query(
    "SELECT photo_storage_key FROM user_profiles p JOIN users u ON u.id = p.user_id WHERE u.email = $1",
    [emails[0]]
  )).rows[0]?.photo_storage_key;
  const upload = () => request(app).put("/api/v1/profile/photo")
    .set("Authorization", `Bearer ${token}`)
    .attach("photo", png, { filename: "avatar.png", contentType: "image/png" });

  assert.equal((await upload()).status, 200);
  const firstKey = await storedKey();
  assert.equal((await upload()).status, 200);
  const secondKey = await storedKey();
  assert.notEqual(secondKey, firstKey);
  await assert.rejects(fs.access(path.join(env.uploadsDir, firstKey)));
  await fs.access(path.join(env.uploadsDir, secondKey));

  const removed = await request(app).delete("/api/v1/profile/photo").set("Authorization", `Bearer ${token}`);
  assert.equal(removed.status, 204);
  assert.equal(await storedKey(), null);
  await assert.rejects(fs.access(path.join(env.uploadsDir, secondKey)));
  const again = await request(app).delete("/api/v1/profile/photo").set("Authorization", `Bearer ${token}`);
  assert.equal(again.status, 404);
  assert.equal(again.body.error.code, "PROFILE_PHOTO_NOT_FOUND");
});

test("dives before DeepLog shift every logbook number (U7)", async () => {
  const auth = (req) => req.set("Authorization", `Bearer ${token}`);
  const create = (name, date) => auth(request(app).post("/api/v1/dives"))
    .send({ name, date, durationMinutes: 40, maxDepthMeters: 12 });
  const older = await create("Primera en DeepLog", "2025-03-01");
  const newer = await create("Segunda en DeepLog", "2025-04-01");
  assert.equal(older.status, 201);
  assert.equal(newer.status, 201);
  const numbers = async () => (await auth(request(app).get("/api/v1/dives"))).body.data.dives
    .map((dive) => dive.diveNumber);
  assert.deepEqual(await numbers(), [2, 1]);

  const saved = await auth(request(app).put("/api/v1/profile"))
    .send({ shareNameByDefault: false, previousDives: 120 });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.profile.previousDives, 120);
  assert.deepEqual(await numbers(), [122, 121]);
  const detail = await auth(request(app).get(`/api/v1/dives/${older.body.data.dive.id}`));
  assert.equal(detail.body.data.dive.diveNumber, 121);

  // Another diver's count never touches these numbers.
  await request(app).put("/api/v1/profile").set("Authorization", `Bearer ${otherToken}`)
    .send({ shareNameByDefault: false, previousDives: 7 });
  assert.deepEqual(await numbers(), [122, 121]);

  // Deleting a dive renumbers the later ones: the number is calculated.
  assert.equal((await auth(request(app).delete(`/api/v1/dives/${older.body.data.dive.id}`))).status, 204);
  assert.deepEqual(await numbers(), [121]);

  const cleared = await auth(request(app).put("/api/v1/profile")).send({ shareNameByDefault: false, previousDives: null });
  assert.equal(cleared.body.data.profile.previousDives, null);
  assert.deepEqual(await numbers(), [1]);
});

test("the count of earlier dives must be a whole number from 0 to 99999", async () => {
  for (const previousDives of [-1, 100000, 2.5, "12"]) {
    const response = await request(app).put("/api/v1/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ shareNameByDefault: false, previousDives });
    assert.equal(response.status, 400, String(previousDives));
  }
});
