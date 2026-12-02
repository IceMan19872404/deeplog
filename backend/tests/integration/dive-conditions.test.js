// Conditions, gas and air consumption (TD-046): validation in the API and in
// the database, the calculation in every read, sharing and the export.
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const app = require("../../src/app");
const database = require("../../src/config/database");
const runMigrations = require("../../src/database/migrate");

const runId = `${Date.now()}-${process.pid}`;
const email = `integration-conditions-${runId}@example.com`;
const password = "DeepLog2026";
let token;
let userId;

const essentials = { name: "Condiciones", date: "2026-10-01", durationMinutes: 50, maxDepthMeters: 20 };
const conditions = {
  entryTime: "09:15",
  waterTemperatureC: 18.5,
  airTemperatureC: 22,
  visibilityMeters: 22,
  currentStrength: "moderate",
  entryType: "boat",
  startPressureBar: 200,
  endPressureBar: 50,
  gasType: "nitrox",
  oxygenPercent: 32,
  averageDepthMeters: 10
};

const auth = (call) => call.set("Authorization", `Bearer ${token}`);
const createDive = (body) => auth(request(app).post("/api/v1/dives")).send(body);

before(async () => {
  await runMigrations();
  const registered = await request(app).post("/api/v1/auth/register")
    .send({ firstName: "Conditions", lastName: "Integration", email, password });
  assert.equal(registered.status, 201);
  userId = registered.body.data.user.id;
  const login = await request(app).post("/api/v1/auth/login").send({ email, password });
  token = login.body.data.accessToken;
});

after(async () => {
  await database.query("DELETE FROM users WHERE email = $1", [email]);
  await database.pool.end();
});

test("a dive without any of the new fields is still accepted and reads them as null", async () => {
  const response = await createDive(essentials);
  assert.equal(response.status, 201);
  const dive = response.body.data.dive;
  for (const field of Object.keys(conditions)) assert.equal(dive[field], null, field);
  assert.equal(dive.airConsumption, null);
});

test("conditions and gas are stored and the air consumption is worked out", async () => {
  const created = await createDive({ ...essentials, cylinderVolumeLiters: 12, waterType: "salt", ...conditions });
  assert.equal(created.status, 201);
  const dive = created.body.data.dive;
  for (const [field, value] of Object.entries(conditions)) assert.equal(dive[field], value, field);
  // (200 − 50) × 12 ÷ (50 × (1 + 10 / 10)) = 18 L/min.
  assert.deepEqual(dive.airConsumption, { litersPerMinute: 18, averageDepthMeters: 10, averageDepthEstimated: false });

  const read = await auth(request(app).get(`/api/v1/dives/${dive.id}`));
  assert.deepEqual(read.body.data.dive.airConsumption, dive.airConsumption);
  assert.equal(read.body.data.dive.entryTime, "09:15");

  // Without the average depth the profile estimate is used and flagged.
  const { averageDepthMeters: _ignored, ...withoutAverage } = conditions;
  const updated = await auth(request(app).put(`/api/v1/dives/${dive.id}`))
    .send({ ...essentials, cylinderVolumeLiters: 12, ...withoutAverage });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.dive.averageDepthMeters, null);
  assert.equal(updated.body.data.dive.airConsumption.averageDepthEstimated, true);
  assert.ok(updated.body.data.dive.airConsumption.litersPerMinute > 0);

  // A full PUT without them clears every condition.
  const cleared = await auth(request(app).put(`/api/v1/dives/${dive.id}`)).send(essentials);
  assert.equal(cleared.body.data.dive.startPressureBar, null);
  assert.equal(cleared.body.data.dive.gasType, null);
  assert.equal(cleared.body.data.dive.airConsumption, null);
});

test("incoherent conditions are rejected with the field that explains why", async () => {
  const cases = [
    [{ startPressureBar: 200 }, "endPressureBar"],
    [{ startPressureBar: 100, endPressureBar: 120 }, "endPressureBar"],
    [{ gasType: "nitrox" }, "oxygenPercent"],
    [{ gasType: "air", oxygenPercent: 32 }, "oxygenPercent"],
    [{ averageDepthMeters: 25 }, "averageDepthMeters"],
    [{ waterTemperatureC: 45 }, "waterTemperatureC"],
    [{ entryTime: "25:00" }, "entryTime"],
    [{ entryType: "helicopter" }, "entryType"]
  ];
  for (const [fields, field] of cases) {
    const response = await createDive({ ...essentials, ...fields });
    assert.equal(response.status, 400, JSON.stringify(fields));
    assert.ok(response.body.error.details.some((detail) => detail.field === field), JSON.stringify(response.body.error.details));
  }
});

