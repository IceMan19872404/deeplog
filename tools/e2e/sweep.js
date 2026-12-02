// Uso: BASE=http://localhost:8180 node sweep.js — desbordamiento de 320 a 1440 px en cada pestaña y errores de consola o CSP
const { chromium } = require("playwright");
const BASE = require("./base.js");
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const problems = [];
  p.on("console", (m) => { if (/Content Security|Refused/.test(m.text()) || (m.type() === "error" && !/401|Failed to load/.test(m.text()))) problems.push(m.text()); });
  p.on("pageerror", (e) => problems.push(e.message));
  await p.goto(BASE);
  await p.locator('#login-form [name="email"]').fill("carlos.prueba@example.com");
  await p.locator('#login-form [name="password"]').fill("DeepLog2026!");
  await p.locator('#login-form button[type="submit"]').click();
  await p.locator("#dashboard-view").waitFor({ state: "visible" });
  const tabs = (process.env.TABS || "inicio,inmersiones,mapa,estadisticas,aprendizaje,perfil").split(",");
  const bad = [];
  for (const t of tabs) {
    await p.evaluate((h) => { location.hash = h; }, "#/" + t); await p.waitForTimeout(900);
    const visible = await p.evaluate((t) => !document.querySelector(`[data-tab-panel="${t}"]`)?.hidden, t);
    if (!visible) bad.push(`${t}: panel oculto`);
    for (let w = 320; w <= 1440; w += 20) {
      await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(50);
      const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o > 0) bad.push(`${t}@${w}:${o}`);
    }
  }
  console.log(bad.length ? "FAIL " + bad.join(" ") : `PASS sin desbordamiento 320-1440 en ${tabs.length} pestañas`);
  console.log(problems.length ? "FAIL consola: " + problems.join(" | ") : "PASS sin errores de consola ni CSP");
  await b.close();
})();
