import { webkit } from "/Users/farhandada/work/quran-app/node_modules/playwright/index.mjs";
const dir = new URL(".", import.meta.url).pathname;
const b = await webkit.launch();
const p = await b.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
for (const v of [1, 2, 3]) for (const s of ["empty", "filled"]) {
  await p.goto(`file://${dir}screen.html?v=${v}&s=${s}`); await p.waitForTimeout(250);
  await p.screenshot({ path: `${dir}${s}-${v}.png` });
}
// Now: the tester's real Add tab, from the dev server.
try {
  const c = await b.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 });
  const n = await c.newPage();
  await n.goto("http://localhost:3000/api/dev/as?role=tester"); await n.goto("http://localhost:3000/add");
  await n.waitForTimeout(9500);
  await n.screenshot({ path: `${dir}empty-now.png` });
} catch (e) { console.log("now failed", e.message); }
await b.close();
