import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1800, height: 1100 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/reciter-popular/index.html`);
  await p.waitForTimeout(800);
  const bad = await p.evaluate(async () => { const imgs=[...document.images]; await Promise.all(imgs.map(i=>i.decode().catch(()=>{}))); return imgs.filter(i=>!i.naturalWidth).map(i=>i.src.split('/').pop()); });
  console.log('not loaded:', [...new Set(bad)].join(' ') || 'none');
  for (const id of ["a","b","c","d"]) await p.locator(`#${id}`).locator('..').screenshot({ path: `mockups/reciter-popular/popular-${id}.png` });
  await p.screenshot({ path: `mockups/reciter-popular/all.png`, fullPage: true });
  await b.close();
})();
