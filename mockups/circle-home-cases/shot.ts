import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  for (const [p, w] of [["cases", 1340], ["behind", 1760], ["multi", 1340]] as const) {
    const page = await b.newPage({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2 });
    await page.goto("file://" + process.cwd() + "/mockups/circle-home-cases/index.html?p=" + p);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `mockups/circle-home-cases/${p}.png`, fullPage: true });
    await page.close();
  }
  await b.close();
})();
