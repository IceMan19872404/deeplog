import test from "node:test";
import assert from "node:assert/strict";
import {
  decimalMessage,
  decimalRules,
  decimalsForStep,
  formatDecimalInput,
  parseDecimal
} from "../js/decimal.js";

const ok = (text, rules) => parseDecimal(text, rules).value;
const error = (text, rules) => parseDecimal(text, rules).error;

test("a comma and a dot are both decimal separators", () => {
  assert.equal(ok("9,5"), 9.5);
  assert.equal(ok("9.5"), 9.5);
  assert.equal(ok("18,50"), 18.5);
  assert.equal(ok("0,01"), 0.01);
  assert.equal(ok(",5"), 0.5);
  assert.equal(ok(".5"), 0.5);
  assert.equal(ok("12"), 12);
  assert.equal(ok("007"), 7);
});

test("surrounding spaces are ignored and an empty text is not an error", () => {
  assert.equal(ok("  9,5\t"), 9.5);
  assert.deepEqual(parseDecimal(""), { value: null, error: null });
  assert.deepEqual(parseDecimal("   "), { value: null, error: null });
  assert.deepEqual(parseDecimal(undefined), { value: null, error: null });
  assert.deepEqual(parseDecimal(null), { value: null, error: null });
});

test("every minus a phone keyboard or a copied text can bring works, and so does plus", () => {
  for (const minus of ["-", "−", "‒", "–", "—", "﹣", "－"]) {
    assert.equal(ok(`${minus}3,70`), -3.7, `minus U+${minus.codePointAt(0).toString(16)}`);
  }
  assert.equal(ok("+4,2"), 4.2);
  assert.equal(ok("-0"), 0);
  assert.ok(Object.is(ok("-0,0"), 0));
});

test("two or more separators are ambiguous (thousands or decimals?) and rejected", () => {
  for (const text of ["1.234,5", "1,234.5", "1.234.567", "1,2,3", "1..5", "1,,5", "-1.234,5"]) {
    assert.equal(error(text), "ambiguous", text);
  }
});

test("one separator is always decimal, so «1.234» is 1.234 and never 1234", () => {
  assert.equal(ok("1.234"), 1.234);
  assert.equal(ok("1,234"), 1.234);
  // With the field's precision a thousands separator is caught anyway.
  assert.equal(error("1.234", { decimals: 2 }), "decimals");
});

test("anything that is not a plain number is invalid", () => {
  for (const text of ["abc", "9,5 m", "m9", "9 5", "1 234", "1e3", "Infinity", "NaN", "0x10", ".", ",", "9,", "9.", "-", "+", "--5", "+-5", "5-", "½", "٣", "١٢"]) {
    assert.equal(error(text), "invalid", JSON.stringify(text));
    assert.equal(ok(text), null, JSON.stringify(text));
  }
});

test("the precision matches the HTML step and the API (trailing zeros do not count)", () => {
  assert.equal(error("9,555", { decimals: 2 }), "decimals");
  assert.equal(ok("9,55", { decimals: 2 }), 9.55);
  assert.equal(ok("9,500", { decimals: 2 }), 9.5);
  assert.equal(error("45,5", { decimals: 0 }), "decimals");
  assert.equal(ok("45,0", { decimals: 0 }), 45);
  assert.equal(ok("41,70212", { decimals: 5 }), 41.70212);
  assert.equal(error("41,702123", { decimals: 5 }), "decimals");
});

test("limits are inclusive and keep the number for the message", () => {
  const ballast = { min: 0, max: 20, decimals: 2 };
  assert.equal(ok("0", ballast), 0);
  assert.equal(ok("20", ballast), 20);
  assert.deepEqual(parseDecimal("22,4", ballast), { value: 22.4, error: "max" });
  assert.deepEqual(parseDecimal("-1", ballast), { value: -1, error: "min" });
  const depth = { min: 0.01, max: 150, decimals: 2 };
  assert.equal(error("0", depth), "min");
  assert.equal(ok("0,01", depth), 0.01);
  assert.equal(error("150,01", depth), "max");
  const latitude = { min: -90, max: 90, decimals: 5 };
  assert.equal(ok("−90", latitude), -90);
  assert.equal(error("-90,00001", latitude), "min");
});

