// Recorrido e2e del registro rápido y la ficha (TD-049): formulario en dos
// niveles, «Empezar desde la última», barra de acciones de la ficha, borrado
// desde la ficha, inmersiones previas en el perfil y entrada directa tras
// crear una cuenta.
// Uso: BASE=http://localhost:8180 node registro-rapido.js [light|dark] [escritorio|movil]
// Crea una inmersión y una cuenta de prueba; borra la inmersión y deja el
// perfil como estaba.
const { chromium, BASE, login } = require("./login.js");
const path = require("path");
const theme = process.argv[2] || "light";
const mobile = process.argv[3] === "movil";
const OUT = path.join(__dirname, "salida", "registro-rapido");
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
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${tag}-${name}.png`) });
  const form = page.locator("#dive-form");
  const field = (name) => form.locator(`[name=${name}]`);
  const name = `Prueba registro rápido ${Date.now()}`;

  try {
    await login(page);
    await page.evaluate(() => { location.hash = "#/inmersiones"; });
    await page.locator("#panel-inmersiones [data-open-dive-form]").first().click();
    await page.locator("#dive-dialog").waitFor({ state: "visible" });

    // --- Dos niveles
    const today = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
    check("U4 la fecha empieza en hoy", (await field("date").inputValue()) === today);
    const folded = await form.locator("details.form-section").evaluateAll((all) => all.every((d) => !d.open));
    check("U4 «Más detalles» empieza plegado", folded);
    const bar = await form.locator(".dialog-actions").evaluate((el) => getComputedStyle(el).position);
    check("U4 «Guardar» siempre a la vista", bar === "sticky", bar);
    await shot("formulario");

    // --- Empezar desde la última
    await page.locator("#copy-last-dive:not([hidden])").waitFor();
    await page.click("#copy-last-button");
    check("U4 copia el centro", (await field("diveCenter").inputValue()) !== "");
    check("U4 no copia el nombre", (await field("name").inputValue()) === "");
    check("U4 el resumen de equipo se rellena",
      (await page.locator("#equipment-details [data-section-summary]").innerText()) !== "Sin rellenar");
    await page.click("#undo-copy-last");
    check("U4 «Deshacer» lo vacía", (await field("diveCenter").inputValue()) === "");
    await page.click("#copy-last-button");
    await shot("copiada");

    await field("name").fill(name);
    await field("durationMinutes").fill("40");
    await field("maxDepthMeters").fill("12,5");
    await page.click("#save-dive-button");
    await page.locator("#dive-dialog").waitFor({ state: "hidden" });
    await page.waitForTimeout(800);

    // --- Ficha
    await page.locator("#dives-list .dive-card", { hasText: name }).locator(".dive-open").click();
    await page.locator("#detail-content").waitFor({ state: "visible" });
    const buttons = await page.locator(".detail-action-bar button").allInnerTexts();
    check("U9 barra Editar · PDF · Compartir", buttons.join("|") === "Editar|PDF|Compartir", buttons.join("|"));
    check("U6 sin «Eliminar» en las tarjetas", !(await page.locator('.dive-card [data-action="delete"]').count()));
    await shot("ficha");
    await page.click("#detail-edit");
    await page.locator("#dive-dialog").waitFor({ state: "visible" });
    // The editor loads the dive after opening.
    await page.waitForFunction(() => document.querySelector("#dive-form [name=name]").value !== "", null, { timeout: 5000 }).catch(() => {});
    check("U9 «Editar» abre el formulario de esa inmersión", (await field("name").inputValue()) === name);
    check("U4 al editar se abren las secciones con datos",
      await page.locator("#equipment-details").evaluate((d) => d.open));
    await form.locator("[data-close-dive-form]").last().click();
    await page.locator("#dive-dialog").waitFor({ state: "hidden" });

    // --- Perfil: inmersiones previas
    const before = Number((await page.locator("#dives-list .dive-card", { hasText: name }).locator(".dive-number").innerText()).replace(/\D/g, ""));
    await page.evaluate(() => { location.hash = "#/perfil"; });
    await page.click("#open-profile");
    const previous = await page.locator("#profile-form [name=previousDives]").inputValue();
    await page.fill("#profile-form [name=previousDives]", "100");
    check("U7 la pista calcula la primera", (await page.locator("#previous-dives-hint").innerText()).includes("nº 101"));
    await page.click("#profile-form button[type=submit]");
    await page.waitForTimeout(1500);
    await page.evaluate(() => { location.hash = "#/inmersiones"; });
    await page.waitForTimeout(800);
    const after = Number((await page.locator("#dives-list .dive-card", { hasText: name }).locator(".dive-number").innerText()).replace(/\D/g, ""));
    check("U7 la numeración se desplaza", after === before - (Number(previous) || 0) + 100, `${before} → ${after}`);
    await page.evaluate(() => { location.hash = "#/perfil"; });
    await page.click("#open-profile");
    await page.fill("#profile-form [name=previousDives]", previous);
    await page.click("#profile-form button[type=submit]");
    await page.waitForTimeout(1500);

    // --- Borrar desde la ficha
    await page.evaluate(() => { location.hash = "#/inmersiones"; });
    await page.locator("#dives-list .dive-card", { hasText: name }).locator(".dive-open").click();
    await page.click("#detail-delete");
    await page.click("#confirm-delete-button");
    await page.waitForTimeout(800);
    check("U6 se borra desde la ficha", !(await page.locator("#dives-list .dive-card", { hasText: name }).count()));

    // --- Cuenta nueva: entra directamente (U11)
    await page.evaluate(() => { location.hash = "#/perfil"; });
    await page.click("#logout-button");
    await page.locator("#auth-view").waitFor({ state: "visible" });
    await page.click("#register-tab");
    await page.fill("#register-form [name=firstName]", "Prueba");
    await page.fill("#register-form [name=lastName]", "Registro");
    await page.fill("#register-form [name=email]", `registro.${Date.now()}@example.com`);
    await page.fill("#register-form [name=password]", `Pr-${Date.now()}-Aa1!`);
    await page.click("#register-form button[type=submit]");
    await page.locator("#dashboard-view").waitFor({ state: "visible", timeout: 5000 });
    check("U11 tras registrarse entra sin iniciar sesión", true);
    await page.reload();
    await page.locator("#dashboard-view").waitFor({ state: "visible", timeout: 5000 });
    check("U11 la sesión sigue tras recargar", true);
    await shot("cuenta-nueva");
  } catch (error) {
    check("el recorrido termina", false, error.message);
  }
  check("sin errores en la consola", !problems.length, problems.join(" | "));
  await browser.close();
  console.log(failed ? `${failed} FALLOS` : "TODO OK");
  process.exitCode = failed ? 1 : 0;
})();
