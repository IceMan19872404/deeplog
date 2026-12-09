// Recorrido e2e de «Condiciones y gas» (TD-046): crear con coma decimal, ficha,
// consumo en Estadísticas, validaciones, rellenar desde las notas, PDF y compartir.
// Uso: BASE=http://localhost:8180 node condiciones-flujo.js [light|dark] [escritorio|movil]
// Crea dos inmersiones de prueba y las borra al final.
const { chromium, BASE, login } = require("./login.js");
const path = require("path");
const theme = process.argv[2] || "light";
const mobile = process.argv[3] === "movil";
const OUT = path.join(__dirname, "salida", "condiciones");
require("fs").mkdirSync(OUT, { recursive: true });
const tag = `${theme === "dark" ? "abismo" : "superficie"}-${mobile ? "movil" : "escritorio"}`;
let failed = 0;
const check = (name, ok, extra = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra !== "" ? ` — ${extra}` : ""}`); };

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    isMobile: mobile, hasTouch: mobile, locale: "es-ES", timezoneId: "Europe/Madrid",
    colorScheme: theme, reducedMotion: "reduce"
  });
  const page = await context.newPage();
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(`pageerror ${e.message}`));
  await login(page);
  const form = page.locator("#dive-form");
  const field = (name) => form.locator(`[name=${name}]`);
  const detail = page.locator("#dive-detail-dialog");
  const shot = (name, target = page) => target.screenshot({ path: path.join(OUT, `${tag}-${name}.png`) });
  const overflow = (selector) => page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth);
  const tokenOf = async () => page.evaluate(async () => {
    const { getToken } = await import(document.querySelector('script[type=module][src*="app.js"]').src
      .replace(/app\.js.*/, (await (await fetch(document.querySelector('script[src*="app.js"]').src)).text()).match(/api\.js\?v=[\w-]+/)[0]));
    return getToken();
  });
  const stamp = Date.now();
  const first = `Prueba condiciones ${stamp}`;
  const second = `Prueba notas ${stamp}`;
  const api = async (method, url, data) => page.evaluate(async ([m, u, t]) => {
    const r = await fetch(u, { method: m, headers: { Authorization: `Bearer ${t}` } });
    return r.status === 204 ? null : r.json();
  }, [method, url, await tokenOf(), data]);

  async function openForm(name) {
    await page.evaluate(() => { location.hash = "#/inmersiones"; });
    await page.locator("#panel-inmersiones [data-open-dive-form]").first().click();
    await field("name").fill(name);
    await field("date").fill("2026-11-20");
    await field("durationMinutes").fill("45");
    await field("maxDepthMeters").fill("18,5");
  }
  async function save() {
    await page.click("#save-dive-button");
    await page.locator("#dive-dialog").waitFor({ state: "hidden" });
    await page.waitForTimeout(800);
  }
  async function openDetail(name) {
    await page.locator("#dives-list .dive-card", { hasText: name }).locator(".dive-open").click();
    await page.locator("#detail-content").waitFor({ state: "visible" });
  }

  try {
    // --- Crear
    await openForm(first);
    check("la sección nace plegada", !(await page.locator("#conditions-section").evaluate((d) => d.open)));
    await page.locator("#conditions-section > summary").click();
    await field("entryTime").fill("09:30");
    await field("entryType").selectOption("boat");
    await field("waterTemperatureC").fill("18,5");
    await field("airTemperatureC").fill("-2,5");
    await field("visibilityMeters").fill("12,5");
    await field("currentStrength").selectOption("light");
    await field("startPressureBar").fill("60");
    await field("endPressureBar").fill("200");
    await page.locator("#equipment-details > summary").click(); // folded since TD-049
    await field("cylinderVolumeLiters").fill("12");
    await field("averageDepthMeters").fill("30");
    check("el oxígeno está oculto sin nitrox", await page.locator("#oxygen-percent-field").isHidden());
    await field("gasType").selectOption("nitrox");
    check("el oxígeno aparece con nitrox", await page.locator("#oxygen-percent-field").isVisible());
    await page.locator("#conditions-section > summary").click();
    await page.click("#save-dive-button");
    check("un error dentro abre la sección plegada", await page.locator("#conditions-section").evaluate((d) => d.open));
    check("presión final mayor que la inicial: rechazada", (await form.textContent()).includes("La presión final debe ser menor que la inicial."));
    check("profundidad media mayor que la máxima: rechazada", (await form.textContent()).includes("La profundidad media no puede superar la máxima."));
    await field("startPressureBar").fill("200");
    await field("endPressureBar").fill("60");
    await field("averageDepthMeters").fill("");
    await field("oxygenPercent").fill("32");
    await page.locator("#conditions-section").scrollIntoViewIfNeeded();
    check("formulario sin desbordamiento", (await overflow("#dive-dialog")) <= 0, await overflow("#dive-dialog"));
    await shot("formulario");
    await save();

    // --- Ficha
    await openDetail(first);
    const sheet = await detail.innerText();
    for (const text of ["09:30", "Desde barco", "18,5 °C", "12,5 m", "Suave", "Nitrox 32 %", "200 → 60 bar"]) check(`la ficha muestra «${text}»`, sheet.includes(text));
    const airText = sheet.match(/Temperatura del aire\s+(.*)/i)?.[1];
    check("temperatura bajo cero conservada", /^[-−]2,5 °C/.test(airText || ""), airText);
    const value = await page.locator("#detail-consumption-value").innerText();
    check("consumo estimado", /^≈ \d+(,\d)? L\/min, estimado$/.test(value), value);
    check("ficha sin desbordamiento", (await overflow("#dive-detail-dialog")) <= 0);
    await page.locator("#detail-consumption").scrollIntoViewIfNeeded();
    await shot("ficha");

    // --- PDF
    const popupPromise = context.waitForEvent("page", { timeout: 5000 }).catch(() => null);
    await page.click("#export-dive-pdf");
    const popup = await popupPromise;
    const pdf = popup ? await popup.evaluate(() => document.body.innerText) : "";
    check("el PDF lleva condiciones y consumo", /18,5 °C/.test(pdf) && /L\/min/.test(pdf));
    await popup?.close();

    // --- Compartir
    await page.click("#open-share-dialog");
    const share = page.locator("[name=includeConditions]");
    check("compartir condiciones nace desmarcado", !(await share.isChecked()));
    async function shared() {
      await page.locator("#share-form button[type=submit]").click();
      await page.waitForTimeout(1200);
      const link = await page.locator("#share-link").inputValue();
      const guest = await (await browser.newContext()).newPage();
      await guest.goto(`${BASE}/${link.slice(link.indexOf("?"))}`);
      await guest.waitForTimeout(1500);
      const text = await guest.locator("body").innerText();
      await guest.context().close();
      return text;
    }
    const hidden = await shared();
    check("enlace sin condiciones no las muestra", hidden.includes(first) && !hidden.includes("18,5 °C"));
    await share.check();
    const open = await shared();
    check("enlace con condiciones las muestra", open.includes("18,5 °C") && /L\/min/.test(open));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));

    // --- Editar: todo vuelve, y volver a aire quita el oxígeno
    const card = page.locator("#dives-list .dive-card", { hasText: first });
    await card.locator('[data-action="edit"]').click();
    await page.waitForFunction((n) => document.querySelector("#dive-form [name=name]").value === n, first);
    await page.waitForTimeout(400);
    check("al editar la sección está abierta", await page.locator("#conditions-section").evaluate((d) => d.open));
    check("al editar vuelve la coma", (await field("waterTemperatureC").inputValue()) === "18,5");
    check("al editar vuelve el oxígeno", (await field("oxygenPercent").inputValue()) === "32");
    await field("gasType").selectOption("air");
    await field("averageDepthMeters").fill("11,2");
    await save();
    await openDetail(first);
    check("de nitrox a aire", /\bAire\b/.test(await page.locator("#detail-conditions").innerText()));
    const exact = await page.locator("#detail-consumption-value").innerText();
    check("con profundidad media el consumo no es estimado", /^\d+(,\d)? L\/min$/.test(exact), exact);
    await page.click("#close-dive-detail");

    // --- Rellenar desde las notas
    await openForm(second);
    await page.locator("#equipment-details > summary").click();
    await page.locator("#notes-details > summary").click();
    await field("cylinderVolumeLiters").fill("12");
    await field("comments").fill("Temperatura del aire 25 ºC, agua 19 ºC. Visibilidad de 22 m. Inicio con 200 bar y salida con 65 bar.");
    await field("comments").blur();
    const proposal = await page.locator("#notes-suggestion-text").innerText();
    check("propone los datos de las notas", /19 °C/.test(proposal) && /25 °C/.test(proposal) && /200 → 65/.test(proposal), proposal);
    check("todavía no rellena nada", (await field("waterTemperatureC").inputValue()) === "");
    await save();
    await openDetail(second);
    await page.locator("#detail-notes-suggestion").scrollIntoViewIfNeeded();
    await shot("propuesta-notas");
    await page.click("#detail-fill-from-notes");
    await page.waitForFunction(() => document.querySelector("#dive-form [name=waterTemperatureC]").value === "19");
    check("rellena agua y aire por separado", (await field("airTemperatureC").inputValue()) === "25");
    await page.waitForTimeout(500);
    await save();
    await openDetail(second);
    check("una vez guardado deja de proponer", await page.locator("#detail-notes-suggestion").isHidden());
    await page.click("#close-dive-detail");
    await shot("bitacora");

    // --- Estadísticas
    await page.evaluate(() => { location.hash = "#/estadisticas"; });
    await page.waitForTimeout(1500);
    await page.locator("#air-consumption-chart svg").scrollIntoViewIfNeeded();
    check("gráfica con las dos inmersiones", (await page.locator(".consumption-point").count()) === 2);
    check("estadísticas sin desbordamiento", (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
    await shot("consumo", page.locator(".consumption-card"));
  } catch (error) {
    check("recorrido completo", false, error.message);
    await shot("fallo");
  } finally {
    const list = await api("GET", "/api/v1/dives?limit=100");
    for (const dive of list.data.dives.filter((d) => [first, second].includes(d.name))) await api("DELETE", `/api/v1/dives/${dive.id}`);
    check("sin errores de consola ni de la CSP", problems.length === 0, problems.join(" | "));
    await browser.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