test("the format check runs before the range check", () => {
  assert.equal(error("1.234,5", { max: 20 }), "ambiguous");
  assert.equal(error("abc", { min: 0 }), "invalid");
  assert.equal(error("99,999", { max: 20, decimals: 2 }), "decimals");
});

test("steps give the number of decimals", () => {
  assert.equal(decimalsForStep("1"), 0);
  assert.equal(decimalsForStep("0.1"), 1);
  assert.equal(decimalsForStep("0.01"), 2);
  assert.equal(decimalsForStep("0.00001"), 5);
  assert.equal(decimalsForStep(undefined), 0);
});

test("the rules come from the field's data attributes", () => {
  const input = { dataset: { decimal: "", min: "0", max: "20", step: "0.01", unit: "kg" } };
  assert.deepEqual(decimalRules(input), { min: 0, max: 20, decimals: 2, unit: "kg" });
  assert.deepEqual(decimalRules({ dataset: { decimal: "" } }), { min: undefined, max: undefined, decimals: undefined, unit: "" });
});

test("values are shown for editing with a comma, no grouping and no trailing zeros", () => {
  assert.equal(formatDecimalInput(9.5), "9,5");
  assert.equal(formatDecimalInput("18.50"), "18,5");
  assert.equal(formatDecimalInput(1234.5), "1234,5");
  assert.equal(formatDecimalInput(-3.70210), "-3,7021");
  assert.equal(formatDecimalInput("41.70210"), "41,7021");
  assert.equal(formatDecimalInput(0.00001), "0,00001");
  assert.equal(formatDecimalInput(61), "61");
  assert.equal(formatDecimalInput(null), "");
  assert.equal(formatDecimalInput(""), "");
  // What the form shows parses back to the same number.
  for (const value of [9.5, 0.01, -89.99999, 150, 2.9946]) {
    assert.equal(parseDecimal(formatDecimalInput(value)).value, value);
  }
});

test("messages in Spanish name the field, the limit and its unit", () => {
  const ballast = { min: 0, max: 20, decimals: 2, unit: "kg" };
  assert.equal(decimalMessage("ballastKg", "22,4", ballast), "El lastre utilizado no puede superar 20 kg.");
  assert.equal(decimalMessage("ballastKg", "-1", ballast), "El lastre utilizado debe ser igual o superior a 0 kg.");
  assert.equal(decimalMessage("ballastKg", "6,5", ballast), "");
  assert.equal(decimalMessage("ballastKg", "", ballast), "");
  assert.equal(
    decimalMessage("maxDepthMeters", "nueve", { min: 0.01, max: 150, decimals: 2, unit: "m" }),
    "Escribe la profundidad máxima solo con números; usa coma o punto para los decimales."
  );
  assert.equal(
    decimalMessage("maxDepthMeters", "0", { min: 0.01, max: 150, decimals: 2, unit: "m" }),
    "La profundidad máxima debe ser igual o superior a 0,01 m."
  );
  assert.equal(
    decimalMessage("maxDepthMeters", "1.234,5", { max: 150, decimals: 2 }),
    "La profundidad máxima lleva más de un separador. Escribe una sola coma (o un punto) para los decimales y no separes los miles."
  );
  assert.equal(decimalMessage("suitThicknessMm", "5,25", { decimals: 1 }), "El grosor del traje admite hasta 1 decimal.");
  assert.equal(decimalMessage("maxDepthMeters", "9,555", { decimals: 2 }), "La profundidad máxima admite hasta 2 decimales.");
  assert.equal(decimalMessage("durationMinutes", "45,5", { min: 1, max: 300, decimals: 0, unit: "min" }), "La duración debe ser un número entero.");
  assert.equal(decimalMessage("durationMinutes", "4x", { decimals: 0 }), "Escribe la duración solo con cifras, sin letras ni decimales.");
  assert.equal(decimalMessage("latitude", "95", { min: -90, max: 90, decimals: 5 }), "La latitud no puede superar 90.");
  assert.equal(decimalMessage("longitude", "−181", { min: -180, max: 180, decimals: 5 }), "La longitud debe ser igual o superior a -180.");
  assert.equal(decimalMessage("divingSince", "2.019", { min: 1950, max: 2026, decimals: 0 }), "El año de inicio debe ser un número entero.");
});
