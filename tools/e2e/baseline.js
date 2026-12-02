// Deterministic screenshots of every view for a pixel-exact before/after diff.
// Uso: node baseline.js <carpeta>  (con BASE=http://localhost:8180)
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const BASE = require("./base.js");

(async () => {
  const browser = await chromium.launch();
  const problems = [];
  for (const theme of ["light", "dark"]) {
    for (const [label, viewport] of [["desk", { width: 1366, height: 900 }], ["mob", { width: 390, height: 844 }]]) {
      const context = await browser.newContext({ viewport, colorScheme: theme, reducedMotion: "reduce" });
      const page = await context.newPage();
      page.on("console", (m) => { if (/Content Security|Refused/.test(m.text()) || (m.type() === "error" && !/401|Failed to load/.test(m.text()))) problems.push(`${theme}-${label}: ${m.text()}`); });
      // Freeze time-dependent bits (greeting date, "hace N días") to a fixed instant.
      await page.addInitScript(() => {
        const fixed = new Date("2026-11-22T10:00:00Z").getTime();
        const RealDate = Date;
        class FixedDate extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }
        globalThis.Date = FixedDate;
      });
      const shot = async (name, opts = {}) => {
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${OUT}/${theme}-${label}-${name}.png`, fullPage: true, animations: "disabled", caret: "hide", ...opts });
      };
      await page.goto(BASE);
      await shot("auth-login");
      await page.locator('.auth-tab:has-text("Crear cuenta")').click();
      await shot("auth-register");
      await page.locator('.auth-tab:has-text("Iniciar sesión")').click();
      await page.locator('#login-form [name="email"]').fill("carlos.prueba@example.com");
      await page.locator('#login-form [name="password"]').fill("DeepLog2026!");
      await page.locator('#login-form button[type="submit"]').click();
      await page.locator("#dashboard-view").waitFor({ state: "visible" });
      await page.waitForTimeout(1500);
      for (const tab of ["inicio", "inmersiones", "mapa", "estadisticas", "perfil"]) {
        await page.evaluate((t) => { location.hash = "#/" + t; }, tab);
        await page.waitForTimeout(900);
        await page.mouse.move(0, 0);
        await shot(tab);
      }
      await page.evaluate(() => { location.hash = "#/inmersiones"; });
      await page.waitForTimeout(600);
      await page.locator(".dive-card").first().click();
      await page.locator("#detail-content").waitFor({ state: "visible" });
      await page.waitForTimeout(900);
      await shot("detail", { fullPage: false });
      await page.keyboard.press("Escape");
      await page.locator("[data-open-dive-form]:visible").first().click();
      await page.waitForTimeout(600);
      await shot("form", { fullPage: false });
      await page.keyboard.press("Escape");
      await context.close();
    }
  }
  console.log(JSON.stringify({ problems }));
  await browser.close();
})();
