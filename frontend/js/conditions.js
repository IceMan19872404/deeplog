// Conditions, gas and air consumption of a dive (TD-046): Spanish labels and
// the short texts shown in the dive sheet, the PDF, the public share page and
// the logbook cards. The consumption itself is worked out by the API
// (backend/src/utils/air-consumption.js) and arrives as `dive.airConsumption`.

import { formatNumber } from "./format.js?v=20261126-2";

export const CURRENT_LABELS = { none: "Sin corriente", light: "Suave", moderate: "Moderada", strong: "Fuerte" };
export const ENTRY_LABELS = { shore: "Desde costa", boat: "Desde barco", other: "Otra" };

const present = (value) => value !== null && value !== undefined && value !== "";

// Fields the diver writes in «Condiciones y gas» (the consumption is derived).
export const CONDITION_FIELDS = [
  "entryTime", "waterTemperatureC", "airTemperatureC", "visibilityMeters",
  "currentStrength", "entryType", "startPressureBar", "endPressureBar",
  "gasType", "oxygenPercent", "averageDepthMeters"
];

export function hasConditions(dive) {
  return CONDITION_FIELDS.some((field) => present(dive?.[field]));
}

// «Aire», «Nitrox 32 %» (EAN32).
export function gasDescription(dive) {
  if (dive.gasType === "air") return "Aire";
  if (dive.gasType === "nitrox") return present(dive.oxygenPercent) ? `Nitrox ${formatNumber(dive.oxygenPercent)} %` : "Nitrox";
  return "";
}

const temperature = (value) => `${formatNumber(value)} °C`;

// «≈ 18,2 L/min, estimado» when the mean depth comes from the schematic
// profile, «18,2 L/min» when the diver recorded it. "" without a consumption.
export function consumptionText(airConsumption) {
  if (!airConsumption) return "";
  const value = `${formatNumber(airConsumption.litersPerMinute)} L/min`;
  return airConsumption.averageDepthEstimated ? `≈ ${value}, estimado` : value;
}

// The sentence under the consumption that says how it was worked out.
export function consumptionMethod(airConsumption) {
  if (!airConsumption) return "";
  const depth = `${formatNumber(airConsumption.averageDepthMeters)} m`;
  return airConsumption.averageDepthEstimated
    ? `Consumo en superficie. La profundidad media (≈ ${depth}) se estima con el perfil aproximado porque no la has anotado.`
    : `Consumo en superficie con la profundidad media anotada (${depth}).`;
}

// Why there is no consumption although the diver started to note it.
export function consumptionMissing(dive) {
  if (dive.airConsumption || !present(dive.startPressureBar)) return "";
  return present(dive.cylinderVolumeLiters)
    ? ""
    : "Añade la capacidad de la botella para calcular el consumo de aire.";
}

/**
 * The recorded conditions as [label, value] pairs, in reading order. Only
 * fields with a value are listed; the consumption goes last when it exists.
 */
export function conditionFacts(dive) {
  const facts = [];
  const add = (label, value) => { if (value) facts.push([label, value]); };
  add("Hora de entrada", present(dive.entryTime) ? dive.entryTime : "");
  add("Tipo de entrada", ENTRY_LABELS[dive.entryType] || "");
  add("Temperatura del agua", present(dive.waterTemperatureC) ? temperature(dive.waterTemperatureC) : "");
  add("Temperatura del aire", present(dive.airTemperatureC) ? temperature(dive.airTemperatureC) : "");
  add("Visibilidad", present(dive.visibilityMeters) ? `${formatNumber(dive.visibilityMeters)} m` : "");
  add("Corriente", CURRENT_LABELS[dive.currentStrength] || "");
  add("Gas", gasDescription(dive));
  add("Presión", present(dive.startPressureBar)
    ? `${formatNumber(dive.startPressureBar)} → ${formatNumber(dive.endPressureBar)} bar`
    : "");
  add("Profundidad media", present(dive.averageDepthMeters) ? `${formatNumber(dive.averageDepthMeters)} m` : "");
  add("Consumo de aire", consumptionText(dive.airConsumption));
  return facts;
}

// Up to three short chips for a logbook card: «19 °C», «22 m de visibilidad»,
// «Nitrox 32 %». Empty when the dive has none of them.
export function conditionChips(dive) {
  return [
    present(dive.waterTemperatureC) ? `${formatNumber(dive.waterTemperatureC)} °C en el agua` : "",
    present(dive.visibilityMeters) ? `${formatNumber(dive.visibilityMeters)} m de visibilidad` : "",
    dive.gasType === "nitrox" ? gasDescription(dive) : ""
  ].filter(Boolean);
}
