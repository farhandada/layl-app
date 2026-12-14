// Round 4: the picker itself redrawn in iPhone-native controls (the owner
// picked "iPhone alert" as the reference). Drawn on the real streak sheet.
import { launchWebKit } from "../../scripts/webkit-ready";
import type { Page } from "playwright";
const D = "mockups/goal-change/";
const ACC = "#34d399";
const SEP = "rgba(84,84,88,.65)";
async function open(p: Page) {
  await p.goto("http://localhost:3000/");
  await p.waitForTimeout(3500);
  await p.locator("button[aria-label*='Open streak']").click();
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()));
}
const head = (right: string) =>
  `<span style="display:flex;justify-content:space-between;font-size:14px"><span>Daily goal</span><span style="color:#97a3b0">${right}</span></span>`;
const setRow = (p: Page, html: string) =>
  p.evaluate((html) => {
    const row = document.querySelector("[role=radiogroup]")!.closest("div")!;
    row.innerHTML = `<span style="display:block;width:100%">${html}</span>`;
  }, html);
const add = (p: Page, html: string) => p.evaluate((h) => document.body.insertAdjacentHTML("beforeend", h), html);

const ALERT = `
<div style="position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:-apple-system,system-ui">
  <div style="width:270px;border-radius:14px;background:rgba(37,40,44,.96);text-align:center;color:#fff;overflow:hidden">
    <div style="padding:19px 16px 20px">
      <div style="font-size:17px;font-weight:600;letter-spacing:-.4px;line-height:22px">Change daily goal?</div>
      <div style="margin-top:2px;font-size:13px;line-height:18px">10 min starting tomorrow.</div>
    </div>
    <div style="display:flex;border-top:.5px solid ${SEP};font-size:17px;letter-spacing:-.4px;color:${ACC}">
      <div style="flex:1;height:44px;line-height:44px;border-right:.5px solid ${SEP}">Cancel</div>
      <div style="flex:1;height:44px;line-height:44px;font-weight:600">Change</div>
    </div>
  </div>
</div>`;

const seg = (sel: number, tomorrow?: number) => `
<span style="display:flex;margin-top:10px;padding:3px;border-radius:12px;background:#161f2a">
  ${[5, 10, 15, 30].map((m) => `<span style="flex:1;height:42px;display:flex;align-items:center;justify-content:center;border-radius:9px;font-size:15px;${
    m === sel ? "background:#2d3a49;font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.35)" : m === tomorrow ? `color:${ACC};font-weight:600` : "color:#c0c9d3"
  }">${m} min</span>`).join("")}
</span>`;

const slider = (at: number, ring?: number) => {
  const xs = [0, 33.33, 66.66, 100];
  const vals = [5, 10, 15, 30];
  return `
<span style="display:block;margin-top:6px;padding:0 14px">
  <span style="display:block;position:relative;height:44px">
    <span style="position:absolute;left:0;right:0;top:20px;height:4px;border-radius:4px;background:#243140"></span>
    <span style="position:absolute;left:0;width:${xs[at]}%;top:20px;height:4px;border-radius:4px;background:${ACC}"></span>
    ${xs.map((x, i) => `<span style="position:absolute;left:${x}%;top:22px;width:${i === ring ? 16 : 6}px;height:${i === ring ? 16 : 6}px;margin:-${i === ring ? 8 : 3}px 0 0 -${i === ring ? 8 : 3}px;border-radius:50%;${i === ring ? `border:2px dashed ${ACC};box-sizing:border-box;background:#0f161e` : `background:${i <= at ? ACC : "#3a4858"}`}"></span>`).join("")}
    <span style="position:absolute;left:${xs[at]}%;top:22px;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.45)"></span>
  </span>
  <span style="display:block;position:relative;height:18px;font-size:12.5px;color:#97a3b0">
    ${xs.map((x, i) => `<span style="position:absolute;left:${x}%;transform:translateX(-50%);${i === at ? "color:#f4f4f5;font-weight:600" : ""}">${vals[i]}</span>`).join("")}
  </span>
</span>`;
};

(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/api/dev/as?role=tester");

  // 1: iPhone segmented control + alert.
  await open(p);
  await setRow(p, head("") + seg(5));
  await p.screenshot({ path: D + "n1a.png" });
  await add(p, ALERT);
  await p.screenshot({ path: D + "n1b.png" });
  await open(p);
  await setRow(p, head("10 min starting tomorrow") + seg(5, 10));
  await p.screenshot({ path: D + "n1c.png" });

  // 2: a row, then the iPhone wheel.
  await open(p);
  await p.evaluate(() => {
    const row = document.querySelector("[role=radiogroup]")!.closest("div")!;
    row.innerHTML = `<div style="display:flex;align-items:center;width:100%;min-height:48px;font-size:16px"><span style="flex:1">Daily goal</span><span style="color:#97a3b0">5 min</span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#97a3b0" stroke-width="2" stroke-linecap="round" style="margin-left:6px"><path d="m9 18 6-6-6-6"/></svg></div>`;
    row.style.paddingTop = "6px";
  });
  await p.screenshot({ path: D + "n2a.png" });
  const wheelRow = (t: string, o: number, s: number) => `<div style="height:36px;line-height:36px;font-size:${s}px;opacity:${o}">${t}</div>`;
  await add(p, `
<div style="position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.5)"></div>
<div style="position:fixed;left:0;right:0;bottom:0;z-index:91;background:#0f161e;border-top:1px solid #202b37;border-radius:16px 16px 0 0;padding:0 0 34px;font-family:-apple-system,system-ui;color:#fff">
  <div style="display:flex;align-items:center;height:54px;padding:0 20px;font-size:17px;letter-spacing:-.4px">
    <span style="flex:1;color:${ACC}">Cancel</span><span style="font-weight:600">Daily goal</span><span style="flex:1;text-align:right;color:${ACC};font-weight:600">Done</span>
  </div>
  <div style="position:relative;margin:6px 20px 0;text-align:center;letter-spacing:-.3px">
    <div style="position:absolute;left:0;right:0;top:72px;height:36px;border-radius:9px;background:rgba(118,118,128,.22)"></div>
    <div style="position:relative">
      ${wheelRow("", 0, 20)}${wheelRow("5 min", 0.45, 21)}${wheelRow("10 min", 1, 23)}${wheelRow("15 min", 0.45, 21)}${wheelRow("30 min", 0.18, 19)}
    </div>
  </div>
  <div style="margin-top:14px;text-align:center;font-size:13px;color:#97a3b0">Starting tomorrow</div>
</div>`);
  await p.screenshot({ path: D + "n2b.png" });

  // 3: a slider with four stops; tomorrow's stop is the dashed ring.
  await open(p);
  await setRow(p, head("5 min") + slider(0));
  await p.screenshot({ path: D + "n3a.png" });
  await open(p);
  await setRow(p, head("10 min starting tomorrow") + slider(0, 1));
  await p.screenshot({ path: D + "n3b.png" });
  await b.close();
})();
