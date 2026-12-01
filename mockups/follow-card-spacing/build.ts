/**
 * Mock-ups: the player's Follow along card, spaced four ways (Nov 30 2026).
 * The owner: the ayat in the card are too close, overlapping. Each option is
 * drawn with a short ayah (Ar-Rahman 5) and a long one (Al-Baqarah 10).
 *   npx tsx mockups/follow-card-spacing/build.ts
 */
import { writeFileSync } from "node:fs";
import { webkit } from "playwright";

const DIR = `${process.cwd()}/mockups/follow-card-spacing`;
type A = { n: string; ar: string; en: string };
const short = {
  label: "Ar-Rahman 5",
  prev: { n: "٤", ar: "عَلَّمَهُ ٱلْبَيَانَ", en: "[And] taught him eloquence." },
  cur: { n: "٥", ar: "ٱلشَّمْسُ وَٱلْقَمَرُ بِحُسْبَانٍ", en: "The sun and the moon [move] by precise calculation," },
  next: { n: "٦", ar: "وَٱلنَّجْمُ وَٱلشَّجَرُ يَسْجُدَانِ", en: "And the stars and trees prostrate." },
};
const long = {
  label: "Al-Baqarah 10",
  prev: { n: "٩", ar: "يُخَٰدِعُونَ ٱللَّهَ وَٱلَّذِينَ ءَامَنُوا۟ وَمَا يَخْدَعُونَ إِلَّآ أَنفُسَهُمْ وَمَا يَشْعُرُونَ", en: "" },
  cur: { n: "١٠", ar: "فِى قُلُوبِهِم مَّرَضٌ فَزَادَهُمُ ٱللَّهُ مَرَضًا وَلَهُمْ عَذَابٌ أَلِيمٌۢ بِمَا كَانُوا۟ يَكْذِبُونَ", en: "In their hearts is disease, so Allah has increased their disease; and for them is a painful punishment because they [habitually] used to lie." },
  next: { n: "١١", ar: "وَإِذَا قِيلَ لَهُمْ لَا تُفْسِدُوا۟ فِى ٱلْأَرْضِ قَالُوٓا۟ إِنَّمَا نَحْنُ مُصْلِحُونَ", en: "" },
};
type S = typeof short;

const head = (label: string) =>
  `<div class="h"><b>Follow along</b><span class="r">${label}</span><span class="x"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></span></div>`;

/** Now: as built. One 24px line of the ayah before, the lit ayah and its meaning, the next, no space between. */
function now(s: S) {
  return `<div class="card">${head(s.label)}
    <div class="win" style="height:196px"><div class="col" data-anchor="46">
      <p class="ar dimp">${s.prev.ar}</p>
      <div data-cur><p class="ar lit">${s.cur.ar}</p><p class="en">${s.cur.en}</p></div>
      <p class="ar dimn">${s.next.ar}</p>
    </div></div></div>`;
}

/** 1: the same roll, with room. A gap between ayat, taller Arabic lines, neighbours fainter. */
function room(s: S) {
  return `<div class="card">${head(s.label)}
    <div class="win" style="height:236px"><div class="col roomy" data-anchor="58">
      <p class="ar dimp">${s.prev.ar}</p>
      <div data-cur><p class="ar lit">${s.cur.ar}</p><p class="en">${s.cur.en}</p></div>
      <p class="ar dimn">${s.next.ar}</p>
    </div></div></div>`;
}

/** 2: one ayah. Only the one being recited and its meaning; the next fades in over it. */
function one(s: S) {
  return `<div class="card">${head(s.label)}
    <div class="solo">
      <p class="ar lit">${s.cur.ar}</p>
      <p class="en">${s.cur.en}</p>
    </div></div>`;
}

/** 3: the ayah, then a line for what comes next, apart under a hairline. */
function next(s: S) {
  return `<div class="card">${head(s.label)}
    <div class="solo">
      <p class="ar lit">${s.cur.ar}</p>
      <p class="en">${s.cur.en}</p>
    </div>
    <div class="nx"><span class="k">Next</span><p class="ar one">${s.next.ar}</p></div>
  </div>`;
}

const phone = (card: string) => `
  <div class="phone"><div class="island"></div>
    <div class="status"><span>11:05</span><span>􀙇 􀛨</span></div>
    <div class="player">
      <div class="seek"><i></i><b></b></div>
      <div class="times"><span>0:17</span><span>-7:02</span></div>
      <div class="ctl">
        <span class="sm">⤨</span><span class="sk">⏮</span><span class="play">❚❚</span><span class="sk">⏭</span><span class="sm">⟳</span>
      </div>
      <div class="util"><span>☾&nbsp;&nbsp;Sleep timer</span><span>≡</span></div>
      ${card}
    </div>
    <div class="homebar"></div>
  </div>`;

