import test from "node:test";
import assert from "node:assert/strict";

// Minimal DOM stand-ins: enough for validateForm and the field errors.
class FakeElement {
  constructor() { this.attributes = new Map(); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  removeAttribute(name) { this.attributes.delete(name); }
}
globalThis.HTMLInputElement = class extends FakeElement {};
globalThis.HTMLTextAreaElement = class extends FakeElement {};
globalThis.HTMLSelectElement = class extends FakeElement {};
const byId = new Map();
globalThis.document = {
  getElementById: (id) => byId.get(id) || null,
  createElement: () => {
    const element = new FakeElement();
    element.remove = () => byId.delete(element.id);
    return element;
  }
};

const { validateForm, setMessage, isFormBusy } = await import("../js/forms.js");

function input(name, { valid = true, type = "text" } = {}) {
  const field = new HTMLInputElement();
  Object.assign(field, {
    name, type, focused: false,
    checkValidity: () => valid,
    validity: { valueMissing: !valid },
    focus() { this.focused = true; },
    closest: () => null,
    insertAdjacentElement(_position, element) { byId.set(element.id, element); }
  });
  return field;
}

function form(fields) {
  const elements = Object.assign([...fields], Object.fromEntries(fields.map((field) => [field.name, field])));
  const result = { id: "test-form", elements, querySelectorAll: () => fields };
  fields.forEach((field) => { field.form = result; });
  return result;
}

test("native errors come first, then the form's own rules; the first one gets focus", () => {
  const name = input("name", { valid: false });
  const buddies = input("buddiesText");
  const photos = input("photos");
  const target = form([name, buddies, photos]);
  const valid = validateForm(target, () => [["buddiesText", "Demasiados"], ["photos", "Formato"]]);
  assert.equal(valid, false);
  assert.ok(name.focused && !buddies.focused);
  assert.equal(buddies.getAttribute("aria-invalid"), "true");
  assert.equal(byId.get("test-form-buddiesText-error").textContent, "Demasiados");
  assert.equal(buddies.getAttribute("aria-describedby"), "test-form-buddiesText-error");
  assert.equal(photos.getAttribute("aria-invalid"), "true");
});

test("a valid form clears earlier errors and focuses nothing", () => {
  const buddies = input("buddiesText");
  const target = form([buddies, input("token", { type: "hidden", valid: false })]);
  assert.equal(validateForm(target, () => [["buddiesText", "x"]]), false);
  assert.ok(buddies.focused);
  buddies.focused = false;
  assert.equal(validateForm(target), true);
  assert.equal(buddies.getAttribute("aria-invalid"), "false");
  assert.equal(buddies.getAttribute("aria-describedby"), null);
  assert.equal(byId.has("test-form-buddiesText-error"), false);
  assert.equal(buddies.focused, false);
});

// A decimal field (decimal.js): its parser's message reaches validateForm
// through setCustomValidity, like any native constraint.
function decimalInput(name, value, dataset) {
  const field = input(name);
  let custom = "";
  Object.defineProperties(field, Object.getOwnPropertyDescriptors({
    value,
    dataset: { decimal: "", ...dataset },
    setCustomValidity(message) { custom = message; },
    checkValidity: () => custom === "",
    get validity() { return { customError: custom !== "" }; },
    get validationMessage() { return custom; }
  }));
  return field;
}

test("decimal fields are checked by their parser on submit", () => {
  const ballast = decimalInput("ballastKg", "22,4", { min: "0", max: "20", step: "0.01", unit: "kg" });
  const depth = decimalInput("maxDepthMeters", "9,5", { min: "0.01", max: "150", step: "0.01", unit: "m" });
  const target = form([depth, ballast]);
  assert.equal(validateForm(target), false);
  assert.ok(ballast.focused && !depth.focused);
  assert.equal(byId.get("test-form-ballastKg-error").textContent, "El lastre utilizado no puede superar 20 kg.");
  assert.equal(depth.getAttribute("aria-invalid"), "false");
  ballast.value = "1,5";
  assert.equal(validateForm(target), true);
  depth.value = "texto";
  assert.equal(validateForm(target), false);
  assert.equal(
    byId.get("test-form-maxDepthMeters-error").textContent,
    "Escribe la profundidad máxima solo con números; usa coma o punto para los decimales."
  );
});

test("messages show their type and hide when empty; busy reads aria-busy", () => {
  const element = {};
  setMessage(element, "Guardado", "success");
  assert.deepEqual(element, { textContent: "Guardado", className: "message message-success", hidden: false });
  setMessage(element, "");
  assert.deepEqual(element, { textContent: "", className: "message message-error", hidden: true });
  const target = new FakeElement();
  assert.equal(isFormBusy(target), false);
  target.setAttribute("aria-busy", "true");
  assert.equal(isFormBusy(target), true);
});
