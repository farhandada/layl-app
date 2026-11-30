import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1848, height: 900 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/reciter-page/coverage2.html`);
  await p.waitForTimeout(800);
  await p.evaluate(() => document.fonts.ready);
  await p.locator("#coverage2").screenshot({ path: "mockups/reciter-page/coverage2.png" });
  await b.close();
})();
