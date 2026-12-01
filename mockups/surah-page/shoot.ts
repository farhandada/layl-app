import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 2400, height: 1100 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/surah-page/index.html${process.argv[2] ? "#" + process.argv[2] : ""}`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(800);
  await p.locator("#all").screenshot({ path: `mockups/surah-page/${process.argv[3] ?? "options"}.png` });
  await b.close();
})();
