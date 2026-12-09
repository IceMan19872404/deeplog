// The dive form in two levels (U4, TD-049): what each folded «Más detalles»
// section says it holds, and what «Empezar desde la última» copies from the
// diver's most recent dive. Pure functions over the form's values (the text
// typed in each field, as FormData gives it), so they can be tested alone.

import { CONDITION_FIELDS } from "./conditions.js?v=20261202-1";
import { formatDecimalInput } from "./decimal.js?v=20261209-1";
import { countLabel } from "./text.js?v=20261126-2";

const SUIT_SHORT = { wetsuit: "Húmedo", drysuit: "Seco", shorty: "Shorty", none: "Sin traje" };
const filled = (value) => typeof value === "string" ? value.trim() !== "" : value !== null && value !== undefined;
const text = (value) => String(value).trim();
const joined = (parts) => parts.filter(Boolean).join(" · ");

function buddyNames(buddiesText = "") {
  return buddiesText.split(",").map((name) => name.trim()).filter(Boolean);
}

// «Ana López, Marc Vidal», or «Ana López, Marc Vidal y 2 más».
function buddiesSummary(buddiesText) {
  const names = buddyNames(buddiesText);
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} y ${names.length - 2} más`;
}

function equipmentSummary(values) {
  const suit = [SUIT_SHORT[values.suitType], filled(values.suitThicknessMm) && `${text(values.suitThicknessMm)} mm`];
  return joined([
    filled(values.ballastKg) && `${text(values.ballastKg)} kg`,
    joined(suit).replace(" · ", " "),
    filled(values.cylinderVolumeLiters) && `${text(values.cylinderVolumeLiters)} L`,
    { owned: "Propio", rented: "Alquiler" }[values.equipmentOwnership]
  ]);
}

// For each section (by the id of its <details>): the text its summary shows
// and whether it holds anything. An empty section says what it is waiting for.
export function sectionSummaries(values, { photoCount = 0 } = {}) {
  const conditions = CONDITION_FIELDS.filter((field) => filled(values[field])).length;
  const hasLocation = filled(values.latitude) && filled(values.longitude);
  const sections = {
    "equipment-details": [equipmentSummary(values), "Sin rellenar"],
    "conditions-section": [conditions ? countLabel(conditions, "dato", "datos") : "", "Sin rellenar"],
    "companions-details": [buddiesSummary(values.buddiesText), "Sin rellenar"],
    "photos-details": [photoCount ? countLabel(photoCount, "foto", "fotos") : "", "Hasta 5"],
    "location-details": [hasLocation ? (values.locationPrecision === "exact" ? "Exacta" : "Aproximada") : "", "Sin ubicación"],
    "notes-details": [filled(values.comments) ? "Con notas" : "", "Sin notas"]
  };
  return Object.fromEntries(Object.entries(sections).map(([id, [summary, empty]]) =>
    [id, { text: summary || empty, filled: Boolean(summary) }]));
}

// What repeats from one dive to the next: the centre, the equipment and
// ballast, and the buddies. Never the date, times, depths, pressures, notes,
// location or photos, which belong to each dive.
export const COPIED_FIELDS = [
  "diveCenter", "ballastKg", "equipmentOwnership", "suitType", "suitThicknessMm",
  "cylinderMaterial", "cylinderVolumeLiters", "waterType", "buddiesText"
];
const NUMERIC_COPIED_FIELDS = new Set(["ballastKg", "suitThicknessMm", "cylinderVolumeLiters"]);

// The form values to copy from a dive as the API returns it.
export function copiedValues(dive) {
  return Object.fromEntries(COPIED_FIELDS.map((field) => {
    if (field === "buddiesText") return [field, (dive.buddies || []).join(", ")];
    const value = dive[field];
    if (value === null || value === undefined) return [field, ""];
    return [field, NUMERIC_COPIED_FIELDS.has(field) ? formatDecimalInput(value) : String(value)];
  }));
}
