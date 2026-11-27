import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const dir = process.cwd() + "/mockups/notifications/revamp/";
  const p = await b.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  await p.goto("file://" + dir + "6-allow-picked.html");
  await p.waitForTimeout(500);
  await p.screenshot({ path: dir + "6-allow-picked.png", fullPage: true });
  await b.close();
})();
