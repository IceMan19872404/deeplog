import test from "node:test";
import assert from "node:assert/strict";
import { buildDivePrintDocument } from "../js/dive-pdf.js";

test("the printable dive story includes every selected section and escapes user text", () => {
  const html = buildDivePrintDocument({
    diverName: "Auditoria DeepLog",
    dive: {
      name: "Cala <Azul>",
      date: "2026-10-18",
      durationMinutes: 61,
      maxDepthMeters: 24.6,
      diveCenter: "Deep Blue Center",
      ballastKg: 6.5,
      equipmentOwnership: "owned",
      suitType: "wetsuit",
      suitThicknessMm: 5,
      cylinderMaterial: "steel",
      cylinderVolumeLiters: 12,
      waterType: "salt",
      buddies: ["Ana López", "Marcos Ruiz"],
      comments: "Fauna & buena visibilidad",
      reflection: {
        wentWell: "Flotabilidad",
        improveNext: null,
        practicedSkill: "Comunicación",
        comfort: "comfortable",
        incidents: null,
        nextGoal: "Mantener el ritmo"
      }
    },
    photos: [{ url: "blob:test", originalName: "recuerdo.png" }]
  });

  assert.match(html, /Cala &lt;Azul&gt;/);
  assert.match(html, /Fauna &amp; buena visibilidad/);
  assert.match(html, /Ana López, Marcos Ruiz/);
  assert.match(html, /Diario de aprendizaje/);
  assert.match(html, /recuerdo\.png/);
  assert.match(html, /Guardar como PDF/);
});

test("the printable story adds conditions, gas and the estimated air consumption (TD-046)", () => {
  const dive = {
    name: "Pared", date: "2026-10-18", durationMinutes: 50, maxDepthMeters: 20, diveCenter: null,
    ballastKg: null, equipmentOwnership: null, suitType: null, suitThicknessMm: null,
    cylinderMaterial: null, cylinderVolumeLiters: 12, waterType: null, buddies: [], comments: null,
    reflection: null, waterTemperatureC: 19, visibilityMeters: 22, gasType: "nitrox", oxygenPercent: 32,
    startPressureBar: 200, endPressureBar: 65,
    airConsumption: { litersPerMinute: 17.8, averageDepthMeters: 11.2, averageDepthEstimated: true }
  };
  const html = buildDivePrintDocument({ dive, photos: [], diverName: "Ana" });
  for (const text of ["Temperatura del agua", "19 °C", "22 m", "Nitrox 32 %", "200 → 65 bar", "Consumo de aire", "≈ 17,8 L/min, estimado"]) {
    assert.ok(html.includes(text), text);
  }
  const plain = buildDivePrintDocument({ dive: { ...dive, waterTemperatureC: null, visibilityMeters: null, gasType: null, oxygenPercent: null, startPressureBar: null, endPressureBar: null, airConsumption: null }, photos: [] });
  assert.equal(plain.includes("Consumo de aire"), false);
});
