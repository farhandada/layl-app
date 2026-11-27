// npx tsx mockups/login/build.ts  →  mockups/login/index.html + login.png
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
    out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" opacity=".7"/>`;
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
    <circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r * 1.55}" fill="url(#g${id})" opacity=".85"/>
    <g clip-path="url(#c${id})"><circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r}" fill="url(#s${id})"/>${craters}</g>
    ${waves}<rect y="${SCENE.h - 72}" width="${SCENE.w}" height="76" fill="url(#f${id})"/></svg>`;
}

const WORDS = ["ٱلْمَالُ", "وَٱلْبَنُونَ", "زِينَةُ", "ٱلْحَيَوٰةِ", "ٱلدُّنْيَا", "وَٱلْبَٰقِيَٰتُ", "ٱلصَّٰلِحَٰتُ", "خَيْرٌ", "عِندَ", "رَبِّكَ", "ثَوَابًا", "وَخَيْرٌ", "أَمَلًا"];
const sky = (id: string) => `
  <div class="nsky">
    <div class="ayah"><span class="lab">Today's ayah</span>
      <p class="ar" dir="rtl">${WORDS.map((w, i) => `<span class="${i === 4 ? "lit" : i < 4 ? "" : "dimw"}">${w}</span>`).join(" ")}</p>
      <p class="mean">Wealth and children are [but] adornment of the worldly life. But the enduring good deeds are better to your Lord for reward and better for [one's] hope. <span>· Al-Kahf 46</span></p></div>
    <div class="scene"><svg viewBox="0 0 390 400" preserveAspectRatio="xMidYMax slice" class="stars">${stars()}</svg>${moon(id)}</div>
  </div>`;

const slots = (typed: string) => {
  const cell = (i: number) => `<i class="${i === typed.length ? "on" : ""}">${typed[i] ?? ""}</i>`;
  return `<div class="slots">${[0, 1, 2, 3].map(cell).join("")}<b></b>${[4, 5, 6, 7].map(cell).join("")}</div>`;
};
const foot = `<div class="foot">Invite only<s></s>Privacy Policy</div>`;

const phone = (id: string, copy: string) =>
  `<div class="phone login"><div class="island"></div><div class="status"><span>9:41</span><span></span></div>${sky(id)}<div class="copy">${copy}</div></div>`;

const now = phone("n", `
  <p class="brand">LAYL</p><h1>Your reciters.<br>One place.</h1>
  <div class="field"><span>Password or code</span></div>
  <div class="btn off">Sign in</div><div class="foot">Privacy Policy</div>`);

const one = phone("a", `
  <p class="brand">LAYL</p><h1>Your reciters.<br>One place.</h1>
  <div class="field filled on"><small>Invite code</small><em>RBV2-KRDH</em><u>Hide</u></div>
  <div class="btn">Continue</div>${foot}`);

const two = phone("b", `
  <p class="brand">LAYL</p><h2>Enter your invite code</h2>
  ${slots("RBV2K")}
  <div class="link">Use a password</div>${foot}`);

const three = phone("c", `
  <p class="brand">LAYL</p><h1>Your reciters.<br>One place.</h1>
  <div class="btn">Enter invite code</div>
  <div class="link">Use a password</div>${foot}`);

const opt = (n: string, title: string, why: string, body: string, dim = false) =>
  `<div class="opt${dim ? " was" : ""}"><div class="num"><b>${n}</b><span>${title}</span></div><p class="why">${why}</p>${body}</div>`;

const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="../home/_shared.css"><link rel="stylesheet" href="../home/_part.css">
<style>
.opt.was .num b { color: #8b96a3; font-size: 26px; }
.opt .why { height: 62px; }
.part .row { align-items: flex-end; }
.login { display: flex; flex-direction: column; }
.nsky { flex: 1; display: flex; flex-direction: column; min-height: 0; background: linear-gradient(180deg, #0c1e33 0%, #0a1524 55%, #080d13 100%); }
.ayah { padding: 66px 24px 8px; text-align: center; display: flex; flex-direction: column; gap: 6px; align-items: center; }
.ayah .lab { font-size: 11px; font-weight: 700; letter-spacing: .16em; color: var(--accent); text-transform: uppercase; }
.ayah .ar { font-size: 20px; line-height: 1.65; word-spacing: 6px; }
.ayah .ar .lit { color: var(--accent); } .ayah .ar .dimw { color: rgba(244,244,245,.35); }
.ayah .mean { font-size: 12px; line-height: 1.375; color: #c0c9d3; max-width: 330px; }
.ayah .mean span { color: var(--muted); white-space: nowrap; }
.scene { flex: 1; position: relative; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; min-height: 0; }
.scene .stars { position: absolute; inset: 0; width: 100%; height: 100%; }
.scene .moon { position: relative; display: block; width: 100%; aspect-ratio: 390 / 260; flex: none; }
.copy { position: relative; margin-top: -40px; padding: 0 28px 30px; }
.brand { font-size: 15px; font-weight: 700; letter-spacing: .25em; color: var(--accent); }
.copy h1 { font-size: 44px; line-height: 1; font-weight: 900; letter-spacing: -0.04em; margin: 12px 0 28px; }
.copy h2 { font-size: 27px; line-height: 1.1; font-weight: 800; letter-spacing: -0.03em; margin: 12px 0 20px; }
.field { height: 60px; border-radius: 16px; border: 1.5px solid var(--border); background: var(--surface); display: flex; align-items: center; padding: 0 16px; font-size: 17px; color: var(--muted); position: relative; }
.field.on { border-color: var(--accent); }
.field.filled { flex-direction: column; align-items: flex-start; justify-content: center; gap: 1px; }
.field small { font-size: 12px; font-weight: 500; color: var(--muted); }
.field em { font-style: normal; font-size: 19px; font-weight: 700; letter-spacing: .14em; color: var(--text); }
.field u { position: absolute; right: 18px; top: 50%; transform: translateY(-50%); text-decoration: none; font-size: 14px; font-weight: 600; color: var(--text); }
.btn { height: 56px; border-radius: 28px; background: var(--accent); color: #000; font-size: 17px; font-weight: 700; display: grid; place-items: center; margin-top: 14px; }
.btn.off { opacity: .45; }
.slots { display: flex; align-items: center; justify-content: space-between; }
.slots i { width: 35px; height: 52px; border-radius: 12px; border: 1.5px solid var(--border); background: var(--surface); font-style: normal; font-size: 23px; font-weight: 700; display: grid; place-items: center; position: relative; }
.slots i.on { border-color: var(--accent); }
.slots i.on::after { content: ""; width: 2px; height: 22px; border-radius: 1px; background: var(--accent); }
.slots b { width: 12px; height: 2px; border-radius: 1px; background: #46525f; }
.link { height: 48px; display: grid; place-items: center; font-size: 15px; font-weight: 600; color: var(--text); margin-top: 8px; }
.foot { height: 44px; display: flex; align-items: center; justify-content: center; gap: 9px; font-size: 12px; color: var(--muted); margin-top: 6px; }
.foot s { width: 3px; height: 3px; border-radius: 50%; background: #5a6673; }
</style>
<div class="part" id="part"><h1>Sign in<small>what a tester sees with their code in hand</small></h1>
<div class="row">
${opt("Now", "", "One box for the owner's password and a tester's code. A code is typed as hidden dots.", now, true)}
${opt("1", "Same screen, the code shown", "Box says Invite code and shows the letters with the hyphen, as the invite wrote them. Hide still covers a password.", one)}
${opt("2", "Code boxes", "Eight boxes, the shape of the code. Signs in on the last letter, no button. Pasting the whole invite text works.", two)}
${opt("3", "Welcome first", "The scene, the line and one button. Tapping it brings up option 2's boxes over the keyboard.", three)}
</div></div>`;
writeFileSync("mockups/login/index.html", html);

(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1900, height: 1100 }, deviceScaleFactor: 2 });
  p.on("pageerror", (e) => console.log("page error:", e.message));
  await p.goto(`file://${process.cwd()}/mockups/login/index.html`);
  await p.waitForTimeout(600);
  await p.evaluate(() => document.fonts.ready);
  const clipped = await p.evaluate(() =>
    [...document.querySelectorAll(".phone *")]
      .filter((e) => e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && e.textContent!.trim())
      .map((e) => e.textContent),
  );
  console.log("clipped text:", clipped.join(" | ") || "none");
  // The ayah must clear the moon's glow, and the copy must end inside the phone.
  const gaps = await p.evaluate(() =>
    [...document.querySelectorAll(".phone")].map((ph) => ({
      skyAboveMoon: Math.round(ph.querySelector(".moon")!.getBoundingClientRect().top - ph.querySelector(".ayah")!.getBoundingClientRect().bottom),
      copyBottom: Math.round(ph.getBoundingClientRect().bottom - ph.querySelector(".copy")!.getBoundingClientRect().bottom),
    })),
  );
  console.log(JSON.stringify(gaps));
  await p.locator("#part").screenshot({ path: "mockups/login/login.png" });
  await b.close();
})();
