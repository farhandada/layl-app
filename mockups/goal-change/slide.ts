// Round 5: more in the slider's vein (the owner: "3 is cool, more like that
// vibe"). Each drawn mid-change, at 10 min. On the real streak sheet.
import { launchWebKit } from "../../scripts/webkit-ready";
import type { Page } from "playwright";
const D = "mockups/goal-change/";
const ACC = "#34d399";
async function open(p: Page) {
  await p.goto("http://localhost:3000/");
  await p.waitForTimeout(3500);
  await p.locator("button[aria-label*='Open streak']").click();
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((e) => e.remove()));
}
const setRow = (p: Page, html: string) =>
  p.evaluate((html) => {
    const row = document.querySelector("[role=radiogroup]")!.closest("div")!;
    const moon = [...document.querySelectorAll("[aria-label='Streak'] svg")].find((s) => s.clientWidth === 72)?.cloneNode(true) as SVGElement | undefined;
    if (moon) { moon.setAttribute("width", "34"); moon.setAttribute("height", "34"); moon.style.width = "34px"; moon.style.height = "34px"; moon.style.display = "block"; }
    row.innerHTML = `<span style="display:block;width:100%">${html.replace("%MOON%", moon?.outerHTML ?? "")}</span>`;
  }, html);

const xs = [0, 33.33, 66.66, 100];
const vals = [5, 10, 15, 30];
const labels = (at: number) => `
  <span style="display:block;position:relative;height:18px;font-size:12.5px;color:#97a3b0">
    ${xs.map((x, i) => `<span style="position:absolute;left:${x}%;transform:translateX(-50%);${i === at ? "color:#f4f4f5;font-weight:600" : ""}">${vals[i]}</span>`).join("")}
  </span>`;
const big = (sub: string) => `
  <span style="display:flex;align-items:baseline;gap:6px">
    <span style="font-size:34px;font-weight:800;letter-spacing:-.04em;line-height:1">10</span>
    <span style="font-size:15px;color:#97a3b0;font-weight:600">min a day</span>
    <span style="flex:1"></span>
    <span style="font-size:14px;color:#97a3b0">${sub}</span>
  </span>`;

// 1: the number leads, the slider under it.
const one = `
<span style="display:block;font-size:14px;margin-bottom:8px">Daily goal</span>
${big("starting tomorrow")}
<span style="display:block;margin-top:8px;padding:0 14px">
  <span style="display:block;position:relative;height:44px">
    <span style="position:absolute;left:0;right:0;top:20px;height:4px;border-radius:4px;background:#243140"></span>
    <span style="position:absolute;left:0;width:${xs[1]}%;top:20px;height:4px;border-radius:4px;background:${ACC}"></span>
    ${xs.map((x, i) => `<span style="position:absolute;left:${x}%;top:22px;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:${i <= 1 ? ACC : "#3a4858"}"></span>`).join("")}
    <span style="position:absolute;left:${xs[1]}%;top:22px;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.45)"></span>
  </span>
  ${labels(1)}
</span>`;

// 2: the thumb is the moon, the stops are stars.
const two = `
<span style="display:flex;justify-content:space-between;font-size:14px"><span>Daily goal</span><span style="color:#97a3b0">10 min starting tomorrow</span></span>
<span style="display:block;margin-top:8px;padding:0 17px">
  <span style="display:block;position:relative;height:48px">
    <span style="position:absolute;left:0;right:0;top:23px;height:2px;border-radius:2px;background:#243140"></span>
    <span style="position:absolute;left:0;width:${xs[1]}%;top:23px;height:2px;border-radius:2px;background:#a7d9c2"></span>
    ${xs.map((x, i) => `<span style="position:absolute;left:${x}%;top:24px;width:5px;height:5px;margin:-2.5px 0 0 -2.5px;border-radius:50%;background:${i <= 1 ? "#d1fae5" : "#5b6774"};box-shadow:${i > 1 ? "none" : "0 0 6px #d1fae5"}"></span>`).join("")}
    <span style="position:absolute;left:${xs[1]}%;top:24px;margin:-17px 0 0 -17px;border-radius:50%;background:#0f161e;box-shadow:0 0 18px rgba(209,250,229,.35)">%MOON%</span>
  </span>
  ${labels(1)}
