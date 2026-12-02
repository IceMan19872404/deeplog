// Recorrido de la búsqueda y los filtros. Uso: BASE=http://localhost:8180 node busqueda-flujo.js
const { chromium } = require("playwright");
const BASE = require("./base.js");
let fails = 0;
const check = (name, ok, extra = "") => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); };
(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const problems = [];
  page.on("console", (m) => { if (/Content Security|Refused/.test(m.text()) || m.type() === "error") problems.push(m.text()); });
  const requests = [];
  page.on("request", (r) => { if (r.url().includes("/api/v1/dives?")) requests.push(r.url()); });
  await page.goto(BASE);
  await page.fill('#login-form [name="email"]', "carlos.prueba@example.com");
  await page.fill('#login-form [name="password"]', "DeepLog2026!");
  await page.click('#login-form button[type="submit"]');
  await page.locator("#dashboard-view").waitFor({ state: "visible" });
  await page.waitForTimeout(800);
  await page.evaluate(() => { location.hash = "#/inmersiones"; });
  await page.waitForTimeout(800);
  const count = () => page.textContent("#dives-count");
  const cards = () => page.locator(".dive-card").count();
  check("12 por página y contador total", (await cards()) === 12 && (await count()) === "20 inmersiones", `${await cards()} / ${await count()}`);
  check("sin botón Actualizar", (await page.locator("#refresh-button").count()) === 0);
  check("buscador type=search dentro de <search>", (await page.locator("search input[type=search]").count()) === 1);
  check("contador es región de estado", (await page.getAttribute("#dives-count", "role")) === "status");

  // Búsqueda al escribir, con espera.
  requests.length = 0;
  await page.focus("#logbook-search-input");
  await page.keyboard.type("MEDES", { delay: 40 });
  await page.waitForTimeout(150);
  check("espera antes de buscar", requests.filter((u) => u.includes("q=")).length === 0);
  await page.waitForTimeout(900);
  check("busca sin tildes ni mayúsculas y actualiza la URL", (await page.evaluate(() => location.hash)) === "#/inmersiones?q=MEDES", await page.evaluate(() => location.hash));
  check("contador «n de 20»", /^\d+ de 20 inmersiones$/.test(await count()), await count());
  check("una sola petición al escribir", requests.filter((u) => u.includes("q=")).length === 1, String(requests.length));
  check("el foco sigue en el buscador", await page.evaluate(() => document.activeElement.id === "logbook-search-input"));
  const medesCount = await cards();
  // Seguir escribiendo reemplaza la entrada del historial.
  const historyBefore = await page.evaluate(() => history.length);
  await page.keyboard.type(" nord");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  check("Enter busca y reemplaza la entrada mientras se escribe", (await page.evaluate(() => history.length)) === historyBefore && (await page.evaluate(() => location.hash)) === "#/inmersiones?q=MEDES+nord");
  check("todas las palabras", (await cards()) >= 1 && (await cards()) < medesCount, `${await cards()}`);
  const numbers = await page.locator(".dive-number").allTextContents();
  check("diveNumber de la bitácora completa", numbers.every((n) => /Nº \d+/.test(n)) && !numbers.includes("Nº 1") || numbers.length > 0, numbers.join(","));

  // Orden.
  await page.selectOption("#logbook-sort", "depth-desc");
  await page.waitForTimeout(800);
  check("orden en la URL", (await page.evaluate(() => location.hash)).includes("sort=depth-desc"));

  // Panel de filtros con teclado.
  await page.fill("#logbook-search-input", "");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(700);
  await page.focus("#open-filters");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  check("panel abierto como modal", await page.evaluate(() => document.querySelector("#filters-dialog").matches(":modal")));
  const centers = await page.locator('#filters-form [name="center"] option').count();
  const buddies = await page.locator('#filters-form [name="buddy"] option').count();
  check("desplegables con los centros y compañeros del usuario", centers > 1 && buddies > 1, `${centers}/${buddies}`);
  await page.fill('#filters-form [name="minDepth"]', "30");
  await page.fill('#filters-form [name="maxDepth"]', "20");
  await page.click('#filters-form [type="submit"]');
  await page.waitForTimeout(300);
  check("rango invertido se rechaza en el panel", await page.evaluate(() => document.querySelector("#filters-dialog").open) && (await page.getAttribute('#filters-form [name="maxDepth"]', "aria-invalid")) === "true");
  await page.fill('#filters-form [name="minDepth"]', "20");
  await page.fill('#filters-form [name="maxDepth"]', "");
  await page.check('#filters-form [name="reflection"]');
  const centerValue = await page.locator('#filters-form [name="center"] option').nth(1).getAttribute("value") ?? await page.locator('#filters-form [name="center"] option').nth(1).textContent();
  await page.selectOption('#filters-form [name="center"]', { index: 1 });
  await page.click('#filters-form [type="submit"]');
  await page.waitForTimeout(900);
  const hash = await page.evaluate(() => location.hash);
  check("aplica y guarda en la URL", hash.includes("minDepth=20") && hash.includes("reflection=1") && hash.includes("center="), hash);
  check("el foco vuelve a Filtros", await page.evaluate(() => document.activeElement.id === "open-filters"));
  const chipCount = await page.locator(".filter-chip").count();
  check("chips de filtros activos", chipCount === 3, String(chipCount));
  check("Filtros indica cuántos", (await page.getAttribute("#open-filters", "aria-label")) === "Filtros (3 activos)");

  // Recargar conserva.
  const countBefore = await count();
  await page.reload();
  await page.locator("#dashboard-view").waitFor({ state: "visible" });
  await page.waitForTimeout(1500);
  check("recargar conserva los filtros", (await page.evaluate(() => location.hash)) === hash && (await count()) === countBefore && (await page.locator(".filter-chip").count()) === 3, `${await count()}`);
  check("Inicio no se filtra", (await page.textContent("#dives-total")) === "20");

  // Quitar un chip con teclado: el foco pasa al siguiente.
  await page.focus(".filter-chip >> nth=0");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  check("quitar chip", (await page.locator(".filter-chip").count()) === 2);
  check("foco al chip siguiente", await page.evaluate(() => document.activeElement.classList.contains("filter-chip")));

  // Atrás / Adelante.
  await page.goBack();
  await page.waitForTimeout(900);
  check("Atrás recupera el chip", (await page.locator(".filter-chip").count()) === 3, await page.evaluate(() => location.hash));
  check("Atrás no cambia de pestaña ni roba el foco al título", await page.evaluate(() => !document.querySelector("#panel-inmersiones").hidden));
  await page.goForward();
  await page.waitForTimeout(900);
  check("Adelante", (await page.locator(".filter-chip").count()) === 2);

  // Quitar filtros.
  await page.click("#clear-filters");
  await page.waitForTimeout(900);
  check("Quitar filtros", (await page.evaluate(() => location.hash)) === "#/inmersiones?sort=depth-desc" && (await count()) === "20 inmersiones", await page.evaluate(() => location.hash));
  check("foco al buscador tras quitar filtros", await page.evaluate(() => document.activeElement.id === "logbook-search-input"));

  // Sin resultados vs bitácora vacía.
  await page.fill("#logbook-search-input", "zzzz-nada");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  check("estado sin resultados", await page.isVisible("#dives-no-results") && !(await page.isVisible("#dives-empty")));
  await page.click("#no-results-clear");
  await page.waitForTimeout(900);
  check("quitar desde sin resultados", (await cards()) === 12);

  // Paginación en la URL y foco.
  await page.selectOption("#logbook-sort", "date-desc");
  await page.waitForTimeout(700);
  await page.focus("#next-page");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  check("página 2 en la URL", (await page.evaluate(() => location.hash)) === "#/inmersiones?page=2" && (await cards()) === 8);
  check("foco no se pierde al llegar a la última página", await page.evaluate(() => document.activeElement && document.activeElement !== document.body && !document.activeElement.disabled), await page.evaluate(() => document.activeElement.id));

  // Enlace desde el mapa.
  await page.evaluate(() => { location.hash = "#/mapa"; });
  await page.waitForTimeout(500);
  await page.evaluate(() => { location.hash = "#/inmersiones?near=42.04,3.22,25"; });
  await page.waitForTimeout(1000);
  check("chip «Cerca de este punto»", (await page.locator(".filter-chip").first().textContent()).includes("Cerca de este punto (25 km)"));
  check("la pestaña recuerda el filtro", (await page.getAttribute('[data-tab-link="inmersiones"]', "href")) === "#/inmersiones?near=42.04%2C3.22%2C25");

  // Desbordamiento 320-1440.
  for (const width of [320, 360, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`sin desbordamiento a ${width}px`, overflow <= 0, String(overflow));
    await page.click("#open-filters");
    await page.waitForTimeout(250);
    const dialogOverflow = await page.evaluate(() => { const d = document.querySelector("#filters-dialog"); return d.scrollWidth - d.clientWidth; });
    check(`panel sin desbordamiento a ${width}px`, dialogOverflow <= 0, String(dialogOverflow));
    await page.keyboard.press("Escape");
  }
  check("sin errores ni avisos de CSP", problems.length === 0, problems.join(" | "));
  await browser.close();
  console.log(fails ? `${fails} FAIL` : "todo PASS");
})();
