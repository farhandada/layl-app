import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  for (const [name, q, w] of [["options", "", 1730], ["pick", "?p=pick", 900]] as const) {
    const page = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2 });
    await page.goto("file://" + process.cwd() + "/mockups/circle-week/index.html" + q);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `mockups/circle-week/${name}.png`, fullPage: true });
    await page.close();
  }
  await b.close();
})();
