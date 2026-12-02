// The dive form's values as the API expects them, and the checks the browser
// cannot express with constraint validation (buddy names, photo files).

import { parseDecimal } from "./decimal.js?v=20261130-2";

export const MAX_PHOTOS = 5;
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const NUMERIC_OPTIONAL_FIELDS = [
  "ballastKg", "suitThicknessMm", "cylinderVolumeLiters", "latitude", "longitude",
  "waterTemperatureC", "airTemperatureC", "visibilityMeters", "startPressureBar",
  "endPressureBar", "oxygenPercent", "averageDepthMeters"
];

// Numbers come from text fields with a comma or a dot (validated before).
const toNumber = (text) => parseDecimal(text).value;

// Comma-separated names, trimmed, without empties or repeats (ignoring case).
export function parseBuddies(value) {
  const seen = new Set();
  return value
    .split(",")
    .map((name) => name.trim())
    .filter((name) => {
      if (!name) return false;
      const key = name.toLocaleLowerCase("es");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// `values` holds the form's non-empty entries (see formDataToObject).
export function divePayload(values) {
  const { buddiesText = "", photos: _photos, ...dive } = values;
  NUMERIC_OPTIONAL_FIELDS.forEach((key) => {
    if (dive[key] !== undefined) dive[key] = toNumber(dive[key]);
  });
  if (dive.latitude === undefined && dive.longitude === undefined) {
    delete dive.locationPrecision;
  }
  if (dive.gasType !== "nitrox") delete dive.oxygenPercent;
  return {
    ...dive,
    durationMinutes: toNumber(values.durationMinutes),
    maxDepthMeters: toNumber(values.maxDepthMeters),
    buddies: parseBuddies(buddiesText)
  };
}

// Conditions and gas (TD-046): the rules that join two fields, as the API
// checks them. `values` are the form's texts; each number is read only when
// it is valid on its own (its own errors come from decimal.js). Returns
// [field, message] pairs.
export function conditionsErrors(values) {
  const number = (field) => {
    const { value, error } = parseDecimal(values[field] ?? "");
    return error ? undefined : value;
  };
  const errors = [];
  const start = number("startPressureBar");
  const end = number("endPressureBar");
  const startText = String(values.startPressureBar ?? "").trim();
  const endText = String(values.endPressureBar ?? "").trim();
  if (startText && !endText) {
    errors.push(["endPressureBar", "Indica también la presión final, o deja las dos vacías."]);
  } else if (endText && !startText) {
    errors.push(["startPressureBar", "Indica también la presión inicial, o deja las dos vacías."]);
  } else if (start !== null && start !== undefined && end !== null && end !== undefined && end >= start) {
    errors.push(["endPressureBar", "La presión final debe ser menor que la inicial."]);
  }
  const average = number("averageDepthMeters");
  const maximum = number("maxDepthMeters");
  if (average !== null && average !== undefined && maximum !== null && maximum !== undefined && average > maximum) {
    errors.push(["averageDepthMeters", "La profundidad media no puede superar la máxima."]);
  }
  return errors;
}

export function buddiesError(text) {
  const buddies = parseBuddies(text);
  if (buddies.length > 10) return "Puedes añadir un máximo de 10 compañeros.";
  if (buddies.some((name) => name.length < 2 || name.length > 80)) {
    return "Cada nombre debe tener entre 2 y 80 caracteres.";
  }
  return null;
}

// `files` are the newly chosen ones; `existingCount` those already saved.
export function photosError(files, existingCount = 0) {
  if (existingCount + files.length > MAX_PHOTOS) return `Cada inmersión puede contener hasta ${MAX_PHOTOS} fotos.`;
  if (files.some((file) => !PHOTO_TYPES.has(file.type))) return "Utiliza únicamente imágenes JPEG, PNG o WebP.";
  if (files.some((file) => file.size > MAX_PHOTO_BYTES)) return "Cada fotografía debe ocupar 8 MB o menos.";
  return null;
}
