// Finds conditions written in a dive's notes (TD-046), such as «Visibilidad de
// 22 m y temperatura de 19 °C… Consumo inicial de 200 bar y salida con
// 65 bar», so the diver can move them to their own fields with one click.
// It only suggests: the form is filled for the diver to review and save.
//
// The rules are deliberately narrow. A value needs its keyword and its unit
// next to each other («visibilidad … 22 m», «19 °C», «… bar»), so «arena a
// 20 m» or «termoclina a 21 m» are never read as visibility, and pressures
// are only suggested in pairs (start and end) that make sense.

import { formatNumber } from "./format.js?v=20261126-2";

const NUMBER = String.raw`(\d{1,3}(?:[.,]\d)?)`;
// Text in the same clause: no sentence punctuation and no other number.
const GAP = String.raw`[^.;:!?\d\n]{0,28}?`;

// Lower case without accents («Visibilidad», «visibilidad», «visibilidád»).
function normalize(text) {
  return String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const toNumber = (text) => Number(text.replace(",", "."));

const AIR_WORDS = /\b(?:aire|exterior|ambiente|en superficie|fuera del agua)\b/;

// Temperatures: every «19 °C», «19ºC», «19 grados». The words just before it
// say whether it is the air; otherwise, in a dive log, it is the water.
function temperatures(text) {
  const found = { water: null, air: null };
  let previousEnd = 0;
  const pattern = new RegExp(String.raw`(?<![\d.,])(-?\d{1,2}(?:[.,]\d)?)\s*(?:°|º)\s*c?(?![a-z])|(?<![\d.,])(-?\d{1,2}(?:[.,]\d)?)\s*grados\b`, "g");
  for (const match of text.matchAll(pattern)) {
    // Only the words since the previous temperature count: in «aire 25 ºC, agua
    // 19 ºC» the air belongs to the first one.
    const start = Math.max(previousEnd, match.index - 40);
    const before = text.slice(start, match.index).split(/[.;!?\n]/).pop();
    previousEnd = match.index + match[0].length;
    const value = toNumber(match[1] ?? match[2]);
    const kind = AIR_WORDS.test(before) ? "air" : "water";
    if (found[kind] === null) found[kind] = value;
  }
  if (found.water !== null && (found.water < -2 || found.water > 40)) found.water = null;
  if (found.air !== null && (found.air < -40 || found.air > 55)) found.air = null;
  return found;
}

function visibility(text) {
  const after = text.match(new RegExp(String.raw`\bvisibilidad\b${GAP}${NUMBER}\s*(?:m|metros|mts)\b`));
  const before = text.match(new RegExp(String.raw`${NUMBER}\s*(?:m|metros|mts)\s+de\s+visibilidad\b`));
  const value = after ? toNumber(after[1]) : before ? toNumber(before[1]) : null;
  return value !== null && value <= 100 ? value : null;
}

const START_WORDS = String.raw`(?:inicio|inicial|inicie|empece|comence|comienzo|empezamos|empece con|botella (?:llena|cargada)|carga(?:da)?)`;
const END_WORDS = String.raw`(?:salida|sali|saliendo|salimos|final|termine|terminamos|acabe|acabamos|fin|quedaron|me quedaron|reserva final)`;

function pressures(text) {
  const range = text.match(/\b(\d{2,3})\s*(?:bar\s*)?(?:→|->|=>|\ba\b|\bhasta\b)\s*(\d{1,3})\s*bar\b/);
  let start = null;
  let end = null;
  if (range) {
    start = Number(range[1]);
    end = Number(range[2]);
  } else {
    const startMatch = text.match(new RegExp(String.raw`\b${START_WORDS}${GAP}(\d{2,3})\s*bar\b`));
    const endMatch = text.match(new RegExp(String.raw`\b${END_WORDS}${GAP}(\d{1,3})\s*bar\b`));
    start = startMatch ? Number(startMatch[1]) : null;
    end = endMatch ? Number(endMatch[1]) : null;
  }
  const valid = start !== null && end !== null && start >= 50 && start <= 350 && end >= 0 && end < start;
  return valid ? { start, end } : null;
}

const CURRENT_WORDS = {
  none: /\b(?:sin corriente|ausencia de corriente|no habia corriente|nada de corriente|corriente nula|ninguna corriente)\b/,
  light: /\b(?:corriente (?:suave|ligera|debil|leve)|(?:suave|ligera|debil|leve) corriente)\b/,
  moderate: /\b(?:corriente (?:moderada|media)|moderada corriente)\b/,
  strong: /\b(?:corriente (?:fuerte|intensa)|(?:fuerte|intensa) corriente)\b/
};

// Only when exactly one strength is mentioned («corriente variable» or two
// different strengths give nothing).
function current(text) {
  const found = Object.entries(CURRENT_WORDS).filter(([, pattern]) => pattern.test(text)).map(([key]) => key);
  return found.length === 1 ? found[0] : null;
}

const BOAT = /\b(?:(?:desde|en|de)\s+(?:el\s+|la\s+|una\s+|un\s+)?(?:barco|embarcacion|lancha|neumatica|zodiac)|salida en barco)\b/;
const SHORE = /\b(?:(?:desde|de)\s+(?:la\s+|el\s+|una\s+|un\s+)?(?:costa|playa|orilla|muelle|rampa|pantalan|escalera)|inmersion de costa)\b/;

function entryType(text) {
  const boat = BOAT.test(text);
  const shore = SHORE.test(text);
  if (boat === shore) return null;
  return boat ? "boat" : "shore";
}

/**
 * Conditions found in a dive's notes, as API field names. Fields that were
 * not found are left out.
 */
export function parseNotes(notes) {
  const text = normalize(notes);
  if (!text.trim()) return {};
  const found = {};
  const { water, air } = temperatures(text);
  if (water !== null) found.waterTemperatureC = water;
  if (air !== null) found.airTemperatureC = air;
  const seen = visibility(text);
  if (seen !== null) found.visibilityMeters = seen;
  const pair = pressures(text);
  if (pair) {
    found.startPressureBar = pair.start;
    found.endPressureBar = pair.end;
  }
  const strength = current(text);
  if (strength) found.currentStrength = strength;
  const entry = entryType(text);
  if (entry) found.entryType = entry;
  return found;
}

const isEmpty = (value) => value === null || value === undefined || value === "";

/**
 * What the notes can add to `current` (a dive from the API or the form's
 * values): only fields that are still empty. Pressures go as a pair, and only
 * when both are empty.
 */
export function notesSuggestions(notes, current = {}) {
  const found = parseNotes(notes);
  const suggestions = {};
  Object.entries(found).forEach(([field, value]) => {
    if (field === "startPressureBar" || field === "endPressureBar") return;
    if (isEmpty(current[field])) suggestions[field] = value;
  });
  if (found.startPressureBar !== undefined && isEmpty(current.startPressureBar) && isEmpty(current.endPressureBar)) {
    suggestions.startPressureBar = found.startPressureBar;
    suggestions.endPressureBar = found.endPressureBar;
  }
  return suggestions;
}

const CURRENT_TEXT = { none: "sin corriente", light: "corriente suave", moderate: "corriente moderada", strong: "corriente fuerte" };
const ENTRY_TEXT = { shore: "entrada desde costa", boat: "entrada desde barco" };

// «temperatura 19 °C, visibilidad 22 m, presiones 200 → 65 bar».
export function suggestionSummary(suggestions) {
  return [
    suggestions.waterTemperatureC !== undefined && `temperatura ${formatNumber(suggestions.waterTemperatureC)} °C`,
    suggestions.airTemperatureC !== undefined && `aire ${formatNumber(suggestions.airTemperatureC)} °C`,
    suggestions.visibilityMeters !== undefined && `visibilidad ${formatNumber(suggestions.visibilityMeters)} m`,
    suggestions.startPressureBar !== undefined && `presiones ${suggestions.startPressureBar} → ${suggestions.endPressureBar} bar`,
    suggestions.currentStrength && CURRENT_TEXT[suggestions.currentStrength],
    suggestions.entryType && ENTRY_TEXT[suggestions.entryType]
  ].filter(Boolean).join(", ");
}