const cols: [string, string, (s: S) => string][] = [
  ["Now", "as built: no space between ayat", now],
  ["1 · More room", "same roll, a gap between ayat", room],
  ["2 · One ayah", "only the ayah being recited", one],
  ["3 · Ayah, then next", "the next one on its own line below", next],
];

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family:"Amiri"; src:url(amiri-arabic.woff2) format("woff2"); }
@font-face { font-family:"Geist"; src:url(geist.woff2) format("woff2"); font-weight:100 900; }
* { box-sizing:border-box; margin:0; padding:0; }
body { background:#03060a; color:#f4f4f5; font-family:"Geist",system-ui,sans-serif; }
#board { padding:30px 24px 40px; width:1840px; }
.row { display:flex; gap:30px; justify-content:center; margin-top:18px; }
.colh { width:422px; text-align:center; font-size:22px; font-weight:700; }
.colh span { display:block; color:#97a3b0; font-weight:500; font-size:15px; margin-top:4px; }
.rowlabel { color:#97a3b0; font-size:15px; margin:26px 0 0 8px; }
.phone { width:422px; height:640px; border-radius:58px 58px 0 0; border:10px solid #1a1f26; border-bottom:0; background:#080d13; overflow:hidden; position:relative; }
.phone { border-radius:0 0 58px 58px; border-top:0; border-bottom:10px solid #1a1f26; height:650px; }
.island,.status { display:none; }
.homebar { position:absolute; bottom:8px; left:50%; transform:translateX(-50%); width:136px; height:5px; border-radius:3px; background:#f4f4f5; }
.player { padding:26px 24px 0; }
.seek { height:4px; border-radius:2px; background:#26313d; position:relative; }
.seek i { position:absolute; left:0; top:0; bottom:0; width:6%; background:#34d399; border-radius:2px; }
.seek b { position:absolute; left:6%; top:50%; width:14px; height:14px; margin:-7px 0 0 -7px; border-radius:50%; background:#f4f4f5; }
.times { display:flex; justify-content:space-between; font-size:12px; color:#97a3b0; margin-top:12px; }
.ctl { display:flex; justify-content:space-between; align-items:center; margin-top:16px; font-size:26px; }
.ctl .sm { color:#97a3b0; font-size:22px; width:44px; text-align:center; }
.play { width:64px; height:64px; border-radius:50%; background:#f4f4f5; color:#080d13; display:grid; place-items:center; font-size:20px; font-weight:800; }
.util { display:flex; justify-content:space-between; color:#97a3b0; font-size:14px; margin-top:18px; height:30px; align-items:center; }
.card { margin-top:22px; border-radius:20px; padding:14px 18px 12px; background:linear-gradient(165deg,#0d3a2c 0%,#0a2a21 55%,#0b1d19 100%); }
.h { display:flex; align-items:center; height:30px; gap:8px; font-size:13px; letter-spacing:.02em; }
.h .r { margin-left:auto; font-size:12px; color:rgba(244,244,245,.6); }
.h .x { width:30px; height:30px; border-radius:50%; background:rgba(0,0,0,.25); display:grid; place-items:center; margin-right:-6px; }
.h .x svg { width:14px; height:14px; }
.win { margin-top:4px; overflow:hidden; position:relative; -webkit-mask-image:linear-gradient(transparent 0,#000 22%,#000 74%,transparent 100%); }
.col { position:absolute; left:0; right:0; text-align:center; }
.ar { font-family:"Amiri",serif; direction:rtl; font-size:24px; line-height:1.75; text-align:center; }
.lit { color:#f4f4f5; }
.dimp { color:rgba(244,244,245,.28); }
.dimn { color:rgba(244,244,245,.38); }
.en { font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif; font-style:italic; font-size:15px; line-height:1.375; color:rgba(244,244,245,.72); padding:0 4px 10px; text-align:center; }
/* 1 */
.roomy .ar { line-height:2.05; }
.roomy .dimp { color:rgba(244,244,245,.2); margin-bottom:20px; }
.roomy .dimn { color:rgba(244,244,245,.26); margin-top:20px; }
.roomy .en { padding:6px 4px 0; }
/* 2, 3 */
.solo { padding:12px 0 6px; }
.solo .ar { font-size:25px; line-height:2.05; }
.solo .en { padding:8px 6px 4px; }
.mk { color:#34d399; margin-inline-start:.2em; }
.clamp { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.nx { display:flex; align-items:center; gap:12px; margin-top:10px; padding-top:12px; border-top:1px solid rgba(244,244,245,.1); }
.nx .k { font-size:12px; font-weight:600; color:rgba(244,244,245,.5); flex-shrink:0; }
.nx .one { flex:1; min-width:0; font-size:19px; line-height:1.6; color:rgba(244,244,245,.42); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-align:right; }
</style></head><body><div id="board">
<div class="row">${cols.map(([t, sub]) => `<div class="colh">${t}<span>${sub}</span></div>`).join("")}</div>
<div class="rowlabel">A short ayah: Ar-Rahman 5</div>
<div class="row">${cols.map(([, , f]) => phone(f(short))).join("")}</div>
<div class="rowlabel">A long ayah: Al-Baqarah 10</div>
<div class="row">${cols.map(([, , f]) => phone(f(long))).join("")}</div>
</div>
<script>
// The rolling cards rest with the lit ayah's top at the anchor, as the app does.
document.fonts.ready.then(() => {
  for (const col of document.querySelectorAll(".col")) {
    const cur = col.querySelector("[data-cur]");
    col.style.top = (Number(col.dataset.anchor) - cur.offsetTop) + "px";
  }
  document.body.dataset.ready = "1";
});
</script></body></html>`;

writeFileSync(`${DIR}/index.html`, html);
(async () => {
  const b = await webkit.launch();
  const p = await b.newPage({ viewport: { width: 1840, height: 1000 }, deviceScaleFactor: 2 });
  await p.goto(`file://${DIR}/index.html`);
  await p.waitForSelector("body[data-ready]");
  await p.waitForTimeout(400);
  await p.locator("#board").screenshot({ path: `${DIR}/options.png` });
  await b.close();
})();
