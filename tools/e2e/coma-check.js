const { chromium } = require("playwright");
(async () => {
  for (const locale of ["es-ES", "en-US"]) {
    const b = await chromium.launch({ args: [`--lang=${locale}`] });
    const p = await (await b.newContext({ locale })).newPage();
    await p.setContent('<html lang="es"><input id=d type=number step=0.01 inputmode=decimal>');
    await p.click("#d"); await p.keyboard.type("9,5");
    console.log(locale, JSON.stringify(await p.evaluate(() => ({ value: d.value, valid: d.validity.valid, bad: d.validity.badInput }))));
    await b.close();
  }
})();
