// The goal change asked in the app's own confirm sheet (the one Leave circle
// and Delete playlist use): the real sheet cloned, the real classes. Dec 14 2026.
import { launchWebKit } from "../../scripts/webkit-ready";
import type { Page } from "playwright";
const D = "mockups/goal-change/";
async function open(p: Page) {
  await p.goto("http://localhost:3000/");
  await p.waitForTimeout(3500);
  await p.locator("button[aria-label*='Open streak']").click();
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()));
}
(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/api/dev/as?role=tester");

  await open(p);
  await p.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", `
      <div style="position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:-apple-system,system-ui">
        <div style="width:270px;border-radius:14px;background:rgba(37,40,44,.96);text-align:center;color:#fff;overflow:hidden">
          <div style="padding:19px 16px 20px">
            <div style="font-size:17px;font-weight:600;letter-spacing:-.4px;line-height:22px">Change daily goal?</div>
            <div style="margin-top:2px;font-size:13px;line-height:18px;letter-spacing:-.08px">10 min starting tomorrow.</div>
          </div>
          <div style="display:flex;border-top:.5px solid rgba(84,84,88,.65);font-size:17px;letter-spacing:-.4px;color:#34d399">
            <div style="flex:1;height:44px;line-height:44px;border-right:.5px solid rgba(84,84,88,.65)">Cancel</div>
            <div style="flex:1;height:44px;line-height:44px;font-weight:600">Change</div>
          </div>
        </div>
      </div>`);
  });
  await p.waitForTimeout(400);
  await p.screenshot({ path: D + "real-ask.png" });

  await open(p);
  await p.evaluate(() => {
    const g = document.querySelector("[role=radiogroup]")!;
    const head = g.previousElementSibling as HTMLElement;
    head.style.display = "flex";
    head.style.justifyContent = "space-between";
    head.innerHTML = `<span>Daily goal</span><span class="text-muted">10 min starting tomorrow</span>`;
  });
  await p.screenshot({ path: D + "real-after.png" });
  await b.close();
})();
