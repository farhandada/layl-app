import { webkit } from "playwright";
const out = process.argv[2];
const times = (process.argv[3] ?? "400,1300,2000,2600,2900,3200,3700,5000").split(",").map(Number);
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1000, height: 1460 }, deviceScaleFactor: 1 });
  const errs: string[] = [];
  p.on("pageerror", e => errs.push(String(e)));
  for (const t of times) {
    await p.goto(`file://${process.cwd()}/mockups/streak-moment/horizons.html?t=${t}`);
    await p.waitForTimeout(250);
    await p.screenshot({ path: `${out}/t${String(t).padStart(5, "0")}.png` });
  }
  console.log(errs.join("\n") || "no errors");
  await b.close();
})();
