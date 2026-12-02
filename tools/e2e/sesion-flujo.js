// La sesión sobrevive a recargas, pestañas simultáneas y fallos de red (E1, E19).
// Uso: BASE=http://localhost:8180 node sesion-flujo.js
// Pone delante de BASE un proxy propio que retrasa, corta o falla peticiones.
// No crea ni borra inmersiones. Solo abre y cierra sesiones de la cuenta demo.
const http = require("http");
const { chromium } = require("playwright");
const BASE = require("./base.js");
const target = new URL(BASE);
let rule = () => null; // (req) => null | { delay } | { status } | { cut } | { cutAfter }
const seen = [];
let failed = 0;
const check = (name, ok, extra = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra !== "" ? ` — ${extra}` : ""}`); };
const isRefresh = (req) => req.url === "/api/v1/auth/refresh";

const proxy = http.createServer((req, res) => {
  const action = rule(req) || {};
  if (action.cut) return void req.socket.destroy();
  if (action.status) { res.writeHead(action.status, { "Content-Type": "application/json" }); return void res.end("{}"); }
  const upstream = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers: { ...req.headers, host: target.host } }, (r) => {
    if (isRefresh(req)) seen.push(r.statusCode);
    setTimeout(() => {
      if (action.cutAfter || res.destroyed) return void req.socket.destroy();
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    }, action.delay || 0);
  });
  upstream.on("error", () => { res.writeHead(502); res.end(); });
  req.pipe(upstream);
});

(async () => {
  await new Promise((ok) => proxy.listen(0, ok));
  const url = `http://localhost:${proxy.address().port}/`;
  const browser = await chromium.launch();
  const dashboard = (page) => page.locator("#dashboard-view");
  const auth = (page) => page.locator("#auth-view");
  const settle = (page) => page.waitForFunction(() => !document.querySelector("#dashboard-view").hidden || !document.querySelector("#auth-view").hidden);
  const snapshot = (page) => page.evaluate(() => Boolean(localStorage.getItem("deeplog.offline.v1")));
  const hasSession = async (context) => (await context.cookies(`${url}api/v1/auth`)).some((c) => c.name === "deeplog_refresh" && c.value);

  async function session(name, run) {
    rule = () => null;
    seen.length = 0;
    const context = await browser.newContext({ locale: "es-ES", serviceWorkers: "block" });
    const page = await context.newPage();
    try {
      await page.goto(url);
      await page.fill("#login-form [name=email]", "carlos.prueba@example.com");
      await page.fill("#login-form [name=password]", "DeepLog2026!");
      await page.press("#login-form [name=password]", "Enter");
      await dashboard(page).waitFor({ state: "visible" });
      await page.waitForTimeout(1200);
      await run({ context, page });
    } catch (error) {
      check(name, false, error.message.split("\n")[0]);
    } finally {
      rule = () => null;
      await context.close();
    }
  }

  await session("recarga", async ({ context, page }) => {
    let first = true;
    rule = (req) => isRefresh(req) && first ? (first = false, { delay: 2500 }) : null;
    await page.reload({ waitUntil: "commit" });
    await page.waitForTimeout(700);
    await page.reload();
    await settle(page);
    check("E1 recargar con la renovación en curso conserva la sesión", await dashboard(page).isVisible(), `refresh: ${seen}`);
    rule = () => null;
    await page.waitForTimeout(2500);
    await page.reload();
    await settle(page);
    check("E1 y la siguiente recarga también", await dashboard(page).isVisible() && await hasSession(context), `refresh: ${seen}`);
  });

  await session("pérdida", async ({ page }) => {
    rule = (req) => isRefresh(req) ? { cutAfter: true } : null;
    await page.reload();
    await settle(page);
    rule = () => null;
    await page.reload();
    await settle(page);
    check("E1 perder la respuesta de una renovación conserva la sesión", await dashboard(page).isVisible(), `refresh: ${seen}`);
  });

  await session("vuelta de la conexión", async ({ context, page }) => {
    await context.setOffline(true);
    await page.waitForTimeout(400);
    let first = true;
    rule = (req) => isRefresh(req) && first ? (first = false, { delay: 2000 }) : null;
    await context.setOffline(false);
    await page.waitForTimeout(300);
    await page.reload();
    await settle(page);
    check("E1 recargar al volver la conexión conserva la sesión", await dashboard(page).isVisible(), `refresh: ${seen}`);
  });

  await session("pestañas", async ({ context, page }) => {
    const second = await context.newPage();
    rule = (req) => isRefresh(req) ? { delay: 400 } : null;
    await Promise.all([page.reload(), second.goto(url)]);
    await Promise.all([settle(page), settle(second)]);
    check("E1 dos pestañas a la vez conservan la sesión", await dashboard(page).isVisible() && await dashboard(second).isVisible(), `refresh: ${seen}`);
    rule = () => null;
    await second.reload();
    await settle(second);
    check("E1 y una recarga posterior también", await dashboard(second).isVisible());
  });

  for (const [name, action] of [["502", { status: 502 }], ["429", { status: 429 }], ["corte de red", { cut: true }]]) {
    await session(name, async ({ context, page }) => {
      rule = (req) => isRefresh(req) ? action : null;
      await page.reload();
      await settle(page);
      check(`E19 ${name} al arrancar: sigue la copia de solo lectura`, await dashboard(page).isVisible() && await snapshot(page));
      rule = () => null;
      await page.reload();
      await settle(page);
      check(`E19 ${name} al arrancar: al recuperarse, sesión activa`, await dashboard(page).isVisible() && !(await page.evaluate(() => document.body.classList.contains("is-offline"))));
      check(`E19 ${name} al arrancar: conserva la cookie`, await hasSession(context));
    });
    await session(`${name} en uso`, async ({ page }) => {
      rule = (req) => isRefresh(req) ? action : req.url.startsWith("/api/v1/dives?") ? { status: 401 } : null;
      await page.evaluate(() => { location.hash = "#/inmersiones"; });
      await page.fill("#logbook-search-input", "cova");
      await page.press("#logbook-search-input", "Enter");
      await page.waitForTimeout(1200);
      check(`E19 ${name} con la app en uso: no expulsa ni borra la copia`, await dashboard(page).isVisible() && await snapshot(page));
      rule = () => null;
      await page.reload();
      await settle(page);
      check(`E19 ${name} con la app en uso: al recuperarse, sesión activa`, await dashboard(page).isVisible());
    });
  }

  await session("sin copia", async ({ context, page }) => {
    await page.evaluate(() => localStorage.removeItem("deeplog.offline.v1"));
    rule = (req) => isRefresh(req) ? { status: 502 } : null;
    await page.reload();
    await settle(page);
    const text = await page.locator("#auth-message").innerText();
    check("E19 sin copia local explica el fallo en el acceso", await auth(page).isVisible() && /servidor/i.test(text), text);
    rule = () => null;
    await page.reload();
    await settle(page);
    check("E19 sin copia local, al recuperarse entra solo", await dashboard(page).isVisible() && await hasSession(context));
  });

  await session("rechazo", async ({ context, page }) => {
    await context.clearCookies({ name: "deeplog_refresh" });
    await page.reload();
    await settle(page);
    check("una sesión rechazada sí vuelve al acceso y borra la copia", await auth(page).isVisible() && !(await snapshot(page)));
  });

  await browser.close();
  proxy.close();
  process.exit(failed ? 1 : 0);
})();
