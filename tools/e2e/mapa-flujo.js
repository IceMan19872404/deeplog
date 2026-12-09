const { chromium } = require("playwright");
const BASE = require("./base.js");
const OUT = process.env.OUT || require("path").join(__dirname, "salida", "mapa");
require("fs").mkdirSync(OUT, { recursive: true });
const ok = (c, m) => console.log(c ? "PASS" : "FAIL", m);
(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript((t) => localStorage.setItem("deeplog.theme", t), process.env.THEME || "dark");
  const page = await context.newPage();
  const problems = []; const requests = [];
  page.on("console", (m) => { if (m.type() === "error" || /Content Security Policy|Refused/.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push("pageerror " + e.message));
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(BASE);
  await page.locator('#login-form [name="email"]').fill("carlos.prueba@example.com");
  await page.locator('#login-form [name="password"]').fill("DeepLog2026!");
  await page.locator('#login-form button[type="submit"]').click();
  await page.locator("#dashboard-view").waitFor({ state: "visible" });
  const bootRequests = requests.filter((u) => /world-map-data|dive-map|map-panel|assets\/map/.test(u));
  ok(bootRequests.length === 0, `el arranque no descarga el mapa (${bootRequests.length})`);
  await page.goto(BASE + "/#/mapa");
  await page.locator("#dive-map .map-pin").first().waitFor();
  await page.waitForTimeout(800);
  const totalSites = await page.locator(".map-site").count();
  // Select Illes Medes from the list → zooms to detail level 2
  await page.locator(".map-site", { hasText: "Illes Medes" }).click();
  await page.waitForTimeout(1500);
  const d2 = requests.filter((u) => u.includes("/assets/map/d2/"));
  ok(d2.length > 0 && d2.length <= 4, `teselas d2 cargadas al acercar: ${d2.map((u) => u.split("/map/")[1]).join(", ")}`);
  ok(await page.locator("#map-card:not([hidden])").count() === 1, "ficha abierta desde la lista");
  const href = await page.locator(".map-card-link").getAttribute("href");
  ok(/^#\/inmersiones\?near=42\.\d+,3\.\d+,[\d.]+$/.test(href), `enlace a la bitácora ${href}`);
  ok(await page.locator('.map-pin[aria-current="true"]').count() === 1, "chincheta resaltada");
  await page.locator(".map-stage").screenshot({ path: `${OUT}/${(process.env.THEME || "dark")}-escritorio-3-detalle.png` });
  // keyboard: focus surface, zoom in with +, pan with arrow
  await page.locator(".map-card-close").click();
  await page.locator("#dive-map .map-surface").focus();
  const vb0 = await page.locator("#dive-map svg").getAttribute("viewBox");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(100);
  const vb1 = await page.locator("#dive-map svg").getAttribute("viewBox");
  ok(vb0 !== vb1, "las flechas mueven el mapa");
  await page.keyboard.press("-");
  await page.waitForTimeout(500);
  await page.keyboard.press("-");
  await page.waitForTimeout(900);
  ok((await page.locator("#map-announcer").textContent()).includes("km de ancho"), "se anuncia el zoom: " + await page.locator("#map-announcer").textContent());
  // pin click opens card and moves focus
  await page.locator("#dive-map .map-pin:not(.is-group)").first().click();
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.activeElement?.id) === "map-card-title", "la ficha recibe el foco al pulsar una chincheta");
  await page.keyboard.press("Escape");
  ok(await page.evaluate(() => document.activeElement?.classList.contains("map-pin")), "Escape cierra la ficha y devuelve el foco a la chincheta");
  // wheel zoom
  const box = await page.locator("#dive-map").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const vb2 = await page.locator("#dive-map svg").getAttribute("viewBox");
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(300);
  ok(vb2 !== await page.locator("#dive-map svg").getAttribute("viewBox"), "la rueda acerca");
  // drag
  const vb3 = await page.locator("#dive-map svg").getAttribute("viewBox");
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40, { steps: 6 }); await page.mouse.up();
  ok(vb3 !== await page.locator("#dive-map svg").getAttribute("viewBox"), "arrastrar mueve el mapa");
  // Ver todo
  await page.getByRole("button", { name: "Ver todo" }).click();
  await page.waitForTimeout(600);
  // filters
  await page.selectOption("#map-filters [name=year]", "2025");
  await page.waitForTimeout(300);
  const items = await page.locator(".map-site").count();
  ok(items > 0 && items < totalSites, `filtro año 2025: ${items} sitios · ${await page.locator("#map-filter-summary").textContent()}`);
  await page.selectOption("#map-filters [name=depth]", "30-40");
  await page.waitForTimeout(300);
  ok(await page.locator(".map-site").count() >= 1, `filtro 30–40 m: ${await page.locator(".map-site").count()}`);
  await page.locator("#map-filters-reset").click();
  await page.waitForTimeout(300);
  ok(await page.locator(".map-site").count() === totalSites, `quitar filtros (${totalSites} sitios)`);
  // group pin → zoom + card
  const group = page.locator("#dive-map .map-pin.is-group").first();
  if (await group.count()) { await group.click(); await page.waitForTimeout(800); ok((await page.locator("#map-card h2").textContent()).includes("sitios"), "ficha de grupo"); }
  // picker in editor
  await page.goto(BASE + "/#/inmersiones");
  await page.waitForTimeout(500);
  await page.locator("#panel-inmersiones [data-open-dive-form]").first().click();
  await page.locator("#dive-dialog").waitFor({ state: "visible" });
  await page.locator("#location-details > summary").click(); // folded since TD-049
  await page.locator("#pick-location-on-map").click();
  await page.locator("#map-picker-dialog").waitFor({ state: "visible" });
  await page.waitForTimeout(800);
  const pbox = await page.locator("#map-picker-map").boundingBox();
  await page.mouse.click(pbox.x + pbox.width * 0.45, pbox.y + pbox.height * 0.5);
  await page.waitForTimeout(300);
  await page.locator("#map-picker-dialog").screenshot({ path: `${OUT}/${(process.env.THEME || "dark")}-escritorio-4-elegir.png` });
  ok((await page.locator("#map-picker-status").textContent()).includes("Punto elegido"), "estado del punto elegido: " + await page.locator("#map-picker-status").textContent());
  await page.locator("#confirm-map-picker").click();
  const lat = await page.locator('#dive-form [name=latitude]').inputValue();
  const lng = await page.locator('#dive-form [name=longitude]').inputValue();
  const prec = await page.locator('#dive-form [name=locationPrecision]').inputValue();
  ok(/^-?\d+\.\d{5}$/.test(lat) && /^-?\d+\.\d{5}$/.test(lng) && prec === "approximate", `formulario relleno ${lat}, ${lng}, ${prec}`);
  ok(await page.locator("#map-picker-dialog").evaluate((d) => !d.open) && await page.locator("#dive-dialog").evaluate((d) => d.open), "el selector se cierra y el formulario sigue abierto");
  ok(await page.locator('#dive-form [name=latitude]').evaluate((i) => i.checkValidity()), "la latitud es válida");
  const external = requests.filter((u) => !u.startsWith(BASE) && !u.startsWith("data:"));
  ok(external.length === 0, `sin peticiones a terceros (${external.length})`);
  ok(problems.length === 0, "sin errores ni avisos de CSP " + problems.join(" | "));
  await browser.close();
})();
