import { launchWebKit } from "../../scripts/webkit-ready";
(async () => {
  const b = await launchWebKit({ headless: true });
  const p = await b.newPage({ viewport: { width: 1848, height: 1000 }, deviceScaleFactor: 1 });
  await p.goto(`file://${new URL("board.html", import.meta.url).pathname}`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: new URL("board.png", import.meta.url).pathname, fullPage: true });
  await b.close();
})();
