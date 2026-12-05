import { webkit } from "playwright";
(async () => {
  const name = process.argv[2] ?? "text";
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: Number(process.argv[3] ?? 1900), height: 1100 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/discover-revamp/${name}.html`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(800);
  await p.locator("#board").screenshot({ path: `mockups/discover-revamp/${name}-options.png` });
  await b.close();
})();
