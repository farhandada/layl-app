import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1760, height: 760 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/popular-tile/index.html`);
  await p.waitForSelector("body[data-ready]");
  await p.screenshot({ path: "mockups/popular-tile/popular-tile.png", fullPage: true });
  await b.close();
})();
