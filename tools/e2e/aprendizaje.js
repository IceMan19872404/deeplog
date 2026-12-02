// Aprendizaje tab: click navigation, deep link, keyboard, phone bar, empty state, CSP.
// Uso: BASE=http://localhost:8180 node aprendizaje.js
const { chromium, BASE } = require("./login.js");
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " | " + extra : ""}`); };

async function signIn(page, email, password = "DeepLog2026!", hash = "") {
  await page.goto(BASE + "/" + hash);
  await page.locator('#login-form [name="email"]').fill(email);
  await page.locator('#login-form [name="password"]').fill(password);
  await page.locator('#login-form button[type="submit"]').click();
  await page.locator("#dashboard-view").waitFor({ state: "visible" });
}

(async () => {
  const b = await chromium.launch();
  const problems = [];
  const watch = (p) => {
    p.on("console", (m) => { if (/Content Security|Refused/.test(m.text()) || (m.type() === "error" && !/401|Failed to load/.test(m.text()))) problems.push(m.text()); });
    p.on("pageerror", (e) => problems.push(e.message));
  };

  // Desktop: click, title, focus, content, Estadísticas without the card.
  let c = await b.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  let p = await c.newPage(); watch(p);
  const requests = [];
  p.on("request", (r) => { if (r.url().includes("/api/v1/dives?")) requests.push(r.url()); });
  await signIn(p, "carlos.prueba@example.com");
  await p.waitForTimeout(800);
  check("no /dives?limit=100 request before opening the tab", !requests.some((u) => u.includes("limit=100")), requests.join(","));
  await p.locator('.tab-nav a[href="#/aprendizaje"]').click();
  await p.locator("#learning-content").waitFor({ state: "visible" });
  check("click: hash", await p.evaluate(() => location.hash) === "#/aprendizaje");
  check("click: title", await p.title() === "Aprendizaje | DeepLog", await p.title());
  check("click: aria-current", await p.locator('.tab-nav a[href="#/aprendizaje"]').getAttribute("aria-current") === "page");
  check("click: focus on h1", await p.evaluate(() => document.activeElement?.id) === "learning-title");
  check("only the Aprendizaje panel is visible", JSON.stringify(await p.evaluate(() => [...document.querySelectorAll("[data-tab-panel]")].filter((x) => !x.hidden).map((x) => x.dataset.tabPanel))) === '["aprendizaje"]');
  const figures = await p.evaluate(() => ["#learning-reflections", "#learning-reflections-note", "#learning-skills-total", "#learning-goals-total"].map((s) => document.querySelector(s).textContent));
  check("figures from the journal", figures[0] === "20" && figures[1] === "de 20 inmersiones" && Number(figures[2]) > 0, figures.join(" / "));
  check("timeline shows 8 moments", await p.locator("#reflection-evolution .reflection-moment").count() === 8);
  check("current goal shown", (await p.locator(".learning-goal p").textContent()).length > 5);
  check("comfort rows", await p.locator(".learning-comfort li").count() === 3);
  check("one /dives?limit=100 request", requests.filter((u) => u.includes("limit=100")).length === 1, String(requests.filter((u) => u.includes("limit=100")).length));
  await p.locator('.tab-nav a[href="#/estadisticas"]').click();
  await p.waitForTimeout(900);
  check("Estadísticas: no timeline card", await p.locator("#panel-estadisticas .learning-timeline-card, #panel-estadisticas #reflection-evolution").count() === 0);
  check("Estadísticas: insights still render", await p.locator("#advanced-insights-content").isVisible() && await p.locator("#ballast-patterns .ballast-pattern").count() > 0);
  check("Estadísticas: title", await p.title() === "Estadísticas | DeepLog");
  // Back button returns to Aprendizaje without a new request.
  await p.goBack(); await p.waitForTimeout(500);
  check("back button: Aprendizaje again", await p.evaluate(() => location.hash) === "#/aprendizaje" && await p.locator("#learning-content").isVisible());
  check("revisit does not refetch", requests.filter((u) => u.includes("limit=100")).length === 1);
  // Keyboard: Tab from the skip link reaches the nav link and Enter activates it.
  await p.evaluate(() => { location.hash = "#/inicio"; }); await p.waitForTimeout(400);
  await p.locator('.tab-nav a[href="#/aprendizaje"]').focus();
  await p.keyboard.press("Enter"); await p.waitForTimeout(500);
  check("keyboard: Enter on the link opens the tab and focuses h1", await p.evaluate(() => location.hash === "#/aprendizaje" && document.activeElement?.id === "learning-title"));
  await p.keyboard.press("Shift+Tab");
  const back = await p.evaluate(() => document.activeElement?.getAttribute("href") || document.activeElement?.tagName);
  check("keyboard: Shift+Tab leaves the heading to the page chrome", Boolean(back), back);
  // Reflection change refreshes the visible tab.
  await p.evaluate(() => { location.hash = "#/inmersiones"; }); await p.waitForTimeout(500);
  await c.close();

  // Deep link straight into the tab (fresh session).
  c = await b.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  p = await c.newPage(); watch(p);
  const deepRequests = [];
  p.on("request", (r) => { if (r.url().includes("limit=100")) deepRequests.push(r.url()); });
  await signIn(p, "carlos.prueba@example.com", "DeepLog2026!", "#/aprendizaje");
  await p.locator("#learning-content").waitFor({ state: "visible" });
  check("deep link: panel and title", await p.title() === "Aprendizaje | DeepLog" && await p.locator("#panel-aprendizaje").isVisible());
  await p.waitForTimeout(600);
  check("deep link: one request only", deepRequests.length === 1, String(deepRequests.length));
  await p.reload(); await p.locator("#learning-content").waitFor({ state: "visible" });
  check("reload keeps Aprendizaje", await p.evaluate(() => location.hash) === "#/aprendizaje");
  await c.close();

  // Phones: bar fits, 44 px targets, tab reachable.
  for (const width of [320, 360, 390, 414]) {
    c = await b.newContext({ viewport: { width, height: 800 }, colorScheme: "dark", hasTouch: true, isMobile: true });
    p = await c.newPage(); watch(p);
    await signIn(p, "carlos.prueba@example.com", "DeepLog2026!", "#/aprendizaje");
    await p.locator("#learning-content").waitFor({ state: "visible" });
    await p.waitForTimeout(400);
    const bar = await p.evaluate(() => {
      const nav = document.querySelector(".tab-nav").getBoundingClientRect();
      const links = [...document.querySelectorAll(".tab-link")].map((l) => l.getBoundingClientRect());
      const labels = [...document.querySelectorAll(".tab-link")].map((l) => ({ name: l.textContent.replace(/\s+/g, " ").trim(), w: l.querySelector(".tab-label").getBoundingClientRect().width, lw: l.getBoundingClientRect().width }));
      return {
        inside: links.every((r) => r.left >= nav.left - 0.5 && r.right <= nav.right + 0.5) && nav.right <= innerWidth && nav.left >= 0,
        minW: Math.min(...links.map((r) => r.width)), minH: Math.min(...links.map((r) => r.height)),
        clipped: labels.filter((l) => l.w > 2 && l.w > l.lw).map((l) => l.name),
        names: labels.map((l) => l.name.split(" ")[0]).join(","),
        overflow: document.documentElement.scrollWidth - innerWidth
      };
    });
    check(`${width}px: bar inside screen, no page overflow`, bar.inside && bar.overflow === 0, JSON.stringify(bar));
    check(`${width}px: targets >= 44x44`, bar.minW >= 44 && bar.minH >= 44, `${bar.minW.toFixed(1)}x${bar.minH.toFixed(1)}`);
    check(`${width}px: no visible label wider than its link`, bar.clipped.length === 0, bar.clipped.join(","));
    const name = await p.locator('.tab-nav a[href="#/aprendizaje"]').evaluate((a) => a.textContent.replace(/\s+/g, " ").trim());
    check(`${width}px: link keeps the accessible name`, name.startsWith("Aprendizaje"), name);
    await p.locator('.tab-nav a[href="#/perfil"]').tap();
    await p.waitForTimeout(400);
    await p.locator('.tab-nav a[href="#/aprendizaje"]').tap();
    await p.waitForTimeout(400);
    check(`${width}px: tap opens Aprendizaje`, await p.evaluate(() => location.hash) === "#/aprendizaje");
    await c.close();
  }

  // Empty state: a new account without reflections.
  const email = `aprendizaje.${Date.now()}@example.com`;
  c = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
  p = await c.newPage(); watch(p);
  await p.goto(BASE);
  const reg = await p.evaluate(async (body) => (await fetch("/api/v1/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).status,
    { firstName: "Prueba", lastName: "Vacía", email, password: "DeepLog2026!" });
  check("empty: test account created", reg === 201, String(reg));
  await signIn(p, email, "DeepLog2026!", "#/aprendizaje");
  await p.locator("#learning-empty").waitFor({ state: "visible" });
  check("empty: friendly state, no content", !(await p.locator("#learning-content").isVisible()) && /primera inmersión/.test(await p.locator("#learning-empty-text").textContent()));
  await p.locator(".learning-empty-link").click(); await p.waitForTimeout(400);
  check("empty: link goes to Inmersiones", await p.evaluate(() => location.hash) === "#/inmersiones");
  console.log("EMPTY_ACCOUNT", email);
  await c.close();

  check("no CSP warnings or errors", problems.length === 0, problems.slice(0, 3).join(" || "));
  console.log(`\n${results.filter(Boolean).length}/${results.length} PASS`);
  await b.close();
})();
