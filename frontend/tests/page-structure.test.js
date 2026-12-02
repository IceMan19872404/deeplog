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
