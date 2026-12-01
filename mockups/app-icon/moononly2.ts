// Nov 30, round two of the moon alone: the owner liked 3 (a few nights short of full). Here the phase is the
// app's own shape (litPath of components/streak-moon.tsx: a half-ellipse terminator) instead of round one's
// radial shadow, and the dark side stays faintly there so the tile still holds a whole circle.
import sharp from "sharp";
import { webkit } from "playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
const DIR = path.dirname(new URL(import.meta.url).pathname);
const GROW = `translate(50 50) scale(1.12) translate(-50 -50)`;
const C = 50, R = 33;
// streak-moon.tsx's litPath, waxing: the right limb lit.
// (kept for reference; the mask below draws the same shape as ellipse + half-plane so one blur covers both, with no seam at the poles)
const lit = (f: number) => { const rx = Math.abs(1 - 2 * f) * R; return `M${C} ${C - R} A${R} ${R} 0 0 1 ${C} ${C + R} A${rx} ${R} 0 0 ${f < 0.5 ? 0 : 1} ${C} ${C - R}Z`; };
type Opt = { f: number; blur: number; tilt?: number; flip?: boolean; rim?: boolean; dark?: number };
const svg = ({ f, blur, tilt = 0, flip = false, rim = false, dark = 0.6 }: Opt) => {
  // Light comes from the lit limb's side, so the highlight and the face sit with it.
  const hx = flip ? 38 : 62;
  const turn = `rotate(${tilt} 50 50)${flip ? " translate(100 0) scale(-1 1)" : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100"><defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080d13"/><stop offset="1" stop-color="#0f1e31"/></linearGradient>
  <radialGradient id="glow"><stop offset=".62" stop-color="#d1fae5" stop-opacity=".18"/><stop offset="1" stop-color="#d1fae5" stop-opacity="0"/></radialGradient>
  <radialGradient id="moon" cx="${hx}%" cy="34%" r="75%"><stop offset="0" stop-color="#f0fdf6"/><stop offset="1" stop-color="#a7d9c2"/></radialGradient>
  <radialGradient id="limb" cx="${hx}%" cy="34%" r="70%"><stop offset=".55" stop-color="#3d6b5c" stop-opacity="0"/><stop offset="1" stop-color="#3d6b5c" stop-opacity=".38"/></radialGradient>
  <clipPath id="disc"><circle cx="50" cy="50" r="33"/></clipPath>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".8"/></filter>
  <filter id="softer" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter>
  <filter id="edge" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${blur}"/></filter>
  <mask id="lit"><rect width="100" height="100" fill="#000"/><g clip-path="url(#disc)"><g transform="${turn}"><g filter="url(#edge)" fill="#fff"><ellipse cx="50" cy="50" rx="${(2 * f - 1) * R}" ry="33"/><rect x="50" y="-20" width="80" height="140"/></g></g></g></mask>
</defs>
  <rect width="100" height="100" fill="url(#sky)"/><circle cx="50" cy="50" r="50" fill="url(#glow)"/>
  <g transform="${GROW}">
    <circle cx="50" cy="50" r="33" fill="#16222c" opacity="${dark}"/>
    <g mask="url(#lit)">
      <circle cx="50" cy="50" r="33" fill="url(#moon)"/>
      <g clip-path="url(#disc)" fill="#86b8a1">
        <g filter="url(#softer)"><ellipse cx="40" cy="38" rx="11" ry="9" opacity=".34"/><ellipse cx="57" cy="47" rx="9" ry="11" opacity=".3"/><ellipse cx="44" cy="62" rx="8" ry="6" opacity=".26"/><ellipse cx="64" cy="66" rx="6" ry="5" opacity=".24"/></g>
        <g filter="url(#soft)"><circle cx="30" cy="54" r="3" opacity=".3"/><circle cx="56" cy="27" r="2.6" opacity=".28"/><circle cx="70" cy="40" r="2.2" opacity=".26"/><circle cx="52" cy="73" r="2.4" opacity=".26"/></g>
      </g>
      <circle cx="50" cy="50" r="33" fill="url(#limb)" opacity=".8"/>
    </g>
    ${rim ? `<circle cx="50" cy="50" r="32.6" fill="none" stroke="#d1fae5" stroke-opacity=".28" stroke-width=".8"/>` : ""}
  </g></svg>`;
};
const OPTS: [string, string, Opt | null][] = [
  ["P3", "<b>3</b> from the last round", null],
  ["Q1", "<b>3A · A true phase</b>. The same shadow on the right, shaped like a real moon's, the dark side just there", { f: 0.8, blur: 1.1, flip: true }],
  ["Q2", "<b>3B · Growing</b>. Lit from the right, as Home's moon fills toward full", { f: 0.8, blur: 1.1 }],
  ["Q3", "<b>3C · Home's moon</b>. 3B with the app's own crisp edge and thin rim", { f: 0.8, blur: 0.35, rim: true, dark: 1 }],
  ["Q4", "<b>3D · Tilted</b>. 3B leaning, as the moon hangs in the evening", { f: 0.8, blur: 1.1, tilt: 22 }],
  ["Q5", "<b>3E · More shadow</b>. 3B a couple of nights earlier", { f: 0.68, blur: 1.1 }],
];
const uri = (f: string) => "data:image/png;base64," + readFileSync(path.join(DIR, f)).toString("base64");
(async () => {
  for (const [name, , o] of OPTS) if (o) await sharp(Buffer.from(svg(o))).resize(1024, 1024).png().toFile(path.join(DIR, `${name}.png`));
  const b = await webkit.launch();
  const h = await b.newPage({ viewport: { width: 1206, height: 2622 } });
  const picks: [string, string][] = [["Now", "Now"], ...OPTS.map(([n, c]) => [n, c.match(/<b>(\w+)/)![1]] as [string, string])];
  const slots = picks.map(([k, label], i) => { const col = i % 4, row = 2 + Math.floor(i / 4); const x = 92 + col * 277, y = 1173 + (row - 1) * 301;
    return `<img src="${uri(k + ".png")}" style="position:absolute;left:${x}px;top:${y}px;width:190px;height:190px;border-radius:46px;box-shadow:0 4px 12px rgba(0,0,0,.18)"><div style="position:absolute;left:${x - 40}px;width:270px;top:${y + 200}px;text-align:center;color:#fff;font:500 38px -apple-system;text-shadow:0 1px 3px rgba(0,0,0,.35)">${label}</div>`; }).join("");
  await h.setContent(`<body style="margin:0;position:relative;width:1206px;height:2622px;background:url(${uri("sim-springboard.png")})">${slots}</body>`);
  await h.waitForTimeout(300); await h.screenshot({ path: path.join(DIR, "moononly2-home.png") });
  const p = await b.newPage({ viewport: { width: 1340, height: 900 }, deviceScaleFactor: 2 });
  const tile = (f: string, s: number) => `<img src="${uri(f)}" style="width:${s}px;height:${s}px;border-radius:${s * .2237}px;display:block">`;
  await p.setContent(`<body style="margin:0;background:#0b0f14;padding:24px;font-family:-apple-system">
  <div style="color:#fff;font:800 22px -apple-system;margin-bottom:18px">3, a few nights short of full: round two</div>
  <div style="display:flex;gap:28px;align-items:flex-start">
    <div style="width:330px;flex:none"><img src="${uri("moononly2-home.png")}" style="width:330px;border-radius:24px;display:block"><div style="color:#e5e7eb;font:600 14px -apple-system;margin-top:10px">On the Simulator's home screen</div></div>
    <div style="display:grid;grid-template-columns:repeat(3,200px);gap:26px 28px">
    ${OPTS.map(([n, c]) => `<div>${tile(n + ".png", 200)}<div style="display:flex;gap:16px;align-items:center;margin-top:14px">${tile(n + ".png", 60)}${tile(n + ".png", 40)}${tile(n + ".png", 29)}</div><div style="color:#e5e7eb;font:500 14px/1.4 -apple-system;margin-top:10px">${c}</div></div>`).join("")}
    </div>
  </div></body>`);
  await p.waitForTimeout(300); await p.screenshot({ path: path.join(DIR, "moononly2-sheet.png"), fullPage: true });
  await b.close();
})();
