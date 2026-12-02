const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  approximateAverageDepth,
  airConsumption,
  airConsumptionTrend
} = require("../../src/utils/air-consumption");
const { createDiveSchema } = require("../../src/validations/dive.validation");

const base = {
  startPressureBar: 200,
  endPressureBar: 50,
  durationMinutes: 50,
  maxDepthMeters: 20,
  cylinderVolumeLiters: 12,
  waterType: "salt"
};

test("SAC uses the recorded average depth with salt and fresh water", () => {
  // 150 bar × 12 L = 1800 L at 2 bar absolute for 50 min → 18 L/min.
  assert.deepEqual(airConsumption({ ...base, averageDepthMeters: 10 }), {
    litersPerMinute: 18,
    averageDepthMeters: 10,
    averageDepthEstimated: false
  });
  // Fresh water: 1 + 10 / 10.3 bar → slightly more surface litres.
  const fresh = airConsumption({ ...base, averageDepthMeters: 10, waterType: "fresh" });
  assert.equal(fresh.litersPerMinute, 18.3);
  // Water type not recorded counts as salt water.
  assert.equal(airConsumption({ ...base, averageDepthMeters: 10, waterType: null }).litersPerMinute, 18);
});

test("without an average depth the schematic profile is used and flagged as an estimate", () => {
  const estimate = approximateAverageDepth(20, 50);
  assert.ok(estimate > 10 && estimate < 20, `mean depth ${estimate}`);
  const result = airConsumption(base);
  assert.equal(result.averageDepthEstimated, true);
  assert.equal(result.averageDepthMeters, Math.round(estimate * 10) / 10);
  assert.equal(result.litersPerMinute, Math.round((1800 / (50 * (1 + estimate / 10))) * 10) / 10);
});

test("SAC needs both pressures, the cylinder volume and the duration", () => {
  assert.equal(airConsumption({ ...base, startPressureBar: null }), null);
  assert.equal(airConsumption({ ...base, endPressureBar: undefined }), null);
  assert.equal(airConsumption({ ...base, cylinderVolumeLiters: null }), null);
  assert.equal(airConsumption({ ...base, durationMinutes: 0 }), null);
  assert.equal(airConsumption({ ...base, endPressureBar: 200 }), null);
});

test("the trend averages every dive and compares the first and latest ones", () => {
  const dives = [20, 19, 18, 17, 16, 15].map((sac, index) => ({
    ...base,
    id: index + 1,
    name: `Dive ${index + 1}`,
    date: `2026-0${index + 1}-01`,
    // Pick end pressures that give the wanted SAC at 10 m average depth.
    averageDepthMeters: 10,
    endPressureBar: 200 - (sac * 50 * 2) / 12
  }));
  dives.push({ ...base, id: 7, name: "No cylinder", date: "2026-07-01", cylinderVolumeLiters: null });
  const trend = airConsumptionTrend(dives);
  assert.equal(trend.sampleSize, 6);
  assert.equal(trend.estimatedCount, 0);
  assert.equal(trend.averageLitersPerMinute, 17.5);
  assert.equal(trend.latestLitersPerMinute, 15);
  assert.deepEqual(trend.comparison, { window: 3, firstLitersPerMinute: 19, recentLitersPerMinute: 16, changePercent: -16 });
  assert.equal(trend.series.length, 6);
  assert.deepEqual(trend.series[0], { id: 1, name: "Dive 1", date: "2026-01-01", litersPerMinute: 20, estimated: false });
  assert.deepEqual(airConsumptionTrend([]), {
    sampleSize: 0, estimatedCount: 0, averageLitersPerMinute: null,
    latestLitersPerMinute: null, comparison: null, series: []
  });
});

const dive = { name: "Conditions", date: "2026-10-01", durationMinutes: 50, maxDepthMeters: 20 };
const issues = (value) => {
  const result = createDiveSchema.safeParse({ ...dive, ...value });
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
};

test("conditions and gas are optional and validated together", () => {
  assert.deepEqual(issues({}), []);
  assert.deepEqual(issues({
    entryTime: "08:45", waterTemperatureC: 18.5, airTemperatureC: -3, visibilityMeters: 22,
    currentStrength: "light", entryType: "boat", startPressureBar: 200, endPressureBar: 60,
    gasType: "nitrox", oxygenPercent: 32, averageDepthMeters: 12.4
  }), []);
  assert.deepEqual(issues({ startPressureBar: 200 }), ["endPressureBar: Start and end pressures must be provided together"]);
  assert.deepEqual(issues({ endPressureBar: 60 }), ["startPressureBar: Start and end pressures must be provided together"]);
  assert.deepEqual(issues({ startPressureBar: 200, endPressureBar: 200 }), ["endPressureBar: End pressure must be lower than start pressure"]);
  assert.deepEqual(issues({ gasType: "nitrox" }), ["oxygenPercent: Nitrox requires the oxygen percentage"]);
  assert.deepEqual(issues({ gasType: "air", oxygenPercent: 32 }), ["oxygenPercent: Oxygen percentage is only allowed with nitrox"]);
  assert.deepEqual(issues({ oxygenPercent: 32 }), ["oxygenPercent: Oxygen percentage is only allowed with nitrox"]);
  assert.deepEqual(issues({ averageDepthMeters: 20.5 }), ["averageDepthMeters: Average depth cannot exceed maximum depth"]);
  assert.equal(issues({ entryTime: "24:00" }).length, 1);
  assert.equal(issues({ entryTime: "8:30" }).length, 1);
  assert.equal(issues({ waterTemperatureC: 18.55 }).length, 1);
  assert.equal(issues({ visibilityMeters: 101 }).length, 1);
  assert.equal(issues({ startPressureBar: 200.5, endPressureBar: 50 }).length, 1);
  assert.equal(issues({ gasType: "nitrox", oxygenPercent: 41 }).length, 1);
  assert.equal(issues({ currentStrength: "huge" }).length, 1);
});
