// Logbook search and filters (GET /dives, GET /dives/filter-options, TD-045).
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const app = require("../../src/app");
const database = require("../../src/config/database");
const runMigrations = require("../../src/database/migrate");

const runId = `${Date.now()}-${process.pid}`;
const ownerEmail = `search-owner-${runId}@example.com`;
const otherEmail = `search-other-${runId}@example.com`;
const password = "DeepLog2026";

let ownerToken;
let otherToken;
// Owner's dives by key; diveNumber follows the date (piscina is nº 1).
const ids = {};

async function signIn(email, firstName) {
  const registered = await request(app).post("/api/v1/auth/register")
    .send({ firstName, lastName: "Search", email, password });
  assert.equal(registered.status, 201);
  const response = await request(app).post("/api/v1/auth/login").send({ email, password });
  assert.equal(response.status, 200);
  return response.body.data.accessToken;
}

async function createDive(token, dive) {
  const response = await request(app).post("/api/v1/dives")
    .set("Authorization", `Bearer ${token}`).send(dive);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.data.dive.id;
}

async function list(query, token = ownerToken) {
  const response = await request(app).get(`/api/v1/dives?${query}`)
    .set("Authorization", `Bearer ${token}`);
  return response;
}

// The keys of the owner's dives a query returns, in order.
async function found(query) {
  const response = await list(query);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const byId = Object.fromEntries(Object.entries(ids).map(([key, id]) => [id, key]));
  return response.body.data.dives.map((dive) => byId[dive.id] || `other:${dive.id}`);
}

before(async () => {
  await runMigrations();
  ownerToken = await signIn(ownerEmail, "Owner");
  otherToken = await signIn(otherEmail, "Other");

  ids.piscina = await createDive(ownerToken, {
    name: "Piscina de prácticas", date: "2023-01-10", durationMinutes: 20, maxDepthMeters: 5
  });
  ids.palos = await createDive(ownerToken, {
    name: "Cabo de Palos · Bajo de Dentro", date: "2024-08-15", durationMinutes: 60, maxDepthMeters: 35,
    diveCenter: "Naranjito", buddies: ["Ana"], comments: "Barracudas el 50% del tiempo",
    latitude: 37.63, longitude: -0.69, locationPrecision: "approximate"
  });
  ids.medes = await createDive(ownerToken, {
    name: "Illes Medes · Carall Bernat", date: "2025-06-01", durationMinutes: 45, maxDepthMeters: 28,
    diveCenter: "Centre d'Immersió Medes", buddies: ["José Peña"], comments: "Un mero enorme",
    latitude: 42.047, longitude: 3.225, locationPrecision: "exact"
  });
  ids.medesAgain = await createDive(ownerToken, {
    name: "Medes de nuevo", date: "2025-07-01", durationMinutes: 50, maxDepthMeters: 18,
    diveCenter: "centre d'immersio medes", buddies: ["jose pena", "Lucía"]
  });
  await createDive(otherToken, {
    name: "Illes Medes del otro", date: "2025-06-02", durationMinutes: 40, maxDepthMeters: 20,
    diveCenter: "Centre d'Immersió Medes", buddies: ["José Peña"], comments: "Un mero enorme",
    latitude: 42.047, longitude: 3.225, locationPrecision: "exact"
  });

  const reflection = await request(app).put(`/api/v1/dives/${ids.medes}/reflection`)
    .set("Authorization", `Bearer ${ownerToken}`).send({ wentWell: "Buena flotabilidad" });
  assert.equal(reflection.status, 200);
  // A photo row is enough for the filter; no file is read.
  await database.query(
    `INSERT INTO dive_photos (dive_id, storage_key, original_name, mime_type, size_bytes)
     VALUES ($1, $2, 'mero.jpg', 'image/jpeg', 100)`,
    [ids.medes, `search-test-${runId}.jpg`]
  );
});

after(async () => {
  await database.query("DELETE FROM users WHERE email = ANY($1::text[])", [[ownerEmail, otherEmail]]);
  await database.pool.end();
});

