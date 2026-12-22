// Shoots each frame of screen.html, then the boards: node mockups/friends/shoot.mjs
import { writeFileSync } from "node:fs";
import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = "/Users/farhandada/work/quran-app/mockups/friends/";
const BOARDS = {
  flow: [["Your account", "a3"], ["Friends", "list2"], ["A friend", "three&still"], ["Once, on next open", "news"]],
};
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
for (const frames of Object.values(BOARDS)) for (const [, f, as] of frames) {
  await p.goto(`file://${dir}screen.html?f=${f}`); await p.waitForTimeout(350);
  await p.screenshot({ path: `${dir}${as ?? f.split("&")[0]}.png` });
}
const w = await b.newPage({ viewport: { width: 2000, height: 1100 }, deviceScaleFactor: 1.5 });
for (const [name, frames] of Object.entries(BOARDS)) {
  writeFileSync(`${dir}board.html`, `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#04070b;color:#f4f4f5;font:600 34px -apple-system,system-ui}
    #b{display:inline-grid;grid-template-columns:repeat(${frames.length},402px);gap:18px 64px;padding:44px 56px}
    .h{text-align:center}.p{width:402px;height:874px;border-radius:54px;overflow:hidden;border:1px solid #1b2530}img{width:402px;height:874px;display:block}</style>
    <div id="b">${frames.map(([h]) => `<div class="h">${h}</div>`).join("")}${frames.map(([, f, as]) => `<div class="p"><img src="${as ?? f.split("&")[0]}.png"></div>`).join("")}</div>`);
  await w.goto(`file://${dir}board.html`); await w.waitForTimeout(400);
  await w.locator("#b").screenshot({ path: `${dir}board-${name}.png` });
}
await b.close();
