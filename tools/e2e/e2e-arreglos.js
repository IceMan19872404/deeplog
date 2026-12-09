// Recorrido e2e de los arreglos rápidos (U1, U5, U10, U12, U18b, E15).
// Uso: BASE=http://localhost:8180 node e2e-arreglos.js [light|dark] [escritorio|movil]
// Crea una inmersión de prueba y la borra al final.
const { chromium } = require("playwright");
const BASE = require("./base.js");
const theme = process.argv[2] || "light";
const vp = process.argv[3] || "escritorio";
const OUT = process.env.OUT || require("path").join(__dirname, "salida", "arreglos");
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`); };

(async () => {
  require("fs").mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ["--lang=es-ES"] });
  const mobile = vp === "movil";
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    isMobile: mobile, hasTouch: mobile, locale: "es-ES", timezoneId: "Europe/Madrid",
    colorScheme: theme, reducedMotion: "reduce"
  });
  const page = await context.newPage();
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error" || /Content Security|Refused/.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(`pageerror ${e.message}`));
  const tag = `${theme === "dark" ? "abismo" : "superficie"}-${vp}`;

  await page.goto(BASE + "/");
  await page.fill("#login-form input[name=email]", "carlos.prueba@example.com");
  await page.fill("#login-form input[name=password]", "DeepLog2026!");
  await page.press("#login-form input[name=password]", "Enter");
  await page.waitForSelector("#dashboard-view:not([hidden])");
  await page.waitForSelector("#dives-list .dive-card", { state: "attached" });

  // --- U1: decimal comma in the dive form, opened from Inicio (U5).
  await page.evaluate(() => { location.hash = "#/inicio"; });
  await page.waitForSelector("#panel-inicio:not([hidden])");
  await page.click("#panel-inicio [data-open-dive-form]");
  const form = page.locator("#dive-form");
  const name = `Prueba coma ${Date.now()}`;
  await form.locator("[name=name]").fill(name);
  await form.locator("[name=date]").fill("2026-11-20");
  await form.locator("[name=durationMinutes]").fill("45");
  await form.locator("[name=maxDepthMeters]").click();
  await page.keyboard.type("9,5");
  // Equipo and Ubicación are folded sections of the form (U4, TD-049).
  await form.locator("#equipment-details > summary").click();
  await form.locator("#location-details > summary").click();
  await form.locator("[name=ballastKg]").click();
  await page.keyboard.type("22,4");
  check("U1 el campo conserva «9,5» tal cual", (await form.locator("[name=maxDepthMeters]").inputValue()) === "9,5");
  await form.locator("[name=suitThicknessMm]").fill("6,5");
  await form.locator("[name=latitude]").fill("−3,70210");
  await form.locator("[name=longitude]").fill("-38,5");
  await page.click("#save-dive-button");
  const ballastError = await page.locator("#dive-form-ballastKg-error").textContent().catch(() => "");
  check("U1 22,4 kg da error de rango", ballastError === "El lastre utilizado no puede superar 20 kg.", ballastError);
  check("U1 el foco va al lastre", await page.evaluate(() => document.activeElement?.name === "ballastKg"));
  await page.screenshot({ path: `${OUT}/u1-error-rango-${tag}.png` });

  await form.locator("[name=ballastKg]").fill("texto");
  await form.locator("[name=suitThicknessMm]").focus();
  const textError = await page.locator("#dive-form-ballastKg-error").textContent().catch(() => "");
  check("U1 texto da error al salir del campo", /solo con números/.test(textError), textError);
  await form.locator("[name=ballastKg]").fill("1.234,5");
  await page.click("#save-dive-button");
  const ambiguous = await page.locator("#dive-form-ballastKg-error").textContent().catch(() => "");
  check("U1 «1.234,5» es ambiguo", /más de un separador/.test(ambiguous), ambiguous);
  await page.screenshot({ path: `${OUT}/u1-error-ambiguo-${tag}.png` });

  await form.locator("[name=ballastKg]").fill("1,5");
  const created = page.waitForResponse((r) => r.url().endsWith("/api/v1/dives") && r.request().method() === "POST");
  await page.click("#save-dive-button");
  const response = await created;
  const dive = (await response.json()).data.dive;
  check("U1 se guarda 9.5 m (no 95)", Number(dive.maxDepthMeters) === 9.5, String(dive.maxDepthMeters));
  check("U1 se guarda 1.5 kg", Number(dive.ballastKg) === 1.5, String(dive.ballastKg));
  check("U1 grosor 6.5 mm", Number(dive.suitThicknessMm) === 6.5, String(dive.suitThicknessMm));
  const sentBody = JSON.parse(response.request().postData());
  check("U1 coordenadas con signo menos (U+2212 y -)", sentBody.latitude === -3.7021 && sentBody.longitude === -38.5, `${sentBody.latitude}, ${sentBody.longitude}`);

  // --- U5: the notice is visible on Inicio and is a status region outside the panels.
  await page.waitForSelector("#app-notice[data-open]");
  await page.waitForFunction(() => document.querySelector("#app-notice-text").textContent !== "");
  const notice = await page.evaluate(() => {
    const el = document.querySelector("#app-notice-text");
    const r = el.getBoundingClientRect();
    return { text: el.textContent, role: el.getAttribute("role"), inPanel: Boolean(el.closest(".tab-panel")), visible: r.width > 0 && r.bottom <= innerHeight && r.top >= 0, tab: location.hash };
  });
  check("U5 aviso visible en Inicio", notice.visible && notice.tab === "#/inicio" && notice.text === "Inmersión añadida a tu bitácora.", JSON.stringify(notice));
  check("U5 aviso role=status fuera de los paneles", notice.role === "status" && !notice.inPanel);
  await page.screenshot({ path: `${OUT}/u5-aviso-inicio-${tag}.png` });
  if (mobile) {
    const overlap = await page.evaluate(() => {
      const a = document.querySelector("#app-notice").getBoundingClientRect();
      const b = document.querySelector(".tab-nav").getBoundingClientRect();
      return a.bottom > b.top;
    });
    check("U5 el aviso no tapa la barra inferior", !overlap);
  }
  await page.click("#app-notice-close");
  check("U5 «Cerrar aviso» lo oculta", !(await page.locator("#app-notice[data-open]").count()));

  // Edit shows the values with a comma (approximate locations are rounded by the API).
  await page.evaluate(() => { location.hash = "#/inmersiones"; });
  await page.waitForSelector("#panel-inmersiones:not([hidden])");
  const editButton = page.locator(`[data-action="edit"][data-dive-id="${dive.id}"]`);
  check("U18b «Editar» lleva el nombre", (await editButton.getAttribute("aria-label")) === `Editar ${name}`);
  check("U6 las tarjetas ya no tienen «Eliminar»", !(await page.locator('.dive-card [data-action="delete"]').count()));
  await editButton.click();
  await page.waitForFunction(() => document.querySelector("#dive-form [name=maxDepthMeters]").value !== "");
  const shown = await page.evaluate(() => ["maxDepthMeters", "ballastKg", "suitThicknessMm", "latitude", "longitude"].map((n) => document.querySelector(`#dive-form [name=${n}]`).value));
  check("U1 al editar se ve con coma", JSON.stringify(shown) === JSON.stringify(["9,5", "1,5", "6,5", "-3,7", "-38,5"]), shown.join(" | "));
  await page.screenshot({ path: `${OUT}/u1-editar-coma-${tag}.png` });
  // E15: the loading button hides its label and shows the spinner.
  await page.evaluate(() => document.querySelector("#save-dive-button").classList.add("is-loading"));
  await page.waitForTimeout(400);
  const loading = await page.evaluate(() => {
    const b = document.querySelector("#save-dive-button");
    const after = getComputedStyle(b, "::after");
    return { color: getComputedStyle(b).color, head: after.borderTopColor, track: after.borderLeftColor };
  });
  check("E15 texto oculto mientras carga", loading.color === "rgba(0, 0, 0, 0)", JSON.stringify(loading));
  await page.locator("#save-dive-button").screenshot({ path: `${OUT}/e15-cargando-${tag}.png` });
  await page.evaluate(() => document.querySelector("#save-dive-button").classList.remove("is-loading"));
  const saved = page.waitForResponse((r) => r.url().includes(`/api/v1/dives/${dive.id}`) && r.request().method() === "PUT");
  await page.click("#save-dive-button");
  const put = JSON.parse((await saved).request().postData());
  check("U1 guardar sin tocar conserva los valores", put.maxDepthMeters === 9.5 && put.ballastKg === 1.5 && put.latitude === -3.7);
  await page.waitForFunction(() => document.querySelector("#app-notice-text").textContent === "Inmersión actualizada correctamente.");
  check("U5 aviso al editar", true);
  await page.click("#app-notice-close");

  // --- U12: share link input has an accessible name.
  check("U12 #share-link con nombre", (await page.locator("#share-link").getAttribute("aria-label")) === "Enlace privado");

  // --- U10: pagination keeps focus.
  if (await page.locator("#pagination:not([hidden])").count()) {
    let guard = 0;
    while (!(await page.locator("#next-page").isDisabled()) && guard++ < 10) {
      await page.focus("#next-page");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.querySelector("#dives-list").hasAttribute("aria-busy"));
      await page.waitForTimeout(150);
    }
    const focus = await page.evaluate(() => ({ tag: document.activeElement.tagName, cls: document.activeElement.className, label: document.querySelector("#page-label").textContent }));
    check("U10 en la última página el foco va a la primera tarjeta", focus.cls.includes("dive-open"), JSON.stringify(focus));
    await page.focus("#previous-page");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("#dives-list").hasAttribute("aria-busy"));
    await page.waitForTimeout(150);
    check("U10 «Anterior» también", await page.evaluate(() => document.activeElement.classList.contains("dive-open")));
    while (!(await page.locator("#previous-page").isDisabled())) {
      await page.click("#previous-page");
      await page.waitForTimeout(250);
    }
  }

  // Delete, from the dive sheet (U6): the notice confirms it.
  await page.locator(`.dive-card[data-dive-id="${dive.id}"] .dive-open`).click();
  await page.locator("#detail-content").waitFor({ state: "visible" });
  await page.click("#detail-delete");
  await page.click("#confirm-delete-button");
  await page.waitForFunction(() => document.querySelector("#app-notice-text").textContent === "Inmersión eliminada de tu bitácora.");
  check("U5 aviso al borrar", true);
  await page.screenshot({ path: `${OUT}/u5-aviso-borrado-${tag}.png` });
  await page.waitForTimeout(300);
  check("limpieza: la inmersión de prueba ya no está en la lista", !(await page.locator(`.dive-card[data-dive-id="${dive.id}"]`).count()));

  // Profile: «Buceando desde» also uses the parser.
  await page.evaluate(() => { location.hash = "#/perfil"; });
  await page.click("#open-profile");
  await page.fill("#profile-form [name=divingSince]", "2.019");
  await page.click("#profile-form button[type=submit]");
  const since = await page.locator("#profile-form-divingSince-error").textContent().catch(() => "");
  check("perfil: «2.019» no se acepta como año", /número entero/.test(since), since);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  if (await page.locator("#discard-dialog[open]").count()) await page.click("#discard-dialog [value=confirm]");

  check("sin errores de consola ni CSP", problems.length === 0, problems.join(" | "));
  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} PASS`);
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
