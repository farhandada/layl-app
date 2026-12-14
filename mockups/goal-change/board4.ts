import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const b = await launchWebKit();
  const p = await (await b.newContext({ viewport: { width: 1730, height: 1000 }, deviceScaleFactor: 1 })).newPage();
  await p.goto("file://" + process.cwd() + "/mockups/goal-change/board4.html");
  await p.waitForTimeout(500);
  await p.screenshot({ path: "layl-goal-slider-options.png", fullPage: true });
  await b.close();
})();
