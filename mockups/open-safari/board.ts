// An invite tapped inside Instagram (Dec 9 2026, the owner: "it only works
// properly if you go to external browser first"). Instagram stopped letting
// `x-safari-https:` out in March 2026, so the page can't jump on its own: the
// first thing seen is a screen pointing at Instagram's own ⋯. Three looks
// inside Instagram's browser, today's welcome as "now". Writes board.png.
import { launchWebKit } from "../../scripts/webkit-ready";

const W = 390, H = 844;
const TOP = 54 + 48; // status bar + Instagram's browser bar
const STARS = Array.from({ length: 40 }, (_, i) => {
  const x = (i * 97) % 390, y = 110 + ((i * 53) % 300), r = 0.6 + ((i * 7) % 5) / 5;
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${0.25 + ((i * 3) % 7) / 10}"/>`;
}).join("");
const F = "-apple-system";
// Instagram's in-app browser, drawn from memory: ✕ at the left, the site in
// the middle, ⋯ at the right.
const igBar = `<div style="position:absolute;left:0;right:0;top:0;height:${TOP}px;background:#000;z-index:5">
  <div style="position:absolute;left:50%;top:11px;transform:translateX(-50%);width:124px;height:36px;border-radius:20px;background:#111"></div>
  <div style="position:absolute;left:28px;top:16px;font:600 17px ${F};color:#fff">9:41</div>
  <div style="position:absolute;left:16px;top:62px;font:400 24px ${F};color:#fff">✕</div>
  <div style="position:absolute;left:0;right:0;top:60px;text-align:center"><div style="font:600 15px ${F};color:#fff">Layl</div><div style="font:400 12px ${F};color:#a8a8a8">layl-app.com</div></div>
  <div id="dots" style="position:absolute;right:14px;top:58px;width:36px;height:36px;display:flex;align-items:center;justify-content:center;font:900 22px ${F};color:#fff;letter-spacing:1px">•••</div>
</div>`;
const sky = `<div style="position:absolute;inset:0;background:linear-gradient(180deg,#0c1e33 0%,#0a1524 55%,#080d13 100%)"></div>
<svg style="position:absolute;left:0;top:0" width="390" height="420">${STARS}</svg>${igBar}`;

// A drawn arrow from (x1,y1) curving up to just under the ⋯.
const arrow = (x1: number, y1: number, color = "#34d399") => `<svg style="position:absolute;left:0;top:0;z-index:6" width="${W}" height="${H}">
  <path d="M ${x1} ${y1} C ${x1 + 10} ${y1 - 120}, 360 ${y1 - 140}, 362 ${TOP + 10}" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M 350 ${TOP + 24} L 362 ${TOP + 8} L 374 ${TOP + 24}" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
<div style="position:absolute;right:9px;top:53px;width:46px;height:46px;border-radius:50%;border:2.5px solid ${color};z-index:6;box-shadow:0 0 18px ${color}88"></div>`;

const GLASS = "border-radius:24px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.055)";
const brand = `<p style="font:700 15px ${F};letter-spacing:.25em;color:#34d399">LAYL</p>`;
const btn = (t: string, on = true) => `<div style="height:56px;border-radius:999px;background:${on ? "#34d399" : "rgba(255,255,255,.09)"};color:${on ? "#062b1f" : "#f4f4f5"};font:700 17px ${F};display:flex;align-items:center;justify-content:center">${t}</div>`;
const num = (n: number) => `<span style="flex:none;width:30px;height:30px;border-radius:50%;background:#0a4d38;color:#34d399;font:700 15px ${F};display:flex;align-items:center;justify-content:center">${n}</span>`;
const row = (n: number, label: string) => `<div style="display:flex;align-items:center;gap:14px;padding:16px 18px;text-align:left;font:600 17px ${F};color:#f4f4f5">${num(n)}<span>${label}</span></div>`;
const copy = `<p style="margin-top:18px;font:600 15px ${F};color:#97a3b0">Copy link</p>`;

// now: the welcome with Open in Safari (the jump that no longer happens).
const now = `<div style="position:absolute;left:28px;right:28px;bottom:40px;text-align:center">${brand}
<h1 style="margin:12px 0 28px;font:900 44px/1 ${F};letter-spacing:-.04em;color:#f4f4f5">Welcome,<br>Farah.</h1>
${btn("Open in Safari")}<p style="margin-top:12px;font:400 13px ${F};color:#97a3b0">Or ••• at the top right, then Open in external browser</p>
<p style="margin-top:14px;font:600 14px ${F};color:#97a3b0">Continue here</p></div>`;

