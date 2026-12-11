import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const page = await b.newPage({ viewport: { width: 1730, height: 900 }, deviceScaleFactor: 2 });
  await page.goto("file://" + process.cwd() + "/mockups/circle-days/index.html");
  await page.waitForTimeout(800);
  await page.screenshot({ path: "mockups/circle-days/options.png", fullPage: true });
  await b.close();
})();
