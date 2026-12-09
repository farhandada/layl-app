// One open link for the Instagram launch (Dec 9 2026): anyone with the link
// types their first name and last initial and is in. Three looks on the group
// invite's own sky (app/g/[code]/page.tsx), the group page as "now".
// Writes board.png.
import { launchWebKit } from "../../scripts/webkit-ready";

const W = 390, H = 844;
const STARS = Array.from({ length: 40 }, (_, i) => {
  const x = (i * 97) % 390, y = (i * 53) % 330, r = 0.6 + ((i * 7) % 5) / 5;
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${0.25 + ((i * 3) % 7) / 10}"/>`;
}).join("");
const sky = `<div style="position:absolute;inset:0;background:linear-gradient(180deg,#0c1e33 0%,#0a1524 55%,#080d13 100%)"></div>
<svg style="position:absolute;left:0;top:0" width="390" height="400">${STARS}</svg>
<div style="position:absolute;left:50%;top:11px;transform:translateX(-50%);width:124px;height:36px;border-radius:20px;background:#000"></div>
<div style="position:absolute;left:28px;top:16px;font:600 17px -apple-system;color:#fff">9:41</div>
<div style="position:absolute;left:0;right:0;bottom:0;height:82px;background:rgba(30,32,36,.92);border-top:1px solid rgba(255,255,255,.08)">
  <div style="margin:10px 16px;height:40px;border-radius:12px;background:rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center;font:400 15px -apple-system;color:#ddd">layl-app.com</div></div>`;
const GLASS = "border-radius:24px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.055)";
const head = (sub: string) => `<p style="font:700 15px -apple-system;letter-spacing:.25em;color:#34d399">LAYL</p>
<h1 style="margin-top:12px;font:900 40px/1.05 -apple-system;letter-spacing:-.04em;color:#f4f4f5">Join Layl</h1>
<p style="margin:12px 0 28px;font:400 17px -apple-system;color:#97a3b0">${sub}</p>`;
const btn = (t: string, on = true) => `<div style="height:56px;border-radius:999px;background:${on ? "#34d399" : "rgba(255,255,255,.09)"};color:${on ? "#062b1f" : "#f4f4f5"};font:700 18px -apple-system;display:flex;align-items:center;justify-content:center">${t}</div>`;
const field = (v: string, ph: string, w = "100%", focus = false) => `<div style="width:${w};height:56px;border-radius:16px;background:rgba(255,255,255,.07);border:1.5px solid ${focus ? "#34d399" : "rgba(255,255,255,.12)"};display:flex;align-items:center;justify-content:center;font:600 20px -apple-system;color:${v ? "#f4f4f5" : "#5d6a78"}">${v || ph}</div>`;
const lbl = (t: string) => `<p style="font:600 13px -apple-system;color:#97a3b0;margin-bottom:8px;text-align:left;padding-left:4px">${t}</p>`;
const col = (inner: string) => `<div style="position:absolute;inset:0 28px 82px;display:flex;flex-direction:column;justify-content:center;text-align:center">${inner}</div>`;

const now = col(`<p style="font:700 15px -apple-system;letter-spacing:.25em;color:#34d399">LAYL</p>
<h1 style="margin-top:12px;font:900 40px/1.05 -apple-system;letter-spacing:-.04em;color:#f4f4f5">The Dadas</h1>
<p style="margin:12px 0 28px;font:400 17px -apple-system;color:#97a3b0">Tap your name</p>
<div style="${GLASS};padding:12px;display:flex;flex-direction:column;gap:10px">
${["Farah", "Yusuf", "Amina"].map((n) => `<div style="height:56px;border-radius:999px;background:rgba(255,255,255,.09);font:600 18px -apple-system;color:#fff;display:flex;align-items:center;justify-content:center">${n}</div>`).join("")}</div>`);

// 1: two boxes side by side, the initial its own one-letter box.
const one = col(`${head("Your first name and last initial")}
<div style="${GLASS};padding:16px">
<div style="display:flex;gap:10px">
 <div style="flex:1">${lbl("First")}${field("Farah", "", "100%")}</div>
 <div style="width:84px">${lbl("Initial")}${field("D", "", "100%", true)}</div>
</div>
<div style="margin-top:16px">${btn("Join")}</div></div>
<p style="margin-top:16px;font:600 14px -apple-system;color:#97a3b0">Have a code? Sign in</p>`);

// 2: one line, "Farah D." as you'd see it on a circle, with spots left.
const two = col(`${head("As friends will see you")}
<div style="${GLASS};padding:16px">
${field("Farah D.", "", "100%", true)}
<p style="margin:12px 0 16px;font:500 14px -apple-system;color:#97a3b0">First name, last initial</p>
${btn("Join")}</div>
<p style="margin-top:16px;font:600 14px -apple-system;color:#34d399">28 spots left</p>`);

// 3: your letter avatar fills in as you type, then the two fields.
const three = col(`<p style="font:700 15px -apple-system;letter-spacing:.25em;color:#34d399">LAYL</p>
<div style="margin:22px auto 10px;width:96px;height:96px;border-radius:50%;background:#0a4d38;border:2px solid #34d399;display:flex;align-items:center;justify-content:center;font:700 44px -apple-system;color:#d1fae5">F</div>
<p style="font:800 28px -apple-system;letter-spacing:-.02em;color:#f4f4f5">Farah D.</p>
<p style="margin:6px 0 24px;font:400 15px -apple-system;color:#97a3b0">Join Layl</p>
<div style="${GLASS};padding:16px;display:flex;flex-direction:column;gap:10px">
${field("Farah", "First name")}
${field("D", "Last initial", "100%", true)}
<div style="margin-top:6px">${btn("Join")}</div></div>`);

const phone = (inner: string, label: string) => `<div style="text-align:center"><div style="position:relative;width:${W}px;height:${H}px;border-radius:48px;overflow:hidden;box-shadow:0 0 0 10px #1b1b1d">${sky}${inner}</div>
<p style="margin-top:28px;font:700 30px -apple-system;color:#111">${label}</p></div>`;

(async () => {
  const wk = await launchWebKit();
  const p = await (await wk.newContext({ deviceScaleFactor: 1 })).newPage();
  const BW = 4 * W + 5 * 60, BH = H + 160;
  await p.setViewportSize({ width: BW, height: BH });
  await p.setContent(`<!doctype html><meta charset=utf-8><style>*{margin:0;box-sizing:border-box}body{background:#f2f2f2;display:flex;gap:60px;padding:40px 60px}</style>
${phone(now, "now · group link")}${phone(one, "1 · two boxes")}${phone(two, "2 · one line + spots")}${phone(three, "3 · your letter")}`);
  await p.screenshot({ path: "mockups/open-join/board.png" });
  await wk.close();
})();
