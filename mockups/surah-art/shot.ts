import { webkit } from "playwright";
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1300, height: 900 } });
  await p.goto("file://" + process.cwd() + "/mockups/surah-art/index.html");
  await p.waitForTimeout(800);
  await p.screenshot({ path: "mockups/surah-art/surah-art.png", fullPage: true });
  await b.close();
})();
