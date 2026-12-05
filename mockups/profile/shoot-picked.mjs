import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = new URL(".", import.meta.url).pathname;
const b = await webkit.launch(); const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
for (const [n, qs] of [["picked-profile","h=2&s=2&b=2&tall"],["picked-settings","t=3&tall"]]) {
  await p.goto(`file://${dir}screen.html?${qs}`); await p.waitForTimeout(400);
  await p.screenshot({ path: `${dir}${n}.png`, fullPage: true });
}
await b.close();
