import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1900, height: 1700 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/autoscroll/${process.argv[2] ?? "board"}.html`);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500);
  await p.locator("#board").screenshot({ path: "mockups/autoscroll/"+(process.argv[2]??"autoscroll")+"-options.png" });
  await b.close();
})();
