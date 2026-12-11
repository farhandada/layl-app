import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const page = await b.newPage({ viewport: { width: 1330, height: 640 }, deviceScaleFactor: 2 });
  await page.goto("file://" + process.cwd() + "/mockups/month-swipe/index.html");
  await page.waitForTimeout(800);
  await page.screenshot({ path: "mockups/month-swipe/options.png", fullPage: true });
  await b.close();
})();