</span>`;

// 3: a ruler that slides under a needle.
const ticks = (() => {
  // 10 sits under the needle (centre); 5 one step left, 15 and 30 right.
  const out: string[] = [];
  const step = 88; // px between goals
  const centre = 176;
  [5, 10, 15, 30].forEach((v, i) => {
    const x = centre + (i - 1) * step;
    out.push(`<span style="position:absolute;left:${x}px;top:0;width:2px;height:22px;margin-left:-1px;border-radius:2px;background:${i === 1 ? "#f4f4f5" : "#5b6774"}"></span>`);
    out.push(`<span style="position:absolute;left:${x}px;top:30px;transform:translateX(-50%);font-size:13px;${i === 1 ? "color:#f4f4f5;font-weight:600" : "color:#97a3b0"}">${v}</span>`);
    for (let k = 1; k < 4; k++) out.push(`<span style="position:absolute;left:${x + (k * step) / 4}px;top:8px;width:1.5px;height:12px;border-radius:2px;background:#2f3c4a"></span>`);
    if (i === 0) for (let k = 1; k < 4; k++) out.push(`<span style="position:absolute;left:${x - (k * step) / 4}px;top:8px;width:1.5px;height:12px;border-radius:2px;background:#2f3c4a"></span>`);
  });
  return out.join("");
})();
const three = `
<span style="display:block;font-size:14px;margin-bottom:8px">Daily goal</span>
${big("starting tomorrow")}
<span style="display:block;position:relative;height:56px;margin:14px 0 0;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent)">
  ${ticks}
</span>
<span style="display:block;position:relative;height:0"><span style="position:absolute;left:176px;top:-66px;width:3px;height:32px;margin-left:-1.5px;border-radius:3px;background:${ACC}"></span></span>`;

// 4: an arc, the knob rides it.
const arc = (() => {
  const cx = 150, cy = 118, r = 96;
  const pt = (t: number) => [cx - r * Math.cos(t * Math.PI), cy - r * Math.sin(t * Math.PI)];
  const ts = [0.08, 0.36, 0.64, 0.92];
  const [sx, sy] = pt(ts[0]);
  const [ex, ey] = pt(ts[3]);
  const [kx, ky] = pt(ts[1]);
  return `
<span style="display:flex;justify-content:space-between;font-size:14px"><span>Daily goal</span><span style="color:#97a3b0">starting tomorrow</span></span>
<span style="display:block;position:relative;width:300px;height:140px;margin:6px auto 0">
  <svg width="300" height="140" viewBox="0 0 300 140" style="position:absolute;inset:0">
    <path d="M ${sx} ${sy} A ${r} ${r} 0 0 1 ${ex} ${ey}" fill="none" stroke="#243140" stroke-width="6" stroke-linecap="round"/>
    <path d="M ${sx} ${sy} A ${r} ${r} 0 0 1 ${kx} ${ky}" fill="none" stroke="${ACC}" stroke-width="6" stroke-linecap="round"/>
    ${ts.map((t, i) => { const [x, y] = pt(t); const [lx, ly] = [cx - (r + 22) * Math.cos(t * Math.PI), cy - (r + 22) * Math.sin(t * Math.PI)]; return `<circle cx="${x}" cy="${y}" r="3" fill="${i <= 1 ? "#0f161e" : "#3a4858"}"/><text x="${lx}" y="${ly + 4}" text-anchor="middle" font-size="12.5" fill="${i === 1 ? "#f4f4f5" : "#97a3b0"}" font-weight="${i === 1 ? 600 : 400}">${vals[i]}</text>`; }).join("")}
    <circle cx="${kx}" cy="${ky}" r="14" fill="#fff" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,.5))"/>
  </svg>
  <span style="position:absolute;left:0;right:0;top:66px;text-align:center;line-height:1"><span style="font-size:40px;font-weight:800;letter-spacing:-.04em">10</span><span style="display:block;margin-top:4px;font-size:14px;color:#97a3b0;font-weight:600">min a day</span></span>
</span>`;
})();

(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/api/dev/as?role=tester");
  for (const [n, html] of [["s1", one], ["s2", two], ["s3", three], ["s4", arc]] as const) {
    await open(p);
    await setRow(p, html);
    await p.waitForTimeout(200);
    await p.screenshot({ path: D + n + ".png" });
  }
  await b.close();
})();
