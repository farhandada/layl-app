/** A circle finishing the Qur'an together, Dec 21 2026: `npx tsx mockups/circle-quran/make.tsx`. Now + three. */
import React from "react";
import { writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { webkit } from "playwright";
import StreakMoon from "../../components/streak-moon";
(globalThis as unknown as { React: typeof React }).React = React;

const DIR = `${process.cwd()}/mockups/circle-quran`;
const moon = (fraction: number, size: number, glow: number) => renderToStaticMarkup(<StreakMoon fraction={fraction} size={size} glow={glow} />);
type P = { n: string; me?: boolean; c: string; l: string; today: number; done: number[]; on: number[] };
const PEOPLE: P[] = [
  { n: "You", me: true, c: "green", l: "ف", today: 12, done: [1, 2, 3], on: [4] },
  { n: "Amina", c: "rose", l: "ع", today: 0, done: [5, 6, 30], on: [7] },
  { n: "Bilal", c: "skyc", l: "ب", today: 62, done: [15, 16, 29], on: [17, 18] },
  { n: "Maryam", c: "sand", l: "م", today: 0, done: [20, 21, 28], on: [22, 23] },
  { n: "Yusuf", c: "gold", l: "ي", today: 6, done: [10, 11], on: [12] },
];
const DONE = PEOPLE.flatMap((p) => p.done).length;
const OPEN = 30 - DONE - PEOPLE.flatMap((p) => p.on).length;

const icon = (d: string, s = 18, w = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const BACK = '<path d="m15 18-6-6 6-6"/>', NEXT = '<path d="m9 18 6-6-6-6"/>', TICK = '<path d="M20 6 9 17l-5-5"/>', PEN = '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>';
const INV = '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>';
const av = (p: P, s = 42) => `<span class="av ${p.c}" style="width:${s}px;height:${s}px;font-size:${Math.round(s * 0.52)}px">${p.l}</span>`;
const dust = [[12, 18], [72, 9], [36, 43], [88, 34], [25, 52], [60, 47], [8, 70], [93, 62], [79, 76], [55, 66]].map(([x, y]) => `<i style="left:${x}%;top:${y}%"></i>`).join("");
const head = (tabs: string[], on: number, small: boolean) => `<div class="dust">${dust}</div>
  ${small ? `<div class="corner">${moon(1, 66, 0.6)}</div>` : ""}
  <div class="bar"><span class="back">${icon(BACK, 22)}</span><span class="invite">${icon(INV, 17)}Invite</span></div>
  <div class="title"><h1>Family ${icon(PEN, 17)}</h1><div class="sw">${tabs.map((t, i) => `<b class="${i === on ? "on" : ""}">${t}</b>`).join("")}</div></div>`;
const THREE = ["Today", "This week", "Qur’an"];
const phone = (inner: string) => `<div class="phone"><div class="island"></div><div class="clock">9:41</div><div class="bat"></div><div class="scroll">${inner}</div><div class="home-ind"></div></div>`;

const star = (x: number, y: number, k: "lead" | "me" | "lit" | "dark", t: string, m = "") => {
  const f = { lead: "#e8c26a", me: "#34d399", lit: "#fff", dark: "#97a3b0" }[k];
  const g = { lead: "0 0 22px 8px rgba(232,194,106,.55)", me: "0 0 16px 6px rgba(52,211,153,.5)", lit: "0 0 12px 4px rgba(255,255,255,.5)", dark: "none" }[k];
  const s = k === "lead" ? 14 : k === "dark" ? 5 : 9, o = k === "dark" ? 0.5 : 1;
  return `<span class="star" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;background:${f};box-shadow:${g};opacity:${o}"></span><span class="slabel" style="left:${x}px;top:${y + 11}px;opacity:${o}">${t}${m ? `<em>${m}</em>` : ""}</span>`;
};
const board = (tabs: string[]) => {
  const ranked = [...PEOPLE].sort((a, b) => b.today - a.today);
  const val = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}<u>h</u> ${m % 60}<u>m</u>` : `${m}<u>m</u>`);
  return `<div class="sky" style="height:470px">${head(tabs, 0, true)}
    <div class="goal" style="top:302px"><span>YOUR 15 MIN GOAL</span></div>
    ${star(222, 238, "lead", "Bilal", "1h 2m")}${star(92, 316, "me", "You", "12m")}${star(304, 336, "lit", "Yusuf", "6m")}${star(52, 392, "dark", "Maryam")}${star(156, 392, "dark", "Amina")}
    <div class="water"></div></div>
    <ol>${ranked.map((p, i) => `<li class="${p.me ? "me" : ""}"><span class="rk ${i ? "" : "g"}">${i > 2 ? 4 : i + 1}</span>${av(p)}<span class="nm">${p.n}${p.today > 60 ? `<span class="tick">${icon(TICK, 12, 3.2)}</span>` : ""}</span><span class="val">${val(p.today)}</span></li>`).join("")}</ol>`;
};
const juz = (n: number[]) => `Juz ${n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : n[0]}`;
const open = `<div class="open"><span><b>${OPEN} juz open</b></span><span class="take">Take a juz</span></div>`;

/** 1: a third word on the switch; the moon is the thirty juz. */
const one = `<div class="sky" style="height:432px">${head(THREE, 2, false)}
    <div class="big">${moon(DONE / 30, 168, 0)}</div><div class="count"><b>${DONE}</b> of 30 juz</div><div class="water"></div></div>
  ${open}<ol>${PEOPLE.map((p) => `<li class="${p.me ? "me" : ""}">${av(p)}<span class="nm col2">${p.n}<small>${juz(p.on)}</small></span><span class="val">${p.done.length}<u> done</u></span></li>`).join("")}</ol>`;

/** 2: the same word; the thirty themselves, a face on each one taken. */
const grid = (people: P[], lit = 0) => Array.from({ length: 30 }, (_, i) => i + 1).map((n) => {
  const p = people.find((x) => x.done.includes(n) || x.on.includes(n));
  const done = !!p?.done.includes(n);
  return `<span class="tile ${done ? "done" : p ? "on" : "free"} ${n === lit ? "lit" : ""}"><b>${n}</b>${p ? av(p, 24) : ""}${done ? `<span class="tick t">${icon(TICK, 9, 3.6)}</span>` : ""}</span>`;
}).join("");
const all = (people: P[], done: number, right: string, foot: string, lit = 0) => `<div class="sky short" style="height:214px">${head(THREE, 2, true)}</div>
  <div class="sum"><span><b>${done}</b> of 30 juz</span><span class="mut">${right}</span></div>
  <div class="tiles">${grid(people, lit)}</div>${foot}`;
const mine = `<div class="yours"><span class="nm col2">Juz 4<small>Aal-E-Imran 93 to An-Nisa 23</small></span><span class="take">Listen</span></div>`;
const two = all(PEOPLE, DONE, `${OPEN} open`, mine);
const sheet = (body: string) => `<div class="dim"></div><div class="sheet"><i class="grab"></i>${body}</div>`;
const CHECK = '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', UNDO = '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>', MIC = '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>';
const line = (i: string, t: string, v = "") => `<div class="srow">${icon(i, 20)}<span>${t}</span>${v ? `<em>${v}</em>${icon(NEXT, 17)}` : ""}</div>`;
const EVERY = [1, 2, 3, 4, 8, 24], REST: Record<string, number[]> = { You: EVERY, Amina: [5, 6, 7, 9, 13, 30], Bilal: [15, 16, 17, 18, 25, 29], Maryam: [20, 21, 22, 23, 27, 28], Yusuf: [10, 11, 12, 14, 19, 26] };
const full = PEOPLE.map((p) => ({ ...p, done: REST[p.n], on: [] }));
const flow: [string, string, string, string][] = [
  ["First day", "", "Nothing taken yet. Tap any juz.", all(PEOPLE.map((p) => ({ ...p, done: [], on: [] })), 0, "30 open", "")],
  ["Taking one", "", "Tap an open juz. It’s yours for the circle to see.", all(PEOPLE, DONE, `${OPEN} open`, mine, 8) + sheet(`<h3>Juz 8</h3><p>Al-An’am 111 to Al-A’raf 87</p><span class="wide">Take juz 8</span>`)],
  ["Yours", "", "Tap your own. Listened to the end, it ticks itself. Or tick it.", two + sheet(`<h3>Juz 4</h3><p>Aal-E-Imran 93 to An-Nisa 23</p><div class="line"><i style="width:62%"></i></div><p class="left">24 min left</p><span class="wide">Listen</span>${line(MIC, "Reciter", "Hassan Saleh")}${line(CHECK, "Mark as done")}${line(UNDO, "Give it back")}`)],
  ["Last day", "", "All 30 done. It stays until someone starts again.", all(full, 30, "Finished 6 March", `<div class="yours"><span class="nm">Start again</span><span class="mut">${icon(NEXT, 18)}</span></div>`)],
];

/** 3: no new word; a section under today's board, a line of numbers each. */
const nums = (p: P) => [...p.done.map((n) => [n, 1] as const), ...p.on.map((n) => [n, 0] as const)].sort((a, b) => a[0] - b[0]).map(([n, d]) => `<i class="${d ? "d" : ""}">${n}</i>`).join("");
const three = `<div style="margin-top:-428px">${board(["Today", "This week"])}</div>
  <div class="sec"><h2>Qur’an <span>${DONE} of 30 juz</span></h2><div class="line"><i style="width:${(DONE / 30) * 100}%"></i></div></div>
  <ol>${PEOPLE.map((p) => `<li class="slim">${av(p, 32)}<span class="nm">${p.n}</span><span class="nums">${nums(p)}</span></li>`).join("")}</ol>${open}`;

const cols: [string, string, string, string][] = [
  ["Now", "", "The board as it is.", board(["Today", "This week"])],
  ["1", "The moon fills", "A third tab. One moon for the circle, full at 30. Under it, who’s on which juz.", one],
  ["2", "All 30", "A third tab. Every juz with the face of whoever took it, a tick once it’s done.", two],
  ["3", "Under today", "No new tab. Scroll past today’s list: each person’s juz, green once done.", three],
];
const css = `
@font-face{font-family:Amiri;src:url(../circles-video/amiri.woff2)}@font-face{font-family:Geist;src:url(../circles-video/geist.woff2);font-weight:100 900}
:root{--bg:#080d13;--surface:#0f161e;--s2:#161f2a;--border:#202b37;--text:#f4f4f5;--muted:#97a3b0;--accent:#34d399;--gold:#e8c26a;--sub:#b7c2cf}
*{box-sizing:border-box;margin:0;padding:0}body{background:#03060a;color:var(--text);font-family:Geist,system-ui;padding:36px 32px 40px;width:1772px;-webkit-font-smoothing:antialiased}
.grid{display:flex;gap:36px}.col{width:400px}.label b{font-size:24px}.label b small{font-size:18px;margin-left:10px;font-weight:600}.label span{display:block;font-size:15px;line-height:1.45;color:var(--muted);margin:6px 0 16px;min-height:44px}
.phone{width:400px;height:852px;border-radius:56px;background:var(--bg);border:5px solid #1a1f26;overflow:hidden;position:relative}
.island{position:absolute;top:11px;left:50%;transform:translateX(-50%);width:122px;height:35px;border-radius:20px;background:#000;z-index:50}.clock{position:absolute;top:18px;left:46px;font-size:16px;font-weight:600;z-index:50}
.bat{position:absolute;top:21px;right:40px;width:25px;height:12px;border-radius:4px;border:1.5px solid #cfd6dd;z-index:50}.bat:after{content:"";position:absolute;inset:1.5px 5px 1.5px 1.5px;background:#cfd6dd;border-radius:1.5px}
.home-ind{position:absolute;bottom:8px;left:50%;transform:translateX(-50%);width:134px;height:5px;border-radius:3px;background:#e5e7eb;z-index:30}.scroll{position:absolute;inset:0;overflow:hidden}
.sky{position:relative;overflow:hidden;background:linear-gradient(#060b19,#0b1630 70%,#0e1d3a);padding-top:56px}.sky.short{background:linear-gradient(#060b19,#0b1630 55%,#080d13)}.dust i{position:absolute;width:1.5px;height:1.5px;border-radius:50%;background:#fff;opacity:.5}
.corner{position:absolute;top:108px;right:20px}.bar{position:relative;display:flex;justify-content:space-between;padding:4px 16px 0}.back,.invite{height:44px;border-radius:99px;background:rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center}.back{width:44px}.invite{padding:0 16px;gap:6px;font-size:14px;font-weight:600}
.title{position:relative;padding:12px 20px 0}.title h1{height:48px;font-size:28px;font-weight:800;letter-spacing:-.02em;display:flex;align-items:center;gap:8px}.title h1 svg{color:var(--sub)}
.sw{display:flex;gap:20px;height:44px;align-items:center}.sw b{font-size:15px;font-weight:600;color:var(--muted);position:relative;padding:6px 0}.sw b.on{color:var(--text)}.sw b.on:after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:2px;background:var(--accent)}
.goal{position:absolute;left:20px;right:20px;border-top:1px dashed rgba(52,211,153,.45)}.goal span{position:absolute;top:-22px;left:0;font-size:11px;font-weight:700;letter-spacing:.08em;color:var(--accent)}
.star{position:absolute;border-radius:50%;transform:translate(-50%,-50%)}.slabel{position:absolute;transform:translateX(-50%);font-size:12px;font-weight:700;white-space:nowrap}.slabel em{font-style:normal;font-weight:600;color:var(--sub);margin-left:4px}
.water{position:absolute;left:0;right:0;bottom:0;height:46px;background:linear-gradient(#0d2040,#080d13);border-top:1px solid rgba(160,190,230,.25)}
ol{list-style:none;padding:0 20px}li{height:64px;display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--border)}li:last-child{border:0}li.me{margin:0 -20px;padding:0 20px;background:rgba(52,211,153,.07)}li.slim{height:54px}
.rk{width:20px;text-align:center;font-size:15px;font-weight:800;color:var(--muted)}.rk.g{color:var(--gold)}
.av{border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:Amiri;line-height:1;padding-bottom:.18em;flex:none}.gold{background:#2a2010;color:#e6c46a}.skyc{background:#10233a;color:#7cc4f5}.green{background:#0c2a20;color:#34d399}.sand{background:#2a241a;color:#d9c7a3}.rose{background:#2c1620;color:#e79ab0}
.nm{flex:1;display:flex;align-items:center;gap:6px;font-size:16px;font-weight:600}.nm.col2{flex-direction:column;align-items:flex-start;gap:2px}.nm small{font-size:13px;font-weight:500;color:var(--muted)}
.tick{width:17px;height:17px;border-radius:50%;background:var(--accent);color:#000;display:flex;align-items:center;justify-content:center}.val{font-size:17px;font-weight:800;font-variant-numeric:tabular-nums}.val u{text-decoration:none;font-size:12px;font-weight:600;color:var(--muted)}
.big{position:absolute;top:208px;left:50%;transform:translateX(-50%);height:168px}.count{position:absolute;top:392px;left:0;right:0;text-align:center;font-size:15px;color:var(--sub);z-index:2}.count b{font-size:22px;color:var(--text);font-weight:800}
ol+.open{border:0;border-top:1px solid var(--border)}.open,.yours{display:flex;align-items:center;justify-content:space-between;height:64px;padding:0 20px;border-bottom:1px solid var(--border);font-size:16px}.open b{font-weight:600}.take{height:36px;padding:0 16px;border-radius:99px;background:var(--accent);color:#000;font-size:14px;font-weight:700;display:flex;align-items:center}
.sum{display:flex;justify-content:space-between;align-items:baseline;padding:14px 20px 14px;font-size:15px;color:var(--sub)}.sum b{font-size:22px;color:var(--text);font-weight:800}.mut{color:var(--muted)}
.tiles{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;padding:0 20px}.tile{position:relative;height:66px;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;background:var(--surface)}.tile.done,.tile.on{align-items:flex-start;justify-content:flex-start;padding:7px 9px}.tile .av{position:absolute;right:7px;bottom:7px}.tile.done .av.green{background:#17513c}.tile b{font-size:15px;line-height:1.1;font-weight:700;font-variant-numeric:tabular-nums}.tile.done{background:#0c2a20}.tile.free{background:none;box-shadow:inset 0 0 0 1px var(--border)}.tile.free b{color:var(--muted);font-size:17px}.tick.t{position:absolute;left:9px;bottom:9px;width:14px;height:14px}
.yours{border:0;border-top:1px solid var(--border);margin-top:14px;height:68px}
.tile.lit{box-shadow:inset 0 0 0 2px var(--accent)}.dim{position:absolute;inset:0;background:rgba(0,0,0,.65);z-index:20}.sheet{position:absolute;left:0;right:0;bottom:0;background:var(--surface);border-top:1px solid var(--border);border-radius:16px 16px 0 0;padding:12px 20px 38px;z-index:25}.grab{display:block;width:36px;height:4px;border-radius:2px;background:var(--border);margin:0 auto 18px}.sheet h3{font-size:24px;font-weight:800;letter-spacing:-.02em}.sheet p{font-size:15px;color:var(--muted);margin-top:4px}.sheet p.left{font-size:13px;margin-top:8px}.sheet .line{margin-top:18px}.wide{display:flex;height:48px;border-radius:99px;background:var(--accent);color:#000;font-size:15px;font-weight:700;align-items:center;justify-content:center;margin:20px 0 8px}.srow{display:flex;align-items:center;gap:12px;height:52px;font-size:16px;border-top:1px solid var(--border)}.wide+.srow{border:0}.srow svg{color:var(--muted)}.srow span{flex:1}.srow em{font-style:normal;font-size:15px;color:var(--muted)}
.sec{padding:26px 20px 8px}.sec h2{font-size:18px;font-weight:700;display:flex;justify-content:space-between;align-items:baseline}.sec h2 span{font-size:14px;font-weight:600;color:var(--muted)}.line{height:4px;border-radius:2px;background:var(--s2);margin-top:12px}.line i{display:block;height:100%;border-radius:2px;background:var(--accent)}
.nums{display:flex;gap:14px;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--muted)}.nums i{font-style:normal}.nums i.d{color:var(--accent)}`;
const html = (list: typeof cols) => `<!doctype html><meta charset="utf-8"><title>Layl: the Qur'an in a circle</title><style>${css}</style><div class="grid">${list.map(([n, t, d, h]) => `<div class="col"><div class="label"><b>${n}${t ? `<small>${t}</small>` : ""}</b><span>${d}</span></div>${phone(h)}</div>`).join("")}</div>`;
void (async () => {
  const b = await webkit.launch();
  for (const [name, list] of [["options", cols], ["flow", flow]] as const) {
    writeFileSync(`${DIR}/${name}.html`, html(list));
    const page = await b.newPage({ viewport: { width: 1772, height: 900 }, deviceScaleFactor: 2 });
    await page.goto(`file://${DIR}/${name}.html`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: true });
  }
  await b.close();
})();
