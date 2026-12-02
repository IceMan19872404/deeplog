// Decimal numbers typed by people (TD-044). `type="number"` is not used for
// them: with a Spanish keyboard Chromium drops the comma, so «9,5» became 95
// without any error. Numeric fields are plain text fields read by this
// module, which accepts a comma or a dot and rejects anything else.
//
// A numeric field in the HTML:
//
//   <input name="ballastKg" type="text" inputmode="decimal" autocomplete="off"
//          data-decimal data-min="0" data-max="20" data-step="0.01" data-unit="kg">
//
// - data-min / data-max: the same limits the API validates (inclusive).
// - data-step: the precision ("1" for whole numbers, "0.01" for two
//   decimals). It also sets the decimals shown when the value is edited.
// - data-unit: optional, added to the range messages («… no puede superar 20 kg»).
// - inputmode="numeric" for whole numbers. Coordinates leave inputmode out so
//   the full keyboard, which has the minus sign on iPhone, is used (TD-040).
// - `required` works as usual; an empty field is not a number error.
//
// forms.js runs `syncDecimalValidity` on every input event and before each
// submit, so the message reaches the field through the usual constraint
// validation (customError), the inline error and the live region. Payloads
// read values with `parseDecimal(text).value`; fields are filled with
// `formatDecimalInput(value)`.

import { fieldReference } from "./validation-messages.js?v=20261130-2";

// Hyphen-minus, minus sign (U+2212), figure dash, en and em dash, small and
// full-width hyphen-minus: phone keyboards and copied text use all of them.
const MINUS = /^[-−‒–—﹣－]/;
const SHAPE = /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;

function decimalsIn(digits) {
  return digits.replace(/0+$/, "").length;
}

// Digits after the separator allowed by a step such as "0.01" (2) or "1" (0).
export function decimalsForStep(step) {
  const [, fraction = ""] = String(step ?? "").split(".");
  return fraction.length;
}

/**
 * Reads a number written with a decimal comma or dot.
 *
 * @param {string} text what the person typed
 * @param {{ min?: number, max?: number, decimals?: number }} [rules]
 * @returns {{ value: number | null, error: null | "invalid" | "ambiguous" | "decimals" | "min" | "max" }}
 *   `value` is null for an empty text and for any error except a range one
 *   (min/max), which keeps the number so the message can be precise.
 *
 * - «9,5», «9.5», «,5», «-3,2», «−3,2» (U+2212) and «+4» are valid.
 * - Exactly one separator, always decimal: «1.234» is 1.234, never 1234.
 *   Two or more separators («1.234,5», «1,2,3») are ambiguous and rejected.
 * - Spaces inside, letters, exponents («1e3»), «9,» and «.» are invalid.
 * - Trailing zeros do not count as decimals: «9,500» is 9.5.
 */
export function parseDecimal(text, { min, max, decimals } = {}) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return { value: null, error: null };
  const normalized = trimmed.replace(MINUS, "-");
  if ((normalized.match(/[.,]/g) || []).length > 1 && /^[+-]?[\d.,]+$/.test(normalized)) {
    return { value: null, error: "ambiguous" };
  }
  if (!SHAPE.test(normalized)) return { value: null, error: "invalid" };

  const [, fraction = ""] = normalized.split(/[.,]/);
  if (decimals !== undefined && decimalsIn(fraction) > decimals) return { value: null, error: "decimals" };
  const value = Number(normalized.replace(",", "."));
  if (min !== undefined && value < min) return { value, error: "min" };
  if (max !== undefined && value > max) return { value, error: "max" };
  return { value: Object.is(value, -0) ? 0 : value, error: null };
}

// A value from the API (number or numeric string) as a person would type it
// in Spanish: decimal comma, no thousands separator, no trailing zeros.
const inputFormat = new Intl.NumberFormat("es-ES", { useGrouping: false, maximumFractionDigits: 10 });

export function formatDecimalInput(value) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? inputFormat.format(number) : String(value);
}

// The rules a field declares through its data-* attributes.
export function decimalRules(input) {
  const { min, max, step, unit } = input.dataset;
  return {
    min: min === undefined || min === "" ? undefined : Number(min),
    max: max === undefined || max === "" ? undefined : Number(max),
    decimals: step === undefined || step === "" ? undefined : decimalsForStep(step),
    unit: unit || ""
  };
}

const withUnit = (value, unit) => `${formatDecimalInput(value)}${unit ? ` ${unit}` : ""}`;

// The Spanish message for a field's current text, or "" when it is valid.
export function decimalMessage(name, text, rules = {}) {
  const { error } = parseDecimal(text, rules);
  if (!error) return "";
  const { label, article, plural } = fieldReference(name);
  const subject = `${article[0].toUpperCase()}${article.slice(1)} ${label}`;
  const wholeNumbers = rules.decimals === 0;
  switch (error) {
    case "ambiguous":
      return `${subject} lleva más de un separador. Escribe una sola coma (o un punto) para los decimales y no separes los miles.`;
    case "decimals":
      return wholeNumbers
        ? `${subject} ${plural ? "deben" : "debe"} ser un número entero.`
        : `${subject} ${plural ? "admiten" : "admite"} hasta ${rules.decimals} ${rules.decimals === 1 ? "decimal" : "decimales"}.`;
    case "min":
      return `${subject} ${plural ? "deben" : "debe"} ser igual o superior a ${withUnit(rules.min, rules.unit)}.`;
    case "max":
      return `${subject} no ${plural ? "pueden" : "puede"} superar ${withUnit(rules.max, rules.unit)}.`;
    default:
      return wholeNumbers
        ? `Escribe ${article} ${label} solo con cifras, sin letras ni decimales.`
        : `Escribe ${article} ${label} solo con números; usa coma o punto para los decimales.`;
  }
}

export function isDecimalField(element) {
  return Boolean(element?.dataset) && "decimal" in element.dataset;
}

// Puts the field's message into constraint validation (validity.customError).
export function syncDecimalValidity(input) {
  input.setCustomValidity(decimalMessage(input.name, input.value, decimalRules(input)));
}
