import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const b = await launchWebKit();
  const p = await (await b.newContext({ viewport: { width: 2380, height: 800 }, deviceScaleFactor: 1 })).newPage();
  await p.goto("file://" + process.cwd() + "/mockups/goal-change/board3.html");
  await p.waitForTimeout(500);
  await p.screenshot({ path: "layl-goal-change-native.png", fullPage: true });
  await b.close();
})();
