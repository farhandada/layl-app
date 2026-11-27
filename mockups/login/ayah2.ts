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
const d = (t: number) => `style="--d:${t.toFixed(2)}"`;
const words = (cls: string, start: number, step: number) =>
  WORDS.map((w, i) => `<span class="${cls}" ${d(start + i * step)}>${w}</span>`).join(" ");

// 1: where it is, bigger; written in a word at a time, once, then still.
const sky1 = (id: string) => `<div class="nsky"><div class="ayah lg"><span class="lab up" ${d(0.3)}>Today's ayah</span>
  <p class="ar" dir="rtl">${words("up", 0.6, 0.15)}</p><p class="mean up" ${d(2.8)}>${MEAN}</p><span class="ref up" ${d(3.2)}>Al-Kahf · 46</span></div>${scene(id)}</div>`;
// 2: set as a mushaf sets it; moonlight runs through the words once.
const sky2 = (id: string) => `<div class="nsky"><div class="ayah mushaf">
  <p class="ar up" dir="rtl" ${d(0.5)}><span class="gold pop" ${d(1.2)}>﴿</span> ${words("glint", 1.7, 0.1)} <span class="gold pop" ${d(1.35)}>۝٤٦ ﴾</span></p>
  <p class="mean up" ${d(3.1)}>${MEAN}</p><span class="ref gold up" ${d(3.5)}>Al-Kahf</span></div>${scene(id)}</div>`;
// 3: the Arabic alone, large, with room; the meaning is a tap away.
const sky3 = (id: string) => `<div class="nsky"><div class="ayah alone3">
  <div class="swap"><p class="ar out" dir="rtl">${words("up slow", 0.6, 0.2)}</p><p class="mean big3 in">${MEAN}</p></div>
  <span class="ref gold up" ${d(3.4)}>Al-Kahf · 46</span>
  <span class="tapper up" ${d(3.8)}>Meaning<i class="tap"></i></span></div>${scene(id)}</div>`;
// 4: a gold arch draws itself, then the ayah arrives inside it.
const sky4 = (id: string) => `<div class="nsky"><div class="ayah arch"><svg class="archline"><defs><linearGradient id="ag" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#e6c46a"/><stop offset="1" stop-color="#e6c46a" stop-opacity="0"/></linearGradient></defs><path pathLength="1" fill="none" stroke="url(#ag)" stroke-width="1.3"/></svg>
  <span class="lab gold up" ${d(1.6)}>Today's ayah</span>
  <p class="ar up" dir="rtl" ${d(1.9)}>${WORDS.join(" ")}</p><p class="mean up" ${d(2.6)}>${MEAN}</p><span class="ref up" ${d(3.0)}>Al-Kahf · 46</span></div>${scene(id)}</div>`;

const slots = `<div class="slots">${[0, 1, 2, 3].map((i) => `<i class="${i ? "" : "on"}"></i>`).join("")}<b></b>${"<i></i>".repeat(4)}</div>`;
const form = `<p class="brand">LAYL</p><h2>Enter your invite code</h2>${slots}
  <div class="link">Use a password</div><div class="foot">Invite only<s></s>Privacy Policy</div>`;
const phone = (top: string) =>
  `<div class="phone login"><div class="island"></div><div class="status"><span>9:41</span><span></span></div>${top}<div class="copy">${form}</div></div>`;
const opt = (n: string, title: string, why: string, body: string) =>
  `<div class="opt"><div class="num"><b>${n}</b><span>${title}</span></div><p class="why">${why}</p>${body}</div>`;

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

