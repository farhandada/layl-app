import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 2260, height: 1100 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/reciter-page/index.html`);
  await p.waitForTimeout(800);
  await p.evaluate(() => document.fonts.ready);
  for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ["rows", "full", "complete", "coverage"])
    await p.locator(`#${id}`).screenshot({ path: `mockups/reciter-page/${id}.png` });
  await b.close();
})();
