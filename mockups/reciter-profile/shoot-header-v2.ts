import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1740, height: 900 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/reciter-profile/header-v2.html`);
  await p.waitForTimeout(600);
  await p.locator("#sheet").screenshot({ path: "mockups/reciter-profile/header-v2.png" });
  await b.close();
})();