@keyframes up { from { opacity: 0; transform: translateY(7px); } }
@keyframes pop { from { opacity: 0; transform: scale(.6); } }
@keyframes glint { 50% { color: #fff; text-shadow: 0 0 14px rgba(209,250,229,.9); } }
@keyframes rise { from { transform: translateY(70px); } }
@keyframes tw { 0%, 100% { opacity: .15; } 50% { opacity: .95; } }
@keyframes draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes out { to { opacity: 0; } }
@keyframes in { from { opacity: 0; } }
@keyframes tapdot { 0% { opacity: 0; transform: scale(.5); } 40% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(1.2); } }
.up { animation: up .6s cubic-bezier(.16,1,.3,1) both; animation-delay: calc(var(--d) * 1s); }
.up.slow { animation-duration: .9s; }
.pop { animation: pop .5s cubic-bezier(.16,1,.3,1) both; animation-delay: calc(var(--d) * 1s); }
.glint { animation: glint .7s ease-in-out both; animation-delay: calc(var(--d) * 1s); }
.rise { animation: rise 1.8s cubic-bezier(.22,.61,.36,1) both; }
.tw { animation: tw 3s ease-in-out infinite; }
.archline path { stroke-dasharray: 1; animation: draw 1.7s cubic-bezier(.4,0,.2,1) .3s both; }
.out { animation: out .45s ease 6.2s both; }
.in { animation: in .5s ease 6.5s both; }
.tap { animation: tapdot .6s ease 5.8s both; }
</style>
<div class="part" id="part"><h1>Today's ayah<small>four ways, each one moving once and then still</small></h1>
<div class="row">
${opt("1", "Written in", "Bigger, where it is now. The words arrive one at a time, once, then the meaning. After that nothing moves.", phone(sky1("a")))}
${opt("2", "Mushaf gold", "Gold brackets and the ayah's number. Moonlight runs through the words once as it opens.", phone(sky2("b")))}
${opt("3", "Arabic alone", "Only the ayah, large, with room around it. Meaning is a tap: it takes the ayah's place.", phone(sky3("c")))}
${opt("4", "The arch", "A thin gold arch draws itself, then the ayah arrives inside it.", phone(sky4("e")))}
</div></div>
<script>
for (const svg of document.querySelectorAll(".archline")) {
  const { width: w, height: h } = svg.getBoundingClientRect();
  const r = 92, R = w * 0.66;
  svg.setAttribute("viewBox", "0 0 " + w + " " + h);
  svg.querySelector("path").setAttribute("d", "M0 " + h + "V" + r + "A" + R + " " + R + " 0 0 1 " + w / 2 + " 0A" + R + " " + R + " 0 0 1 " + w + " " + r + "V" + h);
  const g = svg.querySelector("linearGradient"); g.setAttribute("y2", h);
}
</script>`;
writeFileSync("mockups/login/ayah2.html", html);

(async () => {
  const { mkdirSync, rmSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const dir = process.argv[2];
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1900, height: 1200 }, deviceScaleFactor: 1.5 });
  p.on("pageerror", (e) => console.log("page error:", e.message));
  await p.goto(`file://${process.cwd()}/mockups/login/ayah2.html`);
  await p.waitForTimeout(600);
  await p.evaluate(() => document.fonts.ready);
  const clipped = await p.evaluate(() =>
    [...document.querySelectorAll(".phone *")]
      .filter((e) => e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && e.textContent!.trim())
      .map((e) => e.textContent),
  );
  console.log("clipped text:", clipped.join(" | ") || "none");
  console.log(await p.evaluate(() => JSON.stringify([...document.querySelectorAll(".phone")].map((ph) => Math.round(ph.querySelector(".scene")!.getBoundingClientRect().height)))));
  const at = (ms: number) => p.evaluate((t) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = t; } }, ms);
  const FPS = 25, SECONDS = 9.5;
  for (let f = 0; f < FPS * SECONDS; f++) {
    await at((f * 1000) / FPS);
    await p.locator("#part").screenshot({ path: `${dir}/f${String(f).padStart(4, "0")}.png` });
  }
  await at(5000);
  await p.locator("#part").screenshot({ path: "mockups/login/ayah2.png" });
  await at(7400);
  await p.locator("#part").screenshot({ path: `${dir}/late.png` });
  await b.close();
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${dir}/f%04d.png`, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "layl-signin-ayah-options.mp4"]);
  console.log("video written");
})();
