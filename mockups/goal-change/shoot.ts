// Three ways to change the daily goal with a "starts tomorrow" check, drawn
// on the real streak sheet (dev tester); DOM touched only to show the idea.
// Dec 14 2026.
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

// A second sheet over the streak sheet: dim + panel, the app's sheet look.
const overlay = (inner: string) => `
<div style="position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55)"></div>
<div style="position:fixed;left:0;right:0;bottom:0;z-index:10000;background:#0f161e;border-radius:28px 28px 0 0;padding:10px 20px 34px;font-family:inherit;color:#f4f4f5">
  <div style="width:36px;height:5px;border-radius:9px;background:#2a3542;margin:0 auto 18px"></div>
  ${inner}
</div>`;

const BTN = (label: string) =>
  `<div style="height:54px;border-radius:999px;background:${ACC};color:#000;font-weight:700;font-size:17px;display:flex;align-items:center;justify-content:center">${label}</div>`;
const BTN2 = (label: string) =>
  `<div style="height:50px;margin-top:6px;color:#97a3b0;font-weight:600;font-size:16px;display:flex;align-items:center;justify-content:center">${label}</div>`;

async function pills(p: Page, opts: { pending?: number; picked?: number; label?: string }) {
  await p.evaluate(({ pending, picked, label, ACC }) => {
    const g = document.querySelector("[role=radiogroup]")!;
    g.querySelectorAll("button").forEach((b) => {
      const m = parseInt(b.textContent!);
      if (m === pending) {
        b.className = b.className.replace("bg-surface-2", "");
        b.style.background = "transparent";
        b.style.border = `2px dashed ${ACC}`;
        b.style.color = ACC;
      }
      if (m === picked) {
        b.className = b.className.replace("bg-surface-2", "");
        b.style.background = "rgba(52,211,153,.14)";
        b.style.boxShadow = `inset 0 0 0 2px ${ACC}`;
        b.style.color = ACC;
      }
    });
    if (label) {
      const head = g.previousElementSibling as HTMLElement;
      head.style.display = "flex";
      head.style.justifyContent = "space-between";
      head.innerHTML = `<span>Daily goal</span><span style="color:#97a3b0">${label}</span>`;
    }
  }, { ...opts, ACC });
}

async function moonSvg(p: Page, size: number) {
  return p.evaluate((size) => {
    // The sheet's own moon, drawn smaller.
    const svgs = [...document.querySelectorAll("svg")].filter((s) => s.getAttribute("width") === "72" || s.clientWidth === 72);
    const s = (svgs[svgs.length - 1] ?? svgs[0])?.cloneNode(true) as SVGElement | undefined;
    if (!s) return "";
    s.setAttribute("width", String(size));
    s.setAttribute("height", String(size));
    s.style.width = size + "px";
    s.style.height = size + "px";
    return s.outerHTML;
  }, size);
}

const add = (p: Page, html: string) =>
  p.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), html);

(async () => {
  const b = await launchWebKit();
  const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/api/dev/as?role=tester");

  // 1a: tap 10 min → a small sheet asks.
  await open(p);
  const moon = await moonSvg(p, 56);
  await pills(p, { picked: 10 });
  void moon;
  const R = (k: string, v: string, top: boolean, vc = "#f4f4f5") =>
    `<div style="display:flex;align-items:center;min-height:52px;${top ? "border-top:1px solid #202b37;" : ""}font-size:17px"><span style="flex:1;color:#97a3b0">${k}</span><span style="color:${vc};font-weight:600">${v}</span></div>`;
  await add(p, overlay(`
    <div style="font-size:15px;color:#97a3b0">Daily goal</div>
    <div style="margin-top:6px;font-size:34px;font-weight:900;letter-spacing:-.04em;line-height:1.05">10 min a day</div>
    <div style="margin-top:18px">${R("Today", "5 min", false)}${R("Starting tomorrow", "10 min", true)}</div>
    <div style="display:flex;gap:10px;margin-top:22px">
      <div style="flex:1;height:52px;border-radius:999px;background:#161f2a;display:flex;align-items:center;justify-content:center;font-weight:600;font-size:16px">Keep 5 min</div>
      <div style="flex:1;height:52px;border-radius:999px;background:${ACC};color:#000;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px">Change</div>
    </div>`));
  await p.screenshot({ path: D + "opt1a.png" });

  // 1b: after: today's pill stays lit, tomorrow's is the dashed one, like
  // the week's dashed "today" moon.
  await open(p);
  await pills(p, { pending: 10, label: "10 min starting tomorrow" });
  await p.screenshot({ path: D + "opt1b.png" });

  // 2a: the goal is a row like Remind me; the sheet is calmer.
  await open(p);
  await p.evaluate(() => {
    const g = document.querySelector("[role=radiogroup]")!;
    const row = g.closest("div")!;
    row.innerHTML = `<div style="display:flex;align-items:center;width:100%;min-height:48px;font-size:16px"><span style="flex:1">Daily goal</span><span style="color:#97a3b0">5 min</span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#97a3b0" stroke-width="2" stroke-linecap="round" style="margin-left:6px"><path d="m9 18 6-6-6-6"/></svg></div>`;
    row.style.paddingTop = "6px";
  });
  await p.screenshot({ path: D + "opt2a.png" });

  // 2b: tap the row → its own sheet: four rows, pick one, one button.
  const rows = [5, 10, 15, 30].map((m) => {
    const pick = m === 10;
    const sub = m === 5 ? "Today" : pick ? "Starting tomorrow" : "";
    return `<div style="display:flex;align-items:center;min-height:60px;border-top:${m === 5 ? "none" : "1px solid #202b37"}">
      <span style="flex:1;line-height:1.25"><span style="display:block;font-size:18px;${pick ? "font-weight:700" : ""}">${m} min</span>${sub ? `<span style="display:block;font-size:14px;color:#97a3b0;margin-top:2px">${sub}</span>` : ""}</span>
      ${pick ? `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${ACC}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>` : ""}
    </div>`;
  }).join("");
  await add(p, overlay(`
    <div style="display:flex;align-items:center;justify-content:space-between;min-height:44px">
      <span style="font-size:22px;font-weight:800;letter-spacing:-.02em">Daily goal</span>
      <span style="color:${ACC};font-weight:700;font-size:17px;padding:10px 0 10px 16px">Save</span>
    </div>
    <div style="margin-top:8px">${rows}</div>`));
  await p.screenshot({ path: D + "opt2b.png" });

  // 3: inline: the row opens under the pills, no second sheet.
  await open(p);
  await pills(p, { picked: 10 });
  await p.evaluate(({ ACC }) => {
    const g = document.querySelector("[role=radiogroup]")!;
    g.insertAdjacentHTML("afterend", `
      <span style="display:flex;align-items:center;margin-top:10px;min-height:48px;border-top:1px solid #202b37">
        <span style="flex:1;font-size:15px;color:#97a3b0">10 min starting tomorrow</span>
        <span style="height:44px;padding:0 14px;display:flex;align-items:center;color:#97a3b0;font-weight:600;font-size:15px">Cancel</span>
        <span style="height:44px;padding:0 0 0 10px;display:flex;align-items:center;color:${ACC};font-weight:700;font-size:15px">Change</span>
      </span>`);
  }, { ACC });
  await p.evaluate(() => window.scrollTo(0, 9999));
  await p.screenshot({ path: D + "opt3.png" });

  await b.close();
})();