test("text search ignores accents and case across name, centre, comments and buddies", async () => {
  assert.deepEqual(await found("q=MEDES"), ["medesAgain", "medes"]);
  assert.deepEqual(await found("q=pr%C3%81CTICAS"), ["piscina"]); // "prÁCTICAS"
  assert.deepEqual(await found("q=naranjito"), ["palos"]);
  assert.deepEqual(await found("q=mero"), ["medes"]);
  assert.deepEqual(await found("q=jos%C3%A9"), ["medesAgain", "medes"]); // buddies "José Peña" and "jose pena"
  assert.deepEqual(await found("q=lucia"), ["medesAgain"]);
  assert.deepEqual(await found("q=immersio"), ["medesAgain", "medes"]);
});

test("every word of the search must match somewhere", async () => {
  assert.deepEqual(await found("q=medes%20mero"), ["medes"]);
  assert.deepEqual(await found("q=medes%20ana"), []);
  assert.deepEqual(await found("q=%20%20palos%20%20"), ["palos"]);
});

test("LIKE wildcards in the search are taken literally", async () => {
  assert.deepEqual(await found("q=%25"), ["palos"]); // "%": only the comment with "50%"
  assert.deepEqual(await found("q=_"), []);
  assert.deepEqual(await found("q=%5C"), []); // "\"
});

test("results keep the logbook number and report filtered and full totals", async () => {
  const response = await list("q=medes&limit=1&page=2");
  assert.equal(response.status, 200);
  assert.equal(response.body.data.dives[0].id, ids.medes);
  assert.equal(response.body.data.dives[0].diveNumber, 3);
  assert.deepEqual(response.body.meta, { page: 2, limit: 1, total: 2, totalPages: 2, logbookTotal: 4 });

  const empty = await list("q=nada-coincide");
  assert.deepEqual(empty.body.meta, { page: 1, limit: 20, total: 0, totalPages: 0, logbookTotal: 4 });
});

test("centre: exact (accents and case ignored) and the old partial match", async () => {
  assert.deepEqual(await found(`center=${encodeURIComponent("Centre d'Immersió Medes")}`), ["medesAgain", "medes"]);
  assert.deepEqual(await found("center=Medes"), []);
  assert.deepEqual(await found("diveCenter=medes"), ["medesAgain", "medes"]);
  assert.deepEqual(await found("diveCenter=NARAN"), ["palos"]);
});

test("buddy matches the whole name, accents and case ignored", async () => {
  assert.deepEqual(await found(`buddy=${encodeURIComponent("JOSE PEÑA")}`), ["medesAgain", "medes"]);
  assert.deepEqual(await found("buddy=Ana"), ["palos"]);
  assert.deepEqual(await found("buddy=An"), []);
});

test("date, depth and duration ranges are inclusive", async () => {
  assert.deepEqual(await found("dateFrom=2024-08-15&dateTo=2025-06-01"), ["medes", "palos"]);
  assert.deepEqual(await found("minDepth=18&maxDepth=28"), ["medesAgain", "medes"]);
  assert.deepEqual(await found("minDuration=45&maxDuration=50"), ["medesAgain", "medes"]);
  assert.deepEqual(await found("maxDuration=20"), ["piscina"]);
});

test("photos and reflection filters work both ways", async () => {
  assert.deepEqual(await found("hasPhotos=true"), ["medes"]);
  assert.deepEqual(await found("hasPhotos=0"), ["medesAgain", "palos", "piscina"]);
  assert.deepEqual(await found("hasReflection=1"), ["medes"]);
  assert.deepEqual(await found("hasReflection=false"), ["medesAgain", "palos", "piscina"]);
});

test("near keeps only located dives within the great-circle radius", async () => {
  assert.deepEqual(await found("near=42.04,3.22,5"), ["medes"]);
  assert.deepEqual(await found("near=37.6,-0.7,10"), ["palos"]);
  // Medes is ~350 km and Cabo de Palos ~270 km from 40,0.
  assert.deepEqual(await found("near=40,0,400"), ["medes", "palos"]);
  assert.deepEqual(await found("near=40,0,300"), ["palos"]);
  assert.deepEqual(await found("near=0,0,1"), []);
});

