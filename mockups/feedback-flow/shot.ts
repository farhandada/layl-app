import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 2600, height: 1200 }, deviceScaleFactor: 1 });
  await p.goto(`file://${process.cwd()}/mockups/feedback-flow/board.html`);
  await p.waitForTimeout(600);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: "mockups/feedback-flow/board.png", fullPage: true });
  await b.close();
})();
