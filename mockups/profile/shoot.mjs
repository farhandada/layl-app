import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = new URL(".", import.meta.url).pathname;
const shots = {
  "header-1": "h=1&s=2&b=3", "header-2": "h=2&s=2&b=3", "header-3": "h=3&s=2&b=3",
  "stats-1": "h=1&s=1&b=3", "stats-2": "h=1&s=2&b=3", "stats-3": "h=1&s=3&b=3",
  "body-1": "h=1&s=line&b=1", "body-2": "h=1&s=line&b=2", "body-3": "h=1&s=line&b=3",
  "settings-1": "t=1", "settings-2": "t=2", "settings-3": "t=3", "settings-0mock": "t=0",
};
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
for (const [n, qs] of Object.entries(shots)) {
  await p.goto(`file://${dir}screen.html?${qs}`); await p.waitForLoadState("networkidle"); await p.waitForTimeout(300);
  await p.screenshot({ path: `${dir}${n}.png` });
}
await b.close();
