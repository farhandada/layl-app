import { launchWebKit } from "../../scripts/webkit-ready";
const D = "mockups/goal-change/";
(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/api/dev/as?role=tester");
  await p.goto("http://localhost:3000/");
  await p.waitForTimeout(3500);
  await p.locator("button[aria-label*='Open streak']").click();
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()));
  await p.screenshot({ path: D + "now.png" });
  const html = await p.evaluate(() => document.querySelector("[role=radiogroup]")?.closest("div")?.outerHTML.slice(0, 600));
  console.log(html);
  await b.close();
})();
