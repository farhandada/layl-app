import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1800, height: 1100 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/reciter-page/revamp.html`);
  await p.waitForTimeout(800);
  await p.evaluate(() => document.fonts.ready);
  await p.locator("#band").screenshot({ path: "mockups/reciter-page/band.png" });
  await b.close();
})();
