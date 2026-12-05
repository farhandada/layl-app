import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = new URL(".", import.meta.url).pathname;
const b = await webkit.launch(); const p = await b.newPage({ viewport: { width: 1900, height: 1100 }, deviceScaleFactor: 1.5 });
for (const g of ["header","stats","body","settings"]) { await p.goto(`file://${dir}board.html?g=${g}`); await p.waitForTimeout(400); await p.locator("#board").screenshot({ path: `${dir}board-${g}.png` }); }
await b.close();
