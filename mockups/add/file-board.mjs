import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = new URL(".", import.meta.url).pathname;
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1.5 });
await p.goto(`file://${dir}file-board.html`); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300);
await p.screenshot({ path: `${dir}file-board.png`, fullPage: true });
await b.close();
