// npx tsx mockups/login/build.ts  →  mockups/login/ayah.html + login.png
// Sign-in screen options. The scene is the app's own (components/night-sky.tsx,
// lib/moon-water.ts), drawn still.
import { writeFileSync } from "node:fs";
import { webkit } from "playwright";
import { glade, wavePath } from "../../lib/moon-water";

const SCENE = { w: 390, h: 260 };
const MOON = { cx: 195, cy: 124, r: 64 };
const WATER = 158;
const CRATERS: [number, number, number][] = [
  [-0.42, -0.38, 0.17], [0.3, -0.55, 0.11], [0.05, -0.18, 0.08], [0.52, -0.12, 0.14],
  [-0.68, 0.05, 0.09], [-0.15, -0.7, 0.07], [0.7, -0.42, 0.06], [-0.3, 0.22, 0.12],
  [-0.05, -0.48, 0.05], [-0.55, -0.62, 0.05], [0.12, -0.85, 0.045], [-0.82, -0.25, 0.04],
];
const WAVES = [
  { top: WATER, amp: 2.5, len: 130, phase: 0.4, fill: "#13243a" },
  { top: WATER + 24, amp: 4, len: 170, phase: 1.8, fill: "#0f1e31" },
  { top: WATER + 50, amp: 6, len: 220, phase: 3.1, fill: "#0c1828" },
  { top: WATER + 74, amp: 7.5, len: 260, phase: 0.9, fill: "#0a1422" },
];
const GLADE = [glade(2, WATER + 4, WATER + 22, 96, 48, MOON.cx), glade(3, WATER + 28, WATER + 48, 64, 36, MOON.cx)];

function stars() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let out = "";
  let n = 0;
  while (n < 30) {
    const x = rnd() * 390, y = 8 + rnd() * 282, r = 0.5 + rnd() * 1.2;
    rnd(); rnd();
    if (Math.hypot(x - 195, y - 264) < 100) continue;
    out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" class="tw" style="animation-delay:-${(n*0.37%4).toFixed(2)}s;animation-duration:${(2.5+(n%5)*0.6).toFixed(1)}s"/>`;
    n++;
  }
  return out;
}

function moon(id: string) {
  const craters = CRATERS.map(([dx, dy, s]) => {
    const x = MOON.cx + dx * MOON.r, y = MOON.cy + dy * MOON.r, r = s * MOON.r;
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#86b8a1" opacity=".6"/><path d="M${x - r * 0.95} ${y + r * 0.3}A${r} ${r} 0 0 0 ${x + r * 0.3} ${y + r * 0.95}" fill="none" stroke="#fff" stroke-width="${Math.max(0.8, r * 0.22)}" stroke-linecap="round" opacity=".7"/>`;
  }).join("");
  const waves = WAVES.map((w, i) =>
    `<path d="${wavePath(w.top, w.amp, w.len, w.phase, SCENE.w, SCENE.h)}" fill="${w.fill}"/>` +
    (GLADE[i] ? `<g fill="#e8eef7" fill-opacity=".55" opacity=".35">${GLADE[i].map(([x, y, ww, h]) => `<rect x="${x}" y="${y}" width="${ww}" height="${h}" rx="${h / 2}"/>`).join("")}</g>` : ""),
  ).join("");
  return `<svg viewBox="0 0 ${SCENE.w} ${SCENE.h}" class="moon"><defs>
    <radialGradient id="g${id}" cx="50%" cy="50%" r="50%"><stop offset=".55" stop-color="#d1fae5" stop-opacity=".18"/><stop offset="1" stop-color="#d1fae5" stop-opacity="0"/></radialGradient>
    <radialGradient id="s${id}" cx="38%" cy="34%" r="75%"><stop offset="0" stop-color="#f0fdf6"/><stop offset="1" stop-color="#a7d9c2"/></radialGradient>
    <clipPath id="c${id}"><circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r}"/></clipPath>
    <linearGradient id="f${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080d13" stop-opacity="0"/><stop offset=".8" stop-color="#080d13"/></linearGradient></defs>
    <g class="rise"><circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r * 1.55}" fill="url(#g${id})" opacity=".85"/>
    <g clip-path="url(#c${id})"><circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r}" fill="url(#s${id})"/>${craters}</g></g>
    ${waves}<rect y="${SCENE.h - 72}" width="${SCENE.w}" height="76" fill="url(#f${id})"/></svg>`;
}

