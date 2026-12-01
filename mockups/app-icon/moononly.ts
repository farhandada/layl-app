// Nov 30: the owner asked for the icon as a moon alone, no لَيْل. The shipped moon (scripts/build-icon-svg.ts)
// with the word taken out, four ways. Colours and geometry are the shipped icon's; only what is on the moon changes.
import sharp from "sharp";
import { webkit } from "playwright";
import { readFileSync, copyFileSync } from "node:fs";
import path from "node:path";
const DIR = path.dirname(new URL(import.meta.url).pathname);
const GROW = `translate(50 50) scale(1.12) translate(-50 -50)`;
const DEFS = (phase: string) => `<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080d13"/><stop offset="1" stop-color="#0f1e31"/></linearGradient>
  <radialGradient id="glow"><stop offset=".62" stop-color="#d1fae5" stop-opacity=".18"/><stop offset="1" stop-color="#d1fae5" stop-opacity="0"/></radialGradient>
  <radialGradient id="moon" cx="38%" cy="34%" r="75%"><stop offset="0" stop-color="#f0fdf6"/><stop offset="1" stop-color="#a7d9c2"/></radialGradient>
  <radialGradient id="limb" cx="38%" cy="34%" r="70%"><stop offset=".55" stop-color="#3d6b5c" stop-opacity="0"/><stop offset="1" stop-color="#3d6b5c" stop-opacity=".38"/></radialGradient>
  ${phase}
  <clipPath id="disc"><circle cx="50" cy="50" r="33"/></clipPath>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".8"/></filter>
  <filter id="softer" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter>
  <mask id="crescent"><rect width="100" height="100" fill="#000"/><circle cx="50" cy="50" r="33" fill="#fff"/><circle cx="63" cy="43" r="29" fill="#000"/></mask>
</defs>`;
const PHASE = `<radialGradient id="phase" gradientUnits="userSpaceOnUse" cx="34" cy="50" r="52"><stop offset=".66" stop-color="#0a1422" stop-opacity="0"/><stop offset=".86" stop-color="#0a1422" stop-opacity=".5"/><stop offset="1" stop-color="#0a1422" stop-opacity=".62"/></radialGradient>`;
// A few days short of full: the shadow reaches a third of the way in.
const GIBBOUS = `<radialGradient id="phase" gradientUnits="userSpaceOnUse" cx="26" cy="46" r="60"><stop offset=".6" stop-color="#0a1422" stop-opacity="0"/><stop offset=".76" stop-color="#0a1422" stop-opacity=".7"/><stop offset="1" stop-color="#0a1422" stop-opacity=".92"/></radialGradient>`;
const RIM = `<g clip-path="url(#disc)" fill="#86b8a1" filter="url(#soft)"><circle cx="33" cy="33" r="6" opacity=".38"/><circle cx="45" cy="25" r="3.2" opacity=".3"/><circle cx="70" cy="70" r="5" opacity=".32"/><circle cx="26" cy="56" r="3.6" opacity=".28"/><circle cx="74" cy="36" r="2.8" opacity=".26"/></g>`;
// The word kept the middle clear. Without it the middle is the moon's face: broad soft seas, then small craters.
const FACE = `<g clip-path="url(#disc)" fill="#86b8a1">
  <g filter="url(#softer)"><ellipse cx="40" cy="38" rx="11" ry="9" opacity=".34"/><ellipse cx="57" cy="47" rx="9" ry="11" opacity=".3"/><ellipse cx="44" cy="62" rx="8" ry="6" opacity=".26"/><ellipse cx="64" cy="66" rx="6" ry="5" opacity=".24"/></g>
  <g filter="url(#soft)"><circle cx="30" cy="54" r="3" opacity=".3"/><circle cx="56" cy="27" r="2.6" opacity=".28"/><circle cx="70" cy="40" r="2.2" opacity=".26"/><circle cx="52" cy="73" r="2.4" opacity=".26"/></g></g>`;
