import test from "node:test";
import assert from "node:assert/strict";
import {
  conditionChips,
  conditionFacts,
  consumptionMethod,
  consumptionMissing,
  consumptionText,
  gasDescription,
  hasConditions
} from "../js/conditions.js";
import { conditionsErrors, divePayload } from "../js/dive-form-data.js";
import { averageText, consumptionChartMarkup, movingAverage, trendSentence } from "../js/air-consumption-chart.js";

const empty = {
  entryTime: null, waterTemperatureC: null, airTemperatureC: null, visibilityMeters: null,
  currentStrength: null, entryType: null, startPressureBar: null, endPressureBar: null,
  gasType: null, oxygenPercent: null, averageDepthMeters: null, airConsumption: null, cylinderVolumeLiters: null
};

test("the consumption says when it is an estimate", () => {
  assert.equal(consumptionText({ litersPerMinute: 18.2, averageDepthMeters: 11.3, averageDepthEstimated: true }), "≈ 18,2 L/min, estimado");
  assert.equal(consumptionText({ litersPerMinute: 18, averageDepthMeters: 10, averageDepthEstimated: false }), "18 L/min");
  assert.equal(consumptionText(null), "");
  assert.match(consumptionMethod({ litersPerMinute: 18, averageDepthMeters: 11.3, averageDepthEstimated: true }), /se estima con el perfil aproximado/);
  assert.equal(consumptionMissing({ ...empty, startPressureBar: 200, endPressureBar: 60 }), "Añade la capacidad de la botella para calcular el consumo de aire.");
  assert.equal(consumptionMissing(empty), "");
});

test("conditions are listed only when recorded, in reading order", () => {
  assert.equal(hasConditions(empty), false);
  assert.deepEqual(conditionFacts(empty), []);
  const dive = {
    ...empty, entryTime: "09:15", entryType: "boat", waterTemperatureC: 18.5, visibilityMeters: 22,
    currentStrength: "light", gasType: "nitrox", oxygenPercent: 32, startPressureBar: 200, endPressureBar: 50,
    airConsumption: { litersPerMinute: 18, averageDepthMeters: 10, averageDepthEstimated: true }
  };
  assert.equal(hasConditions(dive), true);
  assert.deepEqual(conditionFacts(dive), [
    ["Hora de entrada", "09:15"],
    ["Tipo de entrada", "Desde barco"],
    ["Temperatura del agua", "18,5 °C"],
    ["Visibilidad", "22 m"],
    ["Corriente", "Suave"],
    ["Gas", "Nitrox 32 %"],
    ["Presión", "200 → 50 bar"],
    ["Consumo de aire", "≈ 18 L/min, estimado"]
  ]);
  assert.equal(gasDescription({ gasType: "air" }), "Aire");
  // A water temperature of 0 °C is a value, not an empty field.
  assert.deepEqual(conditionFacts({ ...empty, waterTemperatureC: 0 }), [["Temperatura del agua", "0 °C"]]);
  assert.deepEqual(conditionChips(dive), ["18,5 °C en el agua", "22 m de visibilidad", "Nitrox 32 %"]);
  assert.deepEqual(conditionChips(empty), []);
});

test("the form checks the rules that join two fields, like the API", () => {
  const base = { maxDepthMeters: "20" };
  assert.deepEqual(conditionsErrors(base), []);
  assert.deepEqual(conditionsErrors({ ...base, startPressureBar: "200" }), [["endPressureBar", "Indica también la presión final, o deja las dos vacías."]]);
  assert.deepEqual(conditionsErrors({ ...base, endPressureBar: "60" }), [["startPressureBar", "Indica también la presión inicial, o deja las dos vacías."]]);
  assert.deepEqual(conditionsErrors({ ...base, startPressureBar: "200", endPressureBar: "200" }), [["endPressureBar", "La presión final debe ser menor que la inicial."]]);
  assert.deepEqual(conditionsErrors({ ...base, averageDepthMeters: "20,5" }), [["averageDepthMeters", "La profundidad media no puede superar la máxima."]]);
  assert.deepEqual(conditionsErrors({ ...base, averageDepthMeters: "12,4" }), []);
  // A field that is wrong on its own is left to decimal.js.
  assert.deepEqual(conditionsErrors({ ...base, startPressureBar: "abc", endPressureBar: "60" }), []);
});

test("the payload reads the new numbers with a decimal comma and drops oxygen without nitrox", () => {
  const payload = divePayload({
    name: "Cala", date: "2026-11-01", durationMinutes: "44", maxDepthMeters: "17,5",
    entryTime: "09:30", waterTemperatureC: "18,5", visibilityMeters: "22", startPressureBar: "200",
    endPressureBar: "60", gasType: "air", oxygenPercent: "32", averageDepthMeters: "9,8"
  });
  assert.equal(payload.entryTime, "09:30");
  assert.equal(payload.waterTemperatureC, 18.5);
  assert.equal(payload.averageDepthMeters, 9.8);
  assert.equal(payload.startPressureBar, 200);
  assert.equal(Object.hasOwn(payload, "oxygenPercent"), false);
  assert.equal(divePayload({ durationMinutes: "40", maxDepthMeters: "10", gasType: "nitrox", oxygenPercent: "32" }).oxygenPercent, 32);
});

test("Estadísticas: moving average, headline and sentence", () => {
  assert.deepEqual(movingAverage([20, 18, 16, 14]), [20, 19, 18, 16]);
  const trend = {
    sampleSize: 6, estimatedCount: 2, averageLitersPerMinute: 17.5, latestLitersPerMinute: 15,
    comparison: { window: 3, firstLitersPerMinute: 19, recentLitersPerMinute: 16, changePercent: -16 },
    series: [
      { id: 1, name: "Uno", date: "2026-01-10", litersPerMinute: 20, estimated: false },
      { id: 2, name: "Dos <b>", date: "2026-03-10", litersPerMinute: 15, estimated: true }
    ]
  };
  assert.equal(averageText(trend), "≈ 17,5 L/min");
  assert.equal(averageText({ ...trend, estimatedCount: 0 }), "17,5 L/min");
  assert.equal(averageText({ sampleSize: 0 }), "—");
  assert.equal(trendSentence(trend), "Media de 6 inmersiones. Tus 3 primeras: 19 L/min; tus 3 últimas: 16 L/min (16 % menos). En 2 la profundidad media es estimada.");
  assert.match(trendSentence({ sampleSize: 0 }), /Anota la presión inicial y final/);
  const markup = consumptionChartMarkup(trend.series);
  assert.match(markup, /role="img"/);
  assert.match(markup, /aria-label="Consumo de aire en 2 inmersiones/);
  assert.equal((markup.match(/class="consumption-point"/g) || []).length, 2);
  assert.equal((markup.match(/consumption-point-hole/g) || []).length, 1);
  assert.match(markup, /Dos &lt;b&gt;/);
  assert.doesNotMatch(markup, /<b>/);
  assert.equal(consumptionChartMarkup([]), "");
});