// 1: the whole screen is the step. Arrow to ⋯, two numbered rows, nothing to
// continue with.
const one = `${arrow(300, 330)}<div style="position:absolute;left:28px;right:28px;top:360px;text-align:center">${brand}
<h1 style="margin:12px 0 10px;font:900 38px/1.05 ${F};letter-spacing:-.04em;color:#f4f4f5">Open in<br>your browser</h1>
<p style="margin-bottom:26px;font:400 17px ${F};color:#97a3b0">Layl needs Safari or Chrome</p>
<div style="${GLASS}">${row(1, "Tap ••• up here")}<div style="height:1px;background:rgba(255,255,255,.08);margin-left:62px"></div>${row(2, "Open in external browser")}</div>
${copy}</div>`;

// 2: the welcome stays, dimmed under a sheet of dark; one line beside the arrow.
const two = `<div style="position:absolute;left:28px;right:28px;bottom:40px;text-align:center;filter:blur(1px)">${brand}
<h1 style="margin:12px 0 28px;font:900 44px/1 ${F};letter-spacing:-.04em;color:#f4f4f5">Welcome,<br>Farah.</h1>${btn("Get started")}</div>
<div style="position:absolute;inset:${TOP}px 0 0 0;background:rgba(4,8,12,.78);z-index:4"></div>
${arrow(250, 290, "#fff")}
<div style="position:absolute;left:28px;right:28px;top:300px;text-align:center;z-index:6">
<p style="font:800 30px/1.15 ${F};letter-spacing:-.02em;color:#fff">Tap •••<br>then Open in<br>external browser</p>
<p style="margin-top:14px;font:400 16px ${F};color:#cbd5e1">Layl opens in Safari or Chrome</p></div>`;

// 3: a picture of Instagram's menu with the row to tap lit, so they know it
// when it opens.
const menuRow = (t: string, lit = false) => `<div style="height:50px;display:flex;align-items:center;padding:0 18px;font:${lit ? 700 : 400} 16px ${F};color:${lit ? "#062b1f" : "#e5e5e5"};background:${lit ? "#34d399" : "transparent"};border-radius:${lit ? 12 : 0}px">${t}</div>`;
const three = `${arrow(300, 290)}<div style="position:absolute;left:28px;right:28px;top:300px;text-align:center">${brand}
<h1 style="margin:12px 0 22px;font:900 34px/1.05 ${F};letter-spacing:-.04em;color:#f4f4f5">Tap ••• up there,<br>then this</h1>
<div style="border-radius:16px;background:#262626;padding:6px;text-align:left;box-shadow:0 20px 50px rgba(0,0,0,.5)">
${menuRow("Refresh")}${menuRow("Copy link")}${menuRow("Open in external browser", true)}${menuRow("Report a problem")}</div>
<p style="margin-top:20px;font:400 15px ${F};color:#97a3b0">Layl opens in Safari or Chrome</p></div>`;

const phone = (inner: string, label: string) => `<div style="text-align:center"><div style="position:relative;width:${W}px;height:${H}px;border-radius:48px;overflow:hidden;box-shadow:0 0 0 10px #1b1b1d">${sky}${inner}</div>
<p style="margin-top:28px;font:700 30px ${F};color:#111">${label}</p></div>`;

(async () => {
  const wk = await launchWebKit();
  const p = await (await wk.newContext({ deviceScaleFactor: 1 })).newPage();
  const BW = 4 * W + 5 * 60, BH = H + 160;
  await p.setViewportSize({ width: BW, height: BH });
  await p.setContent(`<!doctype html><meta charset=utf-8><style>*{margin:0;box-sizing:border-box}body{background:#f2f2f2;display:flex;gap:60px;padding:40px 60px}</style>
${phone(now, "now")}${phone(one, "1 · two steps")}${phone(two, "2 · dim + arrow")}${phone(three, "3 · the menu")}`);
  await p.screenshot({ path: "mockups/open-safari/board.png" });
  await wk.close();
})();
