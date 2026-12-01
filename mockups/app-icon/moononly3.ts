// Nov 30, round three of the moon alone. Round two (phases: true terminator, growing, crisp, tilted, more shadow)
// was "terrible"; the owner went back to 2 of round one, the full moon with a face. So: the shipped moon, whole,
// nothing changed but what is drawn on it.
import sharp from "sharp";
import { webkit } from "playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
const DIR = path.dirname(new URL(import.meta.url).pathname);
const GROW = `translate(50 50) scale(1.12) translate(-50 -50)`;
const sea = (cx: number, cy: number, rx: number, ry: number, o: number) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" opacity="${o}"/>`;
const dot = (cx: number, cy: number, r: number, o: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" opacity="${o}"/>`;
// Round one's 2.
const SEAS: [number, number, number, number, number][] = [[40, 38, 11, 9, .34], [57, 47, 9, 11, .3], [44, 62, 8, 6, .26], [64, 66, 6, 5, .24]];
const DOTS: [number, number, number, number][] = [[30, 54, 3, .3], [56, 27, 2.6, .28], [70, 40, 2.2, .26], [52, 73, 2.4, .26]];
// The moon's own seas as seen from the north: Procellarum, Imbrium, Serenitatis, Tranquillitatis, Crisium,
// Fecunditatis, Nectaris, Nubium, Humorum.
const REAL: [number, number, number, number, number][] = [[31, 46, 8, 14, .3], [42, 33, 9.5, 8.5, .34], [56, 34, 6.5, 6, .32], [63, 45, 8, 6.5, .32], [75, 39, 3.4, 3, .3], [71, 54, 4.2, 6, .26], [63, 58, 3, 3, .24], [42, 62, 7.5, 5.5, .28], [32, 63, 3.6, 3.4, .26]];
const CALM: [number, number, number, number, number][] = [[39, 39, 13, 10, .3], [60, 50, 10, 12, .26], [44, 65, 9, 6, .22]];
const group = (blur: string, body: string) => `<g filter="url(#${blur})">${body}</g>`;
type Opt = { seas: typeof SEAS; dots?: typeof DOTS; k?: number; depth?: boolean; full?: boolean; tycho?: boolean };
const svg = ({ seas, dots = [], k = 1, depth = false, full = false, tycho = false }: Opt) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100"><defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080d13"/><stop offset="1" stop-color="#0f1e31"/></linearGradient>
  <radialGradient id="glow"><stop offset=".62" stop-color="#d1fae5" stop-opacity="${full ? .3 : .18}"/><stop offset="1" stop-color="#d1fae5" stop-opacity="0"/></radialGradient>
  <radialGradient id="moon" cx="38%" cy="34%" r="75%"><stop offset="0" stop-color="#f0fdf6"/><stop offset="1" stop-color="#a7d9c2"/></radialGradient>
  <radialGradient id="limb" cx="38%" cy="34%" r="70%"><stop offset=".55" stop-color="#3d6b5c" stop-opacity="0"/><stop offset="1" stop-color="#3d6b5c" stop-opacity=".38"/></radialGradient>
  <radialGradient id="phase" gradientUnits="userSpaceOnUse" cx="34" cy="50" r="52"><stop offset=".66" stop-color="#0a1422" stop-opacity="0"/><stop offset=".86" stop-color="#0a1422" stop-opacity=".5"/><stop offset="1" stop-color="#0a1422" stop-opacity=".62"/></radialGradient>
  <clipPath id="disc"><circle cx="50" cy="50" r="33"/></clipPath>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".8"/></filter>
  <filter id="softer" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6"/></filter>
  <filter id="crisp" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation=".35"/></filter>
</defs>
  <rect width="100" height="100" fill="url(#sky)"/><circle cx="50" cy="50" r="50" fill="url(#glow)"/>
  <g transform="${GROW}">
    <circle cx="50" cy="50" r="33" fill="url(#moon)"/>
    <g clip-path="url(#disc)" fill="#86b8a1">
      ${group("softer", seas.map(([a, b, c, d, o]) => sea(a, b, c, d, Math.min(1, o * k))).join(""))}
      ${depth
        // Light from the upper left: each crater's far wall catches it, its near wall is in shade.
        ? group("crisp", dots.map(([x, y, r]) => `<circle cx="${x + r * .22}" cy="${y + r * .22}" r="${r}" fill="#f0fdf6" opacity=".7"/><circle cx="${x}" cy="${y}" r="${r}" fill="#7fb39b" opacity=".75"/>`).join(""))
        : group("soft", dots.map(([x, y, r, o]) => dot(x, y, r, Math.min(1, o * k))).join(""))}
      ${tycho ? `<g filter="url(#soft)" fill="#f0fdf6"><circle cx="47" cy="74" r="2.2" opacity=".7"/></g>` : ""}
    </g>
    <circle cx="50" cy="50" r="33" fill="url(#limb)" opacity=".8"/>
    ${full ? "" : `<circle cx="50" cy="50" r="33" fill="url(#phase)" opacity=".75"/>`}
  </g></svg>`;
const MORE: typeof DOTS = [...DOTS, [38, 24, 1.8, .26], [72, 58, 1.9, .26], [26, 42, 1.6, .26], [61, 78, 1.6, .24]];
const OPTS: [string, string, Opt | null][] = [
  ["P2", "<b>2</b> as you picked it", null],
  ["R1", "<b>2A · A little stronger</b>. The same face, a shade darker, to hold at small sizes", { seas: SEAS, dots: DOTS, k: 1.45 }],
  ["R2", "<b>2B · The real moon</b>. Its own seas, where they sit in the sky", { seas: REAL, k: 1.15, tycho: true }],
  ["R3", "<b>2C · Calmer</b>. Three broad seas, no small craters", { seas: CALM, k: 1.2 }],
  ["R4", "<b>2D · Craters with depth</b>. 2 with more craters, each catching the light", { seas: SEAS, dots: MORE, depth: true }],
  ["R5", "<b>2E · Full and bright</b>. 2 with no shadow at the right and more glow", { seas: SEAS, dots: DOTS, k: 1.2, full: true }],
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
  await h.waitForTimeout(300); await h.screenshot({ path: path.join(DIR, "moononly3-home.png") });
  const p = await b.newPage({ viewport: { width: 1340, height: 900 }, deviceScaleFactor: 2 });
  const tile = (f: string, s: number) => `<img src="${uri(f)}" style="width:${s}px;height:${s}px;border-radius:${s * .2237}px;display:block">`;
  await p.setContent(`<body style="margin:0;background:#0b0f14;padding:24px;font-family:-apple-system">
  <div style="color:#fff;font:800 22px -apple-system;margin-bottom:18px">2, the full moon with a face: round three</div>
  <div style="display:flex;gap:28px;align-items:flex-start">
    <div style="width:330px;flex:none"><img src="${uri("moononly3-home.png")}" style="width:330px;border-radius:24px;display:block"><div style="color:#e5e7eb;font:600 14px -apple-system;margin-top:10px">On the Simulator's home screen</div></div>
    <div style="display:grid;grid-template-columns:repeat(3,200px);gap:26px 28px">
    ${OPTS.map(([n, c]) => `<div>${tile(n + ".png", 200)}<div style="display:flex;gap:16px;align-items:center;margin-top:14px">${tile(n + ".png", 60)}${tile(n + ".png", 40)}${tile(n + ".png", 29)}</div><div style="color:#e5e7eb;font:500 14px/1.4 -apple-system;margin-top:10px">${c}</div></div>`).join("")}
    </div>
  </div></body>`);
  await p.waitForTimeout(300); await p.screenshot({ path: path.join(DIR, "moononly3-sheet.png"), fullPage: true });
  await b.close();
})();
