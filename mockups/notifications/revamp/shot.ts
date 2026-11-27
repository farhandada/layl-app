import { webkit } from "playwright";

// npx tsx mockups/notifications/revamp/shot.ts — one PNG per page, beside it.
(async () => {
  const b = await webkit.launch();
  const dir = process.cwd() + "/mockups/notifications/revamp/";
  for (const [name, width] of [["1-path", 1800], ["2-kinds", 1600], ["3-directions", 1800]] as const) {
    const p = await b.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
    await p.goto("file://" + dir + name + ".html");
    await p.waitForTimeout(500);
    await p.screenshot({ path: dir + name + ".png", fullPage: true });
    await p.close();
  }
  await b.close();
})();