const wrap = (defs: string, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100">${defs}
  <rect width="100" height="100" fill="url(#sky)"/><circle cx="50" cy="50" r="50" fill="url(#glow)"/><g transform="${GROW}">${body}</g></svg>`;
const DISC = `<circle cx="50" cy="50" r="33" fill="url(#moon)"/>`;
const SHADE = `<circle cx="50" cy="50" r="33" fill="url(#limb)" opacity=".8"/>`;
const OPTS: [string, string, string][] = [
  ["P1", "<b>1 · The word lifted off</b>. Today's moon exactly, nothing else touched", wrap(DEFS(PHASE), `${DISC}${RIM}${SHADE}<circle cx="50" cy="50" r="33" fill="url(#phase)" opacity=".75"/>`)],
  ["P2", "<b>2 · A face</b>. Soft seas and craters where the word was", wrap(DEFS(PHASE), `${DISC}${FACE}${SHADE}<circle cx="50" cy="50" r="33" fill="url(#phase)" opacity=".75"/>`)],
  ["P3", "<b>3 · A few nights short of full</b>. The face, with a real shadow on the right", wrap(DEFS(GIBBOUS), `${DISC}${FACE}${SHADE}<circle cx="50" cy="50" r="33" fill="url(#phase)"/>`)],
  ["P4", "<b>4 · Crescent</b>. The same moon as a thin one", wrap(DEFS(PHASE), `<circle cx="50" cy="50" r="33" fill="#16263a" opacity=".55"/><g mask="url(#crescent)">${DISC}${RIM}${SHADE}</g>`)],
];
const uri = (f: string) => "data:image/png;base64," + readFileSync(path.join(DIR, f)).toString("base64");
(async () => {
  copyFileSync(path.join(DIR, "..", "..", "public", "icons", "icon-512.png"), path.join(DIR, "Now.png"));
  for (const [name, , svg] of OPTS) await sharp(Buffer.from(svg)).resize(1024, 1024).png().toFile(path.join(DIR, `${name}.png`));
  const b = await webkit.launch();
  // On the Simulator's home screen, iOS's own slot geometry (see homescreen.ts), named as it would be.
  const h = await b.newPage({ viewport: { width: 1206, height: 2622 } });
  const picks = ["Now", ...OPTS.map((o) => o[0])];
  const slots = picks.map((k, i) => { const col = i % 4, row = 2 + Math.floor(i / 4); const x = 92 + col * 277, y = 1173 + (row - 1) * 301;
    return `<img src="${uri(k + ".png")}" style="position:absolute;left:${x}px;top:${y}px;width:190px;height:190px;border-radius:46px;box-shadow:0 4px 12px rgba(0,0,0,.18)"><div style="position:absolute;left:${x - 40}px;width:270px;top:${y + 200}px;text-align:center;color:#fff;font:500 38px -apple-system;text-shadow:0 1px 3px rgba(0,0,0,.35)">${k === "Now" ? "Now" : k.slice(1)}</div>`; }).join("");
  await h.setContent(`<body style="margin:0;position:relative;width:1206px;height:2622px;background:url(${uri("sim-springboard.png")})">${slots}</body>`);
  await h.waitForTimeout(300); await h.screenshot({ path: path.join(DIR, "moononly-home.png") });
  const p = await b.newPage({ viewport: { width: 1660, height: 900 }, deviceScaleFactor: 2 });
  const tile = (f: string, s: number) => `<img src="${uri(f)}" style="width:${s}px;height:${s}px;border-radius:${s * .2237}px;display:block">`;
  const all: [string, string][] = [["Now.png", "<b>Now</b>. لَيْل in the moon"], ...OPTS.map(([n, c]) => [`${n}.png`, c] as [string, string])];
  await p.setContent(`<body style="margin:0;background:#0b0f14;padding:24px;font-family:-apple-system">
  <div style="color:#fff;font:800 22px -apple-system;margin-bottom:18px">The icon as a moon alone</div>
  <div style="display:flex;gap:24px;align-items:flex-start">
    <div style="width:330px"><img src="${uri("moononly-home.png")}" style="width:330px;border-radius:24px;display:block"><div style="color:#e5e7eb;font:600 14px -apple-system;margin-top:10px">On the Simulator's home screen</div></div>
    ${all.map(([f, c]) => `<div style="width:230px">${tile(f, 230)}<div style="display:flex;gap:16px;align-items:center;margin-top:16px">${tile(f, 60)}${tile(f, 40)}${tile(f, 29)}</div><div style="color:#e5e7eb;font:500 14px/1.4 -apple-system;margin-top:12px">${c}</div></div>`).join("")}
  </div></body>`);
  await p.waitForTimeout(300); await p.screenshot({ path: path.join(DIR, "moononly-sheet.png"), fullPage: true });
  await b.close();
})();