const WORDS = ["ٱلْمَالُ", "وَٱلْبَنُونَ", "زِينَةُ", "ٱلْحَيَوٰةِ", "ٱلدُّنْيَا", "وَٱلْبَٰقِيَٰتُ", "ٱلصَّٰلِحَٰتُ", "خَيْرٌ", "عِندَ", "رَبِّكَ", "ثَوَابًا", "وَخَيْرٌ", "أَمَلًا"];
const MEAN = "Wealth and children are [but] adornment of the worldly life. But the enduring good deeds are better to your Lord for reward and better for [one's] hope.";
const scene = (id: string) => `<div class="scene"><svg viewBox="0 0 390 400" preserveAspectRatio="xMidYMax slice" class="stars">${stars()}</svg>${moon(id)}</div>`;
const sky = (id: string, font: string) => `<div class="nsky"><div class="ayah mushaf lab-on"><span class="lab">Today's ayah</span>
  <p class="ar" dir="rtl"><span class="gold">﴿</span> ${WORDS.join(" ")} <span class="gold">۝٤٦ ﴾</span></p>
  <p class="mean ${font}">${MEAN}</p><span class="ref gold">Al-Kahf</span></div>${scene(id)}</div>`;
const slots = `<div class="slots">${[0, 1, 2, 3].map((i) => `<i class="${i ? "" : "on"}"></i>`).join("")}<b></b>${"<i></i>".repeat(4)}</div>`;
const form = `<p class="brand">LAYL</p><h2>Enter your invite code</h2>${slots}
  <div class="link">Use a password</div><div class="foot">Invite only<s></s>Privacy Policy</div>`;
const phone = (top: string) =>
  `<div class="phone login"><div class="island"></div><div class="status"><span>9:41</span><span></span></div>${top}<div class="copy">${form}</div></div>`;
const opt = (n: string, title: string, why: string, body: string, was = false) =>
  `<div class="opt${was ? " was" : ""}"><div class="num"><b>${n}</b><span>${title}</span></div><p class="why">${why}</p>${body}</div>`;
