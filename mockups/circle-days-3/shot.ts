import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  for (const board of ["marks", "names"]) {
    const page = await b.newPage({ viewport: { width: 1750, height: 900 }, deviceScaleFactor: 2 });
    await page.goto("file://" + process.cwd() + "/mockups/circle-days-3/index.html#" + board);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `mockups/circle-days-3/${board}.png`, fullPage: true });
  }
  await b.close();
})();
