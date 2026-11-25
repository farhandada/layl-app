import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 2150, height: 900 } });
  await p.goto("file://" + process.cwd() + "/mockups/circle-row/index.html");
  await p.waitForTimeout(800);
  await p.screenshot({ path: "mockups/circle-row/circle-row.png", fullPage: true });
  await b.close();
})();
