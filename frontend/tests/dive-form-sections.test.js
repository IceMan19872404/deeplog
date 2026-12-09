import test from "node:test";
import assert from "node:assert/strict";
import { COPIED_FIELDS, copiedValues, sectionSummaries } from "../js/dive-form-sections.js";

test("an empty form says what each folded section is waiting for", () => {
  const summaries = sectionSummaries({});
  assert.deepEqual(Object.fromEntries(Object.entries(summaries).map(([id, { text }]) => [id, text])), {
    "equipment-details": "Sin rellenar",
    "conditions-section": "Sin rellenar",
    "companions-details": "Sin rellenar",
    "photos-details": "Hasta 5",
    "location-details": "Sin ubicación",
    "notes-details": "Sin notas"
  });
  assert.ok(Object.values(summaries).every(({ filled }) => !filled));
});

test("a filled section summarises what it holds, as typed", () => {
  const summaries = sectionSummaries({
    ballastKg: "5,5", suitType: "wetsuit", suitThicknessMm: "5", cylinderVolumeLiters: "12",
    equipmentOwnership: "rented", waterTemperatureC: "19", visibilityMeters: " ", gasType: "air",
    buddiesText: "Laura Ferrer, Marc Vidal, , Ana, Luis", latitude: "42,04721", longitude: "3,22411",
    locationPrecision: "exact", comments: "Mar en calma"
  }, { photoCount: 2 });
  assert.equal(summaries["equipment-details"].text, "5,5 kg · Húmedo 5 mm · 12 L · Alquiler");
  assert.equal(summaries["conditions-section"].text, "2 datos");
  assert.equal(summaries["companions-details"].text, "Laura Ferrer, Marc Vidal y 2 más");
  assert.equal(summaries["photos-details"].text, "2 fotos");
  assert.equal(summaries["location-details"].text, "Exacta");
  assert.equal(summaries["notes-details"].text, "Con notas");
  assert.ok(Object.values(summaries).every(({ filled }) => filled));
});

test("half a location or blank notes count as nothing", () => {
  const summaries = sectionSummaries({ latitude: "42", longitude: "", comments: "   ", buddiesText: " , " });
  assert.equal(summaries["location-details"].filled, false);
  assert.equal(summaries["notes-details"].filled, false);
  assert.equal(summaries["companions-details"].filled, false);
  assert.equal(sectionSummaries({ suitType: "drysuit" })["equipment-details"].text, "Seco");
  assert.equal(sectionSummaries({ latitude: "42", longitude: "3" })["location-details"].text, "Aproximada");
});

test("starting from the last dive copies what repeats and nothing that belongs to that dive", () => {
  const values = copiedValues({
    name: "Cova de la Vaca", date: "2026-10-12", durationMinutes: 58, maxDepthMeters: 24.6,
    diveCenter: "Unisub L'Estartit", ballastKg: 5.5, equipmentOwnership: "owned", suitType: "wetsuit",
    suitThicknessMm: 5, cylinderMaterial: "steel", cylinderVolumeLiters: 12, waterType: "salt",
    buddies: ["Laura Ferrer", "Marc Vidal"], comments: "Notas", startPressureBar: 200,
    location: { latitude: 42, longitude: 3, precision: "approximate" }
  });
  assert.deepEqual(values, {
    diveCenter: "Unisub L'Estartit", ballastKg: "5,5", equipmentOwnership: "owned", suitType: "wetsuit",
    suitThicknessMm: "5", cylinderMaterial: "steel", cylinderVolumeLiters: "12", waterType: "salt",
    buddiesText: "Laura Ferrer, Marc Vidal"
  });
  for (const field of ["name", "date", "durationMinutes", "maxDepthMeters", "comments", "startPressureBar", "latitude"]) {
    assert.ok(!COPIED_FIELDS.includes(field), field);
  }
});

test("fields the last dive left empty are emptied too", () => {
  const values = copiedValues({ diveCenter: null, ballastKg: null, buddies: [] });
  assert.equal(values.diveCenter, "");
  assert.equal(values.ballastKg, "");
  assert.equal(values.buddiesText, "");
});
