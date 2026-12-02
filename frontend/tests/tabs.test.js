import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DEFAULT_TAB, TABS, createTabs, hashForTab, isTabHash, tabFromHash } from "../js/tabs.js";

test("each section has its own address and unknown ones fall back to Inicio", () => {
  assert.equal(tabFromHash("#/mapa"), "mapa");
  assert.equal(tabFromHash("#/perfil/"), "perfil");
  assert.equal(tabFromHash("#/inmersiones?q=medes&photos=1"), "inmersiones");
  assert.equal(tabFromHash("#/no-existe"), DEFAULT_TAB);
  assert.equal(tabFromHash(""), DEFAULT_TAB);
  assert.equal(hashForTab("estadisticas"), "#/estadisticas");
  assert.equal(hashForTab("otra"), "#/inicio");
});

test("the router ignores in-page anchors such as the skip link", () => {
  assert.equal(isTabHash("#main-content"), false);
  assert.equal(isTabHash("#/inmersiones"), true);
});

test("every tab has a link and a panel in the page, in depth order", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const links = [...html.matchAll(/data-tab-link="([a-z]+)"/g)].map((m) => m[1]);
  const panels = [...html.matchAll(/data-tab-panel="([a-z]+)"/g)].map((m) => m[1]);
  const ids = TABS.map((tab) => tab.id);
  assert.deepEqual(links, ids);
  assert.deepEqual(panels, ids);
  assert.deepEqual(TABS.map((tab) => tab.depth), ["0 m", "10 m", "20 m", "30 m", "40 m", "50 m"]);
});

test("focusCurrent moves focus to the current panel heading and keeps the route", () => {
  const focused = [];
  const heading = (id) => ({ setAttribute() {}, focus: () => focused.push(id) });
  const panels = TABS.map(({ id }) => ({ dataset: { tabPanel: id }, hidden: false, querySelector: () => heading(id) }));
  const links = TABS.map(({ id }) => ({ dataset: { tabLink: id }, setAttribute() {}, removeAttribute() {} }));
  const root = { querySelectorAll: (selector) => (selector.includes("link") ? links : panels) };
  const changes = [];
  globalThis.window = { addEventListener() {}, scrollTo() {} };
  globalThis.location = { hash: "#/perfil" };
  try {
    const tabs = createTabs({ root, onChange: (id) => changes.push(id) });
    tabs.focusCurrent();
    assert.deepEqual(focused, []);
    tabs.start();
    tabs.focusCurrent();
    assert.deepEqual(focused, ["perfil"]);
    assert.deepEqual(changes, ["perfil"]);
    assert.equal(location.hash, "#/perfil");
  } finally {
    delete globalThis.window;
    delete globalThis.location;
  }
});

test("a new query on the same section does not move focus to its heading", () => {
  const focused = [];
  const heading = (id) => ({ setAttribute() {}, focus: () => focused.push(id) });
  const panels = TABS.map(({ id }) => ({ dataset: { tabPanel: id }, hidden: false, querySelector: () => heading(id) }));
  const links = TABS.map(({ id }) => ({ dataset: { tabLink: id }, setAttribute() {}, removeAttribute() {} }));
  const root = { querySelectorAll: (selector) => (selector.includes("link") ? links : panels) };
  let onHashChange;
  globalThis.window = { addEventListener: (_type, handler) => { onHashChange = handler; }, scrollTo() {} };
  globalThis.location = { hash: "#/inmersiones" };
  try {
    createTabs({ root }).start();
    const go = (hash, oldHash) => {
      location.hash = hash;
      onHashChange({ oldURL: `https://deeplog.test/${oldHash}` });
    };
    go("#/inmersiones?q=medes", "#/inmersiones");
    go("#/inmersiones", "#/inmersiones?q=medes");
    assert.deepEqual(focused, []);
    go("#/inmersiones/", "#/inmersiones");
    assert.deepEqual(focused, ["inmersiones"]);
    go("#/mapa", "#/inmersiones/");
    go("#/inmersiones?near=1,2,3", "#/mapa");
    assert.deepEqual(focused, ["inmersiones", "mapa", "inmersiones"]);
  } finally {
    delete globalThis.window;
    delete globalThis.location;
  }
});