test("the database enforces the same rules", async () => {
  const insert = (columns) => {
    const names = Object.keys(columns);
    return database.query(
      `INSERT INTO dives (user_id, name, dive_date, duration_minutes, max_depth_meters, ${names.join(", ")})
       VALUES ($1, 'Constraint', '2026-01-01', 40, 18, ${names.map((_name, index) => `$${index + 2}`).join(", ")})`,
      [userId, ...Object.values(columns)]
    );
  };
  const violations = [
    [{ start_pressure_bar: 200 }, "dives_pressures_together"],
    [{ start_pressure_bar: 200, end_pressure_bar: 210 }, "dives_pressures_valid"],
    [{ gas_type: "nitrox" }, "dives_gas_valid"],
    [{ gas_type: "air", oxygen_percent: 32 }, "dives_gas_valid"],
    [{ oxygen_percent: 32 }, "dives_gas_valid"],
    [{ average_depth_meters: 19 }, "dives_average_depth_valid"],
    [{ current_strength: "huge" }, "dives_current_strength_valid"],
    [{ visibility_meters: 150 }, "dives_visibility_valid"]
  ];
  for (const [columns, constraint] of violations) {
    await assert.rejects(insert(columns), (error) => error.constraint === constraint, constraint);
  }
});

test("insights summarise the air consumption over time", async () => {
  const dives = [[200, 50], [200, 60], [200, 70]];
  for (const [index, [start, end]] of dives.entries()) {
    const response = await createDive({
      ...essentials, name: `Consumo ${index}`, date: `2026-0${index + 1}-15`,
      cylinderVolumeLiters: 12, startPressureBar: start, endPressureBar: end,
      ...(index === 2 ? {} : { averageDepthMeters: 10 })
    });
    assert.equal(response.status, 201);
  }
  const response = await auth(request(app).get("/api/v1/dives/insights"));
  assert.equal(response.status, 200);
  const trend = response.body.data.insights.airConsumption;
  assert.equal(trend.sampleSize, 3);
  assert.equal(trend.estimatedCount, 1);
  assert.deepEqual(trend.series.slice(0, 2).map((item) => item.litersPerMinute), [18, 16.8]);
  assert.equal(trend.series[2].estimated, true);
  assert.equal(trend.comparison, null);
  assert.ok(response.body.data.insights.methodology.airConsumption);
});

test("shares only include conditions when the owner chooses them", async () => {
  const created = await createDive({ ...essentials, cylinderVolumeLiters: 12, ...conditions });
  const diveId = created.body.data.dive.id;
  const share = async (visibility) => {
    const response = await auth(request(app).post(`/api/v1/dives/${diveId}/shares`)).send({ visibility });
    assert.equal(response.status, 201);
    const tokenFromUrl = new URL(response.body.data.shareUrl).searchParams.get("share");
    return (await request(app).get(`/api/v1/public/dives/${tokenFromUrl}`)).body.data.dive;
  };

  const hidden = await share({});
  for (const field of [...Object.keys(conditions), "airConsumption"]) {
    assert.equal(Object.hasOwn(hidden, field), false, field);
  }

  const shown = await share({ includeConditions: true, includeEquipment: false });
  assert.equal(shown.waterTemperatureC, 18.5);
  assert.equal(shown.gasType, "nitrox");
  assert.equal(shown.oxygenPercent, 32);
  assert.equal(shown.airConsumption.litersPerMinute, 18);
  assert.equal(Object.hasOwn(shown, "cylinderVolumeLiters"), false);
});

test("the account export carries conditions, gas and consumption", async () => {
  const json = await auth(request(app).get("/api/v1/account/export.json"));
  assert.equal(json.status, 200);
  const exported = json.body.dives.find((dive) => dive.gasType === "nitrox");
  assert.equal(exported.entryTime, "09:15");
  assert.equal(exported.startPressureBar, 200);
  assert.equal(exported.airConsumption.litersPerMinute, 18);
  const plain = json.body.dives.find((dive) => dive.name === "Condiciones" && dive.startPressureBar === null);
  assert.equal(plain.airConsumption, null);

  const csv = await auth(request(app).get("/api/v1/account/export.csv"));
  const [header, ...rows] = csv.text.replace(/^﻿/, "").trim().split("\r\n");
  const columns = header.split(",");
  assert.deepEqual(columns.slice(-13), [
    "entryTime", "waterTemperatureC", "airTemperatureC", "visibilityMeters",
    "currentStrength", "entryType", "startPressureBar", "endPressureBar",
    "gasType", "oxygenPercent", "averageDepthMeters",
    "airConsumptionLitersPerMinute", "airConsumptionEstimated"
  ]);
  const nitrox = rows.map((row) => row.split(",")).find((cells) => cells[columns.indexOf("gasType")] === "nitrox");
  assert.equal(nitrox[columns.indexOf("airConsumptionLitersPerMinute")], "18");
  assert.equal(nitrox[columns.indexOf("airConsumptionEstimated")], "false");
  assert.equal(nitrox[columns.indexOf("waterTemperatureC")], "18.5");
});
