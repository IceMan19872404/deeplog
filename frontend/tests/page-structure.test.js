import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const tagOf = (selector) => html.match(new RegExp(`<[a-z]+\\b[^>]*${selector}[^>]*>`))?.[0] || "";

test("lists and loading states are not live regions", () => {
  for (const selector of ['id="dives-list"', 'class="stats-grid"', 'id="dives-loading"', 'id="stats-loading"', 'id="advanced-insights-loading"', 'id="learning-loading"']) {
    const tag = tagOf(selector);
    assert.ok(tag, selector);
    assert.doesNotMatch(tag, /aria-live|role="status"/, `${selector} should not be announced`);
  }
});

test("pagination announces only the page label", () => {
  assert.match(tagOf('id="page-label"'), /role="status"/);
});

test("every tab panel starts with its own <h1>", () => {
  const headings = [...html.matchAll(/<(h\d)\b[^>]*data-tab-heading[^>]*>/g)].map((match) => match[1]);
  assert.deepEqual(headings, ["h1", "h1", "h1", "h1", "h1", "h1"]);
});

test("the learning timeline lives in Aprendizaje, not in Estadísticas", () => {
  // From a panel's opening tag to the next panel (or the end of the dashboard).
  const panel = (id) => {
    const start = html.indexOf(`id="panel-${id}"`);
    const next = html.indexOf('<section id="panel-', start);
    return html.slice(start, next < 0 ? html.indexOf("</section>\n      </section>", start) : next);
  };
  assert.match(panel("aprendizaje"), /id="reflection-evolution"/);
  assert.doesNotMatch(panel("estadisticas"), /reflection-evolution|learning-timeline-card/);
  assert.match(html, /<a class="tab-link" href="#\/aprendizaje" data-tab-link="aprendizaje">/);
});

test("the centring variant is one attribute on <html> with styles for both values", async () => {
  const variant = html.match(/<html\b[^>]*\sdata-centrado="([a-z]+)"/)?.[1];
  assert.ok(["equilibrado", "completo"].includes(variant), `data-centrado="${variant}"`);
  const css = await readFile(new URL("../styles/19-centered-cards.css", import.meta.url), "utf8");
  assert.match(css, /:root\[data-centrado="completo"\]/);
});

// From an element's opening tag to its closing </tag>, for markup without
// nested tags of the same name.
const block = (selector, tag) => {
  const start = html.indexOf(selector);
  return html.slice(start, html.indexOf(`</${tag}>`, start));
};

test("the dive form puts the essentials first and folds the rest (U4)", () => {
  const form = html.match(/<form id="dive-form"[\s\S]*?<\/form>/)[0];
  const essentials = block('class="essential-section"', "fieldset");
  for (const name of ["name", "date", "durationMinutes", "maxDepthMeters", "diveCenter"]) {
    assert.match(essentials, new RegExp(`name="${name}"`), name);
  }
  const sections = [...form.matchAll(/<details id="([\w-]+)" class="[^"]*\bform-section\b[^"]*">\s*<summary>[^<]+<span class="form-section-summary" data-section-summary><\/span><\/summary>/g)]
    .map((match) => match[1]);
  assert.deepEqual(sections, [
    "equipment-details", "conditions-section", "companions-details", "photos-details", "location-details", "notes-details"
  ]);
  // «Guardar» is the form's last block, so the sticky bar ends it.
  assert.match(form, /<div class="dialog-actions">[\s\S]*id="save-dive-button"[\s\S]*<\/div>\s*<\/form>$/);
  assert.match(tagOf('id="copy-last-text"'), /role="status"/);
});

test("the dive sheet keeps its actions in a bar and ends with Eliminar (U6, U9)", () => {
  const sheet = block('id="detail-content"', "article");
  const bar = block('class="detail-action-bar"', "div");
  assert.deepEqual([...bar.matchAll(/<button id="([\w-]+)"/g)].map((match) => match[1]),
    ["detail-edit", "export-dive-pdf", "open-share-dialog"]);
  assert.ok(sheet.indexOf('id="detail-delete"') > sheet.indexOf('id="reflection-form"'));
  assert.ok(sheet.indexOf('id="detail-delete"') < sheet.indexOf('class="detail-action-bar"'));
});
