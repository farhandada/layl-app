import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1800, height: 1100 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/reciter-page/revamp.html`);
  await p.waitForTimeout(800);
  await p.evaluate(() => document.fonts.ready);
  const bad = await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src.split("/").pop()));
  console.log("not loaded:", bad.join(" ") || "none");
  for (const id of ["revamp", "revamp3", "nophoto", "n3"]) await p.locator(`#${id}`).screenshot({ path: `mockups/reciter-page/${id}.png` });
  await b.close();
})();