const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="../home/_shared.css"><link rel="stylesheet" href="../home/_part.css">
<style>
.opt .why { height: 62px; }
.gold { color: #e6c46a; }
.login { display: flex; flex-direction: column; }
.nsky { flex: 1; display: flex; flex-direction: column; min-height: 0; background: linear-gradient(180deg, #0c1e33 0%, #0a1524 55%, #080d13 100%); position: relative; }
.ayah { padding: 74px 24px 8px; text-align: center; display: flex; flex-direction: column; gap: 8px; align-items: center; position: relative; }
.ayah .lab { font-size: 11px; font-weight: 700; letter-spacing: .16em; color: var(--accent); text-transform: uppercase; }
.ayah .lab.gold, .ayah .ref.gold { color: #e6c46a; }
.ayah .ar { text-wrap: balance; font-size: 26px; line-height: 1.7; word-spacing: 5px; }
.ayah .ar span { display: inline-block; }
.ayah .mean { font-size: 14px; line-height: 1.45; color: #c0c9d3; max-width: 318px; }
.ayah .ref { font-size: 11.5px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); margin-top: 6px; }
.ayah.mushaf { padding-top: 84px; gap: 10px; }
.ayah.mushaf .ar { font-size: 27px; line-height: 1.75; }
.ayah.alone3 { padding-top: 104px; gap: 12px; }
.ayah.alone3 .ar { font-size: 32px; line-height: 1.75; word-spacing: 7px; }
.swap { position: relative; }
.swap .big3 { position: absolute; inset: 0; display: grid; place-items: center; font-size: 17px; line-height: 1.5; color: var(--text); max-width: none; padding: 0 6px; }
.tapper { position: relative; height: 34px; padding: 0 16px; border-radius: 17px; border: 1px solid rgba(255,255,255,.16); display: grid; place-items: center; font-size: 13px; font-weight: 600; margin-top: 6px; }
.tap { position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px; border-radius: 50%; background: rgba(255,255,255,.35); opacity: 0; }
.ayah.arch { margin: 62px 22px 0; padding: 62px 24px 14px; gap: 7px; }
.ayah.arch .ar { font-size: 23px; line-height: 1.7; }
.ayah.arch .mean { font-size: 13px; max-width: 280px; }
.archline { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.scene { flex: 1; position: relative; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; min-height: 0; }
.scene .stars { position: absolute; inset: 0; width: 100%; height: 100%; }
.scene .moon { position: relative; display: block; width: 100%; aspect-ratio: 390 / 260; flex: none; }
.copy { position: relative; margin-top: -40px; padding: 0 28px 30px; }
.brand { font-size: 15px; font-weight: 700; letter-spacing: .25em; color: var(--accent); }
.copy h2 { font-size: 27px; line-height: 1.1; font-weight: 800; letter-spacing: -0.03em; margin: 12px 0 20px; }
.slots { display: flex; align-items: center; justify-content: space-between; }
.slots i { width: 35px; height: 52px; border-radius: 12px; border: 1.5px solid var(--border); background: var(--surface); display: grid; place-items: center; }
.slots i.on { border-color: var(--accent); }
.slots i.on::after { content: ""; width: 2px; height: 22px; border-radius: 1px; background: var(--accent); }
.slots b { width: 12px; height: 2px; border-radius: 1px; background: #46525f; }
.link { height: 48px; display: grid; place-items: center; font-size: 15px; font-weight: 600; margin-top: 8px; }
.foot { height: 44px; display: flex; align-items: center; justify-content: center; gap: 9px; font-size: 12px; color: var(--muted); margin-top: 6px; }
.foot s { width: 3px; height: 3px; border-radius: 50%; background: #5a6673; }


.opt.was .num b { color: #8b96a3; font-size: 26px; }
.part .row { align-items: flex-end; }
.ayah.lab-on { padding-top: 70px; gap: 8px; }
.ayah .mean.f1 { font-family: ui-serif, "New York", serif; font-size: 15.5px; line-height: 1.45; }
.ayah .mean.f2 { font-family: "Iowan Old Style", serif; font-style: italic; font-size: 16px; line-height: 1.42; }
.ayah .mean.f3 { font-family: Baskerville, serif; font-size: 17px; line-height: 1.38; }
</style>
<div class="part" id="part"><h1>The meaning's font<small>mushaf gold, with Today's ayah back on top</small></h1>
<div class="row">
${opt("Now", "", "Geist, the app's own font, the same as every label and button.", phone(sky("a", "")), true)}
${opt("1", "New York", "Apple's own serif, upright. Clean and bookish; closest in feel to the rest of the app.", phone(sky("b", "f1")))}
${opt("2", "Iowan, italic", "A soft italic, the way a printed translation is often set beside the Arabic.", phone(sky("c", "f2")))}
${opt("3", "Baskerville", "A classic book face, finer and more formal. Set a size up because its letters run small.", phone(sky("e", "f3")))}
</div></div>`;
writeFileSync("mockups/login/font.html", html);
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1900, height: 1200 }, deviceScaleFactor: 2 });
  await p.goto(`file://${process.cwd()}/mockups/login/font.html`);
  await p.waitForTimeout(600);
  await p.evaluate(() => document.fonts.ready);
  console.log(await p.evaluate(() => JSON.stringify([...document.querySelectorAll(".phone")].map((ph) => Math.round(ph.querySelector(".scene")!.getBoundingClientRect().height)))));
  await p.locator("#part").screenshot({ path: "mockups/login/font.png" });
  await b.close();
})();
