import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1350, height: 800 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/streak-done/board.html`);
  await p.waitForTimeout(400);
  await p.locator("#board").screenshot({ path: "mockups/streak-done/board.png" });
  await b.close();
})();