test("sort orders by date, depth or duration with stable ties", async () => {
  assert.deepEqual(await found(""), ["medesAgain", "medes", "palos", "piscina"]);
  assert.deepEqual(await found("sort=date-asc"), ["piscina", "palos", "medes", "medesAgain"]);
  assert.deepEqual(await found("sort=depth-desc"), ["palos", "medes", "medesAgain", "piscina"]);
  assert.deepEqual(await found("sort=duration-desc"), ["palos", "medesAgain", "medes", "piscina"]);
});

test("filters combine with each other, with sort and with pagination", async () => {
  assert.deepEqual(await found("q=medes&hasPhotos=true&minDepth=20"), ["medes"]);
  assert.deepEqual(await found("q=medes&sort=depth-desc"), ["medes", "medesAgain"]);
  assert.deepEqual(await found("near=40,0,400&dateFrom=2025-01-01&hasReflection=true"), ["medes"]);
  assert.deepEqual(await found(`buddy=Lucia&center=${encodeURIComponent("CENTRE D'IMMERSIO MEDES")}&maxDepth=20`), ["medesAgain"]);
  const page = await list("minDepth=10&sort=duration-desc&limit=2&page=2");
  assert.deepEqual(page.body.data.dives.map((dive) => dive.id), [ids.medes]);
  assert.equal(page.body.meta.total, 3);
});

test("each user only searches their own dives", async () => {
  const other = await list("q=medes", otherToken);
  assert.equal(other.status, 200);
  assert.deepEqual(other.body.data.dives.map((dive) => dive.name), ["Illes Medes del otro"]);
  assert.equal(other.body.data.dives[0].diveNumber, 1);
  assert.deepEqual(other.body.meta, { page: 1, limit: 20, total: 1, totalPages: 1, logbookTotal: 1 });

  const otherNear = await list("near=42.04,3.22,5&buddy=Jos%C3%A9%20Pe%C3%B1a", otherToken);
  assert.equal(otherNear.body.data.dives.length, 1);
  assert.deepEqual(await found("q=otro"), []);
});

test("invalid search parameters are rejected", async () => {
  for (const query of [
    "near=42,3", "near=100,3,10", "near=42,190,10", "near=42,3,0", "near=a,b,c",
    "minDuration=50&maxDuration=40", "minDuration=0", "sort=name", "hasPhotos=yes",
    `q=${"x".repeat(101)}`, "q=", "center=", "buddy=", "unknown=1"
  ]) {
    const response = await list(query);
    assert.equal(response.status, 400, query);
    assert.equal(response.body.error.code, "VALIDATION_ERROR", query);
  }
});

test("filter options list the user's own centres and buddies with their counts", async () => {
  const response = await request(app).get("/api/v1/dives/filter-options")
    .set("Authorization", `Bearer ${ownerToken}`);
  assert.equal(response.status, 200);
  const { centers, buddies } = response.body.data.filterOptions;
  assert.deepEqual(centers.map(({ name, total }) => [name, total]).sort(), [
    ["Centre d'Immersió Medes", 1], ["Naranjito", 1], ["centre d'immersio medes", 1]
  ].sort());
  assert.deepEqual(buddies.map(({ name, total }) => [name, total]).sort(), [
    ["Ana", 1], ["José Peña", 1], ["Lucía", 1], ["jose pena", 1]
  ].sort());

  const other = await request(app).get("/api/v1/dives/filter-options")
    .set("Authorization", `Bearer ${otherToken}`);
  assert.deepEqual(other.body.data.filterOptions, {
    centers: [{ name: "Centre d'Immersió Medes", total: 1 }],
    buddies: [{ name: "José Peña", total: 1 }]
  });

  const anonymous = await request(app).get("/api/v1/dives/filter-options");
  assert.equal(anonymous.status, 401);
});
