const { chromium } = require("playwright");
const BASE = require("./base.js");
async function login(page) {
  await page.goto(BASE);
  await page.locator('#login-form [name="email"]').fill("carlos.prueba@example.com");
  await page.locator('#login-form [name="password"]').fill("DeepLog2026!");
  await page.locator('#login-form button[type="submit"]').click();
  await page.locator("#dashboard-view").waitFor({ state: "visible" });
  await page.waitForTimeout(1200);
}
module.exports = { chromium, BASE, login };
