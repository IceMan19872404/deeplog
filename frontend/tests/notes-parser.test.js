import { test } from "node:test";
import assert from "node:assert/strict";
import { notesSuggestions, parseNotes, suggestionSummary } from "../js/notes-parser.js";

test("reads the conditions of the demo notes", () => {
  assert.deepEqual(parseNotes(
    "Entrada desde embarcación con mar casi plano. Visibilidad de 22 m y temperatura de 19 °C. "
    + "Recorrido por la pared. Consumo inicial de 200 bar y salida con 65 bar."
  ), { waterTemperatureC: 19, visibilityMeters: 22, startPressureBar: 200, endPressureBar: 65, entryType: "boat" });

  assert.deepEqual(parseNotes(
    "Inmersión de pared con corriente moderada de norte a sur. Visibilidad cercana a 25 m, agua a 18 °C "
    + "y termoclina a 21 m. Inicio con 210 bar; parada de seguridad de 5 minutos y salida con 70 bar."
  ), { waterTemperatureC: 18, visibilityMeters: 25, startPressureBar: 210, endPressureBar: 70, currentStrength: "moderate" });

  assert.deepEqual(parseNotes("Agua dulce a 3 °C y visibilidad superior a 80 m."), { waterTemperatureC: 3, visibilityMeters: 80 });
  assert.deepEqual(parseNotes("Salida en barco hacia la pared este. Agua a 24 °C, visibilidad de 18 m y ausencia de corriente."),
    { waterTemperatureC: 24, visibilityMeters: 18, currentStrength: "none", entryType: "boat" });
  assert.deepEqual(parseNotes("Inmersión larga y relajada desde el muelle. Visibilidad de 18 m, agua a 19 °C."),
    { waterTemperatureC: 19, visibilityMeters: 18, entryType: "shore" });
  assert.deepEqual(parseNotes("Inmersión de costa en agua a 9 °C, visibilidad de 16 m y mar tranquilo."),
    { waterTemperatureC: 9, visibilityMeters: 16, entryType: "shore" });
});

test("accepts common variants: decimals, ordinal sign, arrows, «grados» and air temperature", () => {
  assert.deepEqual(parseNotes("vis 12 m. Temperatura del agua 17,5ºC, fuera del agua 24 grados. 200 → 50 bar"),
    { waterTemperatureC: 17.5, airTemperatureC: 24, startPressureBar: 200, endPressureBar: 50 });
  assert.equal(parseNotes("Bajamos con 200 bar y salimos con 50 bar").startPressureBar, undefined);
  assert.deepEqual(parseNotes("Botella de 200 -> 60 bar"), { startPressureBar: 200, endPressureBar: 60 });
  assert.deepEqual(parseNotes("Presión de 220 a 70 bar, 15 metros de visibilidad"), { startPressureBar: 220, endPressureBar: 70, visibilityMeters: 15 });
  assert.deepEqual(parseNotes("Empecé con 230 bar y terminé con 80 bar. Corriente fuerte."),
    { startPressureBar: 230, endPressureBar: 80, currentStrength: "strong" });
  assert.deepEqual(parseNotes("VISIBILIDAD DE 10,5 M; AGUA A 14 °C"), { waterTemperatureC: 14, visibilityMeters: 10.5 });
});

test("avoids false positives", () => {
  // Depths that are not visibility, a single pressure, a vague current.
  assert.deepEqual(parseNotes("Arena a 20 m y termoclina a 21 m. Parada de 3 minutos a 5 m."), {});
  assert.deepEqual(parseNotes("Consumo final de 70 bar, el mejor registrado."), {});
  assert.deepEqual(parseNotes("Salida con 55 bar."), {});
  assert.deepEqual(parseNotes("Corriente variable en la esquina."), {});
  // Pressures that make no sense together are ignored.
  assert.deepEqual(parseNotes("Inicio con 60 bar y salida con 80 bar."), {});
  // Boat and shore in the same notes: not guessed.
  assert.equal(parseNotes("Entrada desde la playa y regreso en barco.").entryType, undefined);
  // Out of range values and other units.
  assert.deepEqual(parseNotes("Visibilidad de 150 m. Agua a 45 °C."), {});
  assert.deepEqual(parseNotes("Nitrox 32 %, 12 L, 5 mm"), {});
  assert.deepEqual(parseNotes(""), {});
  assert.deepEqual(parseNotes(null), {});
});

test("suggests only the empty fields and keeps pressures as a pair", () => {
  const notes = "Visibilidad de 22 m y temperatura de 19 °C. Consumo inicial de 200 bar y salida con 65 bar.";
  assert.deepEqual(notesSuggestions(notes, {}), { waterTemperatureC: 19, visibilityMeters: 22, startPressureBar: 200, endPressureBar: 65 });
  assert.deepEqual(notesSuggestions(notes, { waterTemperatureC: 18, visibilityMeters: null, startPressureBar: "", endPressureBar: "" }),
    { visibilityMeters: 22, startPressureBar: 200, endPressureBar: 65 });
  assert.deepEqual(notesSuggestions(notes, { waterTemperatureC: 18, visibilityMeters: 20, endPressureBar: 50 }), {});
});

test("summarises the suggestions as the notice shows them", () => {
  assert.equal(
    suggestionSummary({ waterTemperatureC: 19, visibilityMeters: 22, startPressureBar: 200, endPressureBar: 65 }),
    "temperatura 19 °C, visibilidad 22 m, presiones 200 → 65 bar"
  );
  assert.equal(suggestionSummary({ waterTemperatureC: 17.5, currentStrength: "light", entryType: "shore" }),
    "temperatura 17,5 °C, corriente suave, entrada desde costa");
});

test("each temperature takes only the words written since the previous one", () => {
  assert.deepEqual(parseNotes("Temperatura del aire 25 ºC, agua 19 ºC"), { waterTemperatureC: 19, airTemperatureC: 25 });
  assert.deepEqual(parseNotes("Agua a 19 ºC y aire a 25 ºC"), { waterTemperatureC: 19, airTemperatureC: 25 });
});
