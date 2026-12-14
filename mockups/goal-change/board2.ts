import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const b = await launchWebKit();
  const p = await (await b.newContext({ viewport: { width: 880, height: 800 }, deviceScaleFactor: 1 })).newPage();
  await p.goto("file://" + process.cwd() + "/mockups/goal-change/board2.html");
  await p.waitForTimeout(500);
  await p.screenshot({ path: "layl-goal-change-app-style.png", fullPage: true });
  await b.close();
})();
