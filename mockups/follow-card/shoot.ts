import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1900, height: 1100 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/follow-card/index.html`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(800);
  const bad = await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src));
  console.log("not loaded:", bad.join(" ") || "none");
  await p.locator("#board").screenshot({ path: "mockups/follow-card/options.png" });
  await b.close();
})();
