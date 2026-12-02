const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
  p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("console:", m.text()); });
  p.on("pageerror", (e) => console.log("pageerror:", e.stack));
  await p.goto(require("./base.js")); await p.waitForTimeout(3000);
  console.log("login visible:", await p.locator("#login-form").isVisible());
  await b.close();
})();
