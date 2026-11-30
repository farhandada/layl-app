import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  for (const [p, w] of [["several", 1760], ["winner", 1340]] as const) {
    const page = await b.newPage({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2 });
    await page.goto("file://" + process.cwd() + "/mockups/circle-home/index.html?p=" + p);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `mockups/circle-home/${p}.png`, fullPage: true });
    await page.close();
  }
  await b.close();
})();
