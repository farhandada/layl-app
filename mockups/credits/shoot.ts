// Credits (3), open at the moment (4) and "Is this yours?" (8), drawn over the
// real app: the real player, the real ⋮ sheet's chrome, real source details
// (channel names and dates fetched with yt-dlp on Dec 10 2026).
import { readFileSync } from "node:fs";
import type { Page } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";

const OUT = __dirname;
const B = "http://localhost:3000";
const QAF = "cmx8g08p20000oqu3qt8jpdkq"; // Hassan Saleh, Qaf, from his YouTube channel
const HASSAN = "cmx88m4to0000fpu3szf96t9c";
const R2 = "https://pub-6c87940e13404e2c8fd0ed034c6eb2f2.r2.dev/reciters";

const svg = (body: string, size = 18, fill = false) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill ? "currentColor" : "none"}" stroke="${fill ? "none" : "currentColor"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const I = {
  info: svg(`<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>`),
  chev: svg(`<path d="m9 18 6-6-6-6"/>`, 18),
  check: svg(`<path d="M20 6 9 17l-5-5"/>`, 16),
  out: svg(`<path d="M7 7h10v10"/><path d="M7 17 17 7"/>`, 18),
  flagRow: svg(`<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>`, 18),
  bigCheck: svg(`<path d="M20 6 9 17l-5-5"/>`, 28),
  globe: svg(`<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>`, 22),
  phone: svg(`<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>`, 22),
  flag: svg(`<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>`, 16),
  yt: `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1c.4-1.6.5-4.8.5-4.8s0-3.2-.5-4.8zM9.8 15V9l5.7 3-5.7 3z"/></svg>`,
  ytSmall: `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1c.4-1.6.5-4.8.5-4.8s0-3.2-.5-4.8zM9.8 15V9l5.7 3-5.7 3z"/></svg>`,
  ig: svg(`<rect width="20" height="20" x="2" y="2" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.6" cy="6.4" r=".6" fill="currentColor"/>`, 22),
};

// The iPhone's clock and Dynamic Island, so nothing is judged without them.
const island = `<style>nextjs-portal{display:none!important}.pt-safe{padding-top:50px!important}</style>
  <div style="position:fixed;z-index:999;top:0;left:0;right:0;height:54px;pointer-events:none;font:600 16px -apple-system,system-ui">
  <span style="position:absolute;left:52px;top:18px;color:#fff">9:41</span>
  <span style="position:absolute;left:50%;top:11px;width:124px;height:36px;margin-left:-62px;border-radius:20px;background:#000"></span>
  <span style="position:absolute;right:34px;top:20px;width:25px;height:12px;border-radius:4px;border:1px solid #fff9"><i style="position:absolute;inset:1.5px;border-radius:2px;background:#fff"></i></span></div>`;

const hair = `<div style="height:1px;margin:0 20px;background:color-mix(in srgb,var(--color-border) 60%,transparent)"></div>`;
const label = (t: string) => `<div style="padding:14px 20px 2px;font-size:13px;color:var(--color-muted)">${t}</div>`;
const primary = (t: string) =>
  `<div style="padding:6px 20px 0"><span style="display:flex;height:48px;border-radius:12px;background:var(--color-accent);color:#04130d;align-items:center;justify-content:center;gap:8px;font-size:15px;font-weight:600">${t}</span></div>`;
const quiet = (t: string) =>
  `<div style="display:flex;justify-content:center;padding:6px 0 4px"><span style="display:flex;min-height:48px;align-items:center;padding:0 16px;font-size:14px;color:var(--color-muted)">${t}</span></div>`;

/** `opens`: shown at the row's end before ↗ (a clip's start); `link`: false = nothing to open. */
type Source = { glyph: string; who: string; where: string; when?: string; opens?: string; link?: boolean };
type Credit = { reciter: string; photo: string; source: Source | null };

/** The credits sheet's body: who recited, where it was first posted, a way there. */
const creditsBody = (c: Credit) => `
  ${label("Recited by")}
  <div style="display:flex;align-items:center;gap:12px;min-height:60px;padding:0 20px">
    <img src="${c.photo}" style="width:44px;height:44px;border-radius:999px;object-fit:cover;flex:none">
    <span style="flex:1;font-size:16px;font-weight:600">${c.reciter}</span>
    <span style="color:var(--color-muted)">${I.chev}</span>
  </div>
  ${hair}
  ${label("Original")}
  ${
    c.source
      ? `<div style="display:flex;align-items:center;gap:12px;min-height:60px;padding:0 20px">
          <span style="width:44px;display:flex;justify-content:center;flex:none;color:var(--color-text)">${c.source.glyph}</span>
          <span style="flex:1;min-width:0"><span style="display:block;font-size:16px;font-weight:600">${c.source.who}</span>
          <span style="display:block;font-size:13px;color:var(--color-muted)">${c.source.where}${c.source.when ? `, ${c.source.when}` : ""}</span></span>
          ${c.source.opens ? `<span style="font-size:14px;color:var(--color-muted);font-variant-numeric:tabular-nums">${c.source.opens}</span>` : ""}
          <span style="color:var(--color-muted);display:flex">${I.out}</span>
        </div>`
      : `<div style="display:flex;align-items:center;gap:12px;min-height:60px;padding:0 20px">
          <span style="width:44px;display:flex;justify-content:center;flex:none;color:var(--color-muted)">${I.phone}</span>
          <span style="flex:1"><span style="display:block;font-size:16px;font-weight:600">No link given</span>
          <span style="display:block;font-size:13px;color:var(--color-muted)">Sent as a file</span></span>
        </div>`
  }
  ${hair}
  <div style="display:flex;align-items:center;gap:12px;min-height:52px;padding:0 20px">
    <span style="width:44px;display:flex;justify-content:center;flex:none;color:var(--color-muted)">${I.flagRow}</span>
    <span style="flex:1;font-size:15px">Is this yours?</span>
  </div>`;

const CASES: Record<string, Credit> = {
  qaf: { reciter: "Hassan Saleh", photo: `${R2}/262f8da9-ef55-403e-baac-9cf17cfb9052.jpg`, source: { glyph: I.yt, who: "Hassan Saleh", where: "YouTube", when: "13 Jun 2019" } },
  clip: { reciter: "Ahmed Ali", photo: `${R2}/602d077e-2099-4aeb-a39f-3f1148d1c717.jpg`, source: { glyph: I.yt, who: "Irving Masjid", where: "YouTube", when: "8 May 2020", opens: "from 7:20" } },
  reel: { reciter: "Abdullah Abualnaja", photo: `${R2}/fc677ee0-f550-4f9a-b22a-cb3a1cc4ca96.jpg`, source: { glyph: I.ig, who: "Tajweed Institute", where: "Instagram", when: "22 Oct 2024" } },
  mushaf: { reciter: "Maher Al-Muaiqly", photo: `${R2}/dab14ed4-c2fe-4dfc-9a4e-3f9097d071f7.jpg`, source: { glyph: I.globe, who: "mp3quran.net", where: "Full mushaf" } },
  file: { reciter: "Hassan Saleh", photo: `${R2}/262f8da9-ef55-403e-baac-9cf17cfb9052.jpg`, source: null },
};

// ---- "Is this yours?" ----
const choice = (t: string, on: boolean) =>
  `<div style="display:flex;align-items:center;gap:12px;min-height:48px;padding:0 20px">
     <span style="width:22px;height:22px;border-radius:999px;flex:none;display:flex;align-items:center;justify-content:center;${on ? "background:var(--color-text);color:var(--color-bg)" : "border:1.5px solid var(--color-border)"}">${on ? I.check : ""}</span>
     <span style="font-size:15px">${t}</span></div>`;
const field = (lab: string, value: string, placeholder = false) =>
  `${label(lab)}<div style="padding:4px 20px 0"><div style="height:48px;border-radius:12px;background:var(--color-surface-2);display:flex;align-items:center;padding:0 14px;font-size:16px;${placeholder ? "color:var(--color-muted)" : ""}">${value}</div></div>`;
const claimFields = `
  ${label("You are")}${choice("The reciter", false)}${choice("The channel or masjid", true)}
  ${label("You'd like")}${choice("Change the credit", false)}${choice("Take it down", true)}
  ${field("Your channel or account", "youtube.com/@Hassansaleh1970")}
  ${field("Email for our reply", "imam@example.com")}
  <div style="height:14px"></div>${primary("Send request")}<div style="height:10px"></div>`;
const claimSheet = `
  <div style="display:flex;align-items:center;gap:12px;padding:4px 20px 6px">
    <img src="${CASES.qaf.photo}" style="width:44px;height:44px;border-radius:8px;object-fit:cover">
    <span><span style="display:block;font-size:16px;font-weight:600">Qaf</span><span style="display:block;font-size:13px;color:var(--color-muted)">Hassan Saleh</span></span>
  </div>${hair}${claimFields}`;
const sentSheet = `
  <div style="display:flex;flex-direction:column;align-items:center;padding:18px 20px 8px;text-align:center">
    <span style="color:var(--color-text);display:flex">${I.bigCheck}</span>
    <div style="margin-top:10px;font-size:20px;font-weight:600">Request sent</div>
    <div style="margin-top:4px;font-size:14px;color:var(--color-muted)">Reply to imam@example.com</div>
  </div><div style="height:8px"></div>
  <div style="padding:6px 20px 8px"><span style="display:flex;height:48px;border-radius:12px;background:var(--color-surface-2);align-items:center;justify-content:center;font-size:15px;font-weight:600">Done</span></div>`;
const publicPage = `
  <h1 style="margin:0;font-size:32px;line-height:1.15;font-weight:600;letter-spacing:-.02em;color:var(--color-text)">Your recitation on Layl</h1>
  <div style="margin:0 -20px">
    ${field("Link to the recitation", "youtube.com/watch?v=572sxplSoXY")}
    ${claimFields}
  </div>`;
const ownerRow = `
  <section style="margin:24px 16px 28px">
    <h2 style="font-size:13px;font-weight:700;letter-spacing:.02em;color:var(--color-muted)">Requests</h2>
    <ul style="margin:8px 0 0;padding:0;list-style:none;border:1px solid var(--color-border);border-radius:14px;background:var(--color-surface)">
      <li style="padding:12px 14px">
        <div style="display:flex;align-items:center;gap:12px">
          <span style="width:40px;height:40px;flex:none;border-radius:8px;background:var(--color-surface-2);display:flex;align-items:center;justify-content:center;color:var(--color-muted)">${I.flag}</span>
          <span style="min-width:0;flex:1"><span style="display:block;font-size:14.5px;font-weight:600">Take down Qaf</span>
          <span style="display:block;margin-top:1px;font-size:12.5px;color:var(--color-muted)">Hassan Saleh</span></span>
        </div>
        <p style="margin:8px 0 0;font-size:12.5px;color:var(--color-muted)">From the channel: youtube.com/@Hassansaleh1970<br>imam@example.com</p>
        <div style="display:flex;gap:8px;margin-top:10px">
          <span style="flex:1;height:44px;border-radius:999px;background:rgba(239,68,68,.15);color:#f87171;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700">Take down</span>
          <span style="flex:1;height:44px;border-radius:999px;background:var(--color-surface-2);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700">Reply</span>
        </div>
      </li>
    </ul>
  </section>`;

// ---- driving the real app ----
async function openPlayer(page: Page) {
  await page.goto(`${B}/reciter/${HASSAN}`, { waitUntil: "networkidle" });
  // Hidden below a fold on his page, so pressed from the page itself.
  await page.evaluate((id) => (document.querySelector(`#track-${id} button[aria-label^="Play "]`) as HTMLElement).click(), QAF);
  await page.waitForFunction(() => {
    const a = document.querySelector("audio");
    return a && !a.paused && a.currentTime > 0.2;
  }, null, { timeout: 30_000 });
  await page.evaluate(() => {
    const a = document.querySelector("audio")!;
    a.muted = true;
    a.pause();
  });
  await page.locator('button[aria-label="Open now playing"]').tap();
  await page.waitForTimeout(1500);
}
async function openMenu(page: Page, within = ".sheet-rise.z-50 header") {
  const dots = page.locator(`${within} button[aria-label^="More options for"]`).first();
  await dots.waitFor();
  await dots.tap();
  await page.waitForFunction(() => ([...document.querySelectorAll(".sheet-rise:not(.z-50)")].pop()?.textContent ?? "").includes("Add to queue"), null, { timeout: 15_000 });
  await page.waitForTimeout(900);
}
/** Swaps the open sheet's title and rows for ours, keeping its real chrome. */
async function fillSheet(page: Page, title: string | null, html: string) {
  await page.evaluate(
    ([t, h]) => {
      const panel = [...document.querySelectorAll(".sheet-rise:not(.z-50)")].pop()!;
      const h2 = panel.querySelector("h2");
      if (h2) {
        if (t === null) h2.remove();
        else h2.textContent = t;
      }
      const body = panel.querySelector("div.pb-2")!;
      body.innerHTML = h!;
    },
    [title, html] as const,
  );
  await page.waitForTimeout(700);
}
/** Pictures this Mac doesn't hold are read from the bucket, as the phone's worker would. */
async function heal(page: Page) {
  await page.evaluate(() => {
    for (const img of document.querySelectorAll("img")) {
      const m = img.currentSrc.match(/\/api\/files\/(.+)$/);
      if (m && img.naturalWidth === 0) {
        img.removeAttribute("srcset");
        img.src = `https://pub-6c87940e13404e2c8fd0ed034c6eb2f2.r2.dev/${m[1]}`;
      }
    }
  });
  await page.waitForTimeout(1200);
}
const shot = async (page: Page, name: string) => {
  await heal(page);
  await page.evaluate((h) => document.body.insertAdjacentHTML("beforeend", h), island);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};

(async () => {
  const browser = await launchWebKit();
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  // Testers are who listens; the owner only for Requests.
  await page.goto(`${B}/api/dev/as?role=tester`);

  // Now: the player, and its ⋮ sheet.
  await openPlayer(page);
  await shot(page, "now-player");
  await openMenu(page);
  await shot(page, "now-menu");

  // 1: a Credits row in the ⋮ sheet, opening its own sheet.
  await openPlayer(page);
  await openMenu(page);
  await page.evaluate((icon) => {
    const rows = [...[...document.querySelectorAll(".sheet-rise:not(.z-50)")].pop()!.querySelectorAll("button")];
    const surah = rows.find((r) => r.textContent?.includes("Go to surah"))!;
    const row = surah.cloneNode(true) as HTMLElement;
    row.querySelector("span")!.innerHTML = icon;
    row.querySelectorAll("span span")[0].textContent = "Credits";
    surah.after(row);
  }, I.info);
  await shot(page, "opt-1-menu");
  await openPlayer(page);
  await openMenu(page);
  await fillSheet(page, "Credits", creditsBody(CASES.qaf));
  await shot(page, "opt-1-credits");

  // 2: a line under the reciter in the player itself.
  await openPlayer(page);
  await page.evaluate((icon) => {
    const link = [...document.querySelectorAll('a[href^="/reciter/"]')].filter((a) => a.closest("[data-card-focus]") === null).pop() as HTMLElement;
    link.insertAdjacentHTML(
      "afterend",
      `<span style="display:flex;align-items:center;gap:6px;min-height:40px;margin-top:-2px;font-size:13px;color:var(--color-muted)">${icon}<span>Original on YouTube</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg></span>`,
    );
  }, I.ytSmall);
  await shot(page, "opt-2-player");

  // 3: the ⋮ sheet leads with where it came from.
  await openPlayer(page);
  await openMenu(page);
  await page.evaluate(
    ([yt, flag]) => {
      const body = [...document.querySelectorAll(".sheet-rise:not(.z-50)")].pop()!.querySelector("div.pb-2")!;
      body.insertAdjacentHTML(
        "afterbegin",
        `<div style="display:flex;align-items:center;gap:12px;padding:6px 20px 14px">
           <span style="width:24px;display:flex;justify-content:center;color:var(--color-text)">${yt}</span>
           <span style="flex:1;min-width:0"><span style="display:block;font-size:15px;font-weight:600">Hassan Saleh</span><span style="display:block;font-size:12px;color:var(--color-muted)">YouTube, 13 Jun 2019</span></span>
           <span style="height:40px;padding:0 16px;border-radius:999px;background:var(--color-accent);color:#04130d;display:flex;align-items:center;font-size:14px;font-weight:600">Watch</span>
         </div><div style="height:1px;margin:0 0 4px;background:color-mix(in srgb,var(--color-border) 60%,transparent)"></div>`,
      );
      const rows = [...body.querySelectorAll("button")];
      const share = rows.find((r) => r.textContent?.includes("Share"));
      if (!share) throw new Error("rows: " + [...document.querySelectorAll(".sheet-rise")].map((e) => e.className.slice(0, 40) + " | " + (e.textContent ?? "").slice(0, 80)).join(" // "));
      const row = share.cloneNode(true) as HTMLElement;
      row.removeAttribute("disabled");
      row.querySelector("span")!.innerHTML = flag;
      const spans = row.querySelectorAll("span span");
      spans[0].textContent = "Is this yours?";
      spans[1]?.remove();
      share.after(row);
    },
    [I.yt, svg(`<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>`)] as const,
  );
  await shot(page, "opt-3-menu");

  // The credits sheet for each kind of source, over Home.
  for (const k of ["clip", "reel", "mushaf", "file"] as const) {
    await page.goto(`${B}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await openMenu(page, "main");
    await fillSheet(page, "Credits", creditsBody(CASES[k]));
    // Home scrolls under the clock; the layout's own fade, drawn here.
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `<div style="position:fixed;z-index:60;top:0;left:0;right:0;height:64px;background:linear-gradient(var(--color-bg) 70%,transparent)"></div>`));
    await shot(page, `state-${k}`);
  }

  // "Is this yours?": in the app, sent, the public page, the owner's Requests.
  await openPlayer(page);
  await openMenu(page);
  await fillSheet(page, "Is this yours?", claimSheet);
  await shot(page, "claim-app");
  await openPlayer(page);
  await openMenu(page);
  await fillSheet(page, null, sentSheet);
  await shot(page, "claim-sent");

  const pub = await (await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })).newPage();
  await pub.goto(`${B}/support`, { waitUntil: "networkidle" });
  await pub.evaluate((h) => {
    document.querySelector("article")!.innerHTML = h;
  }, publicPage);
  await pub.waitForTimeout(600);
  await pub.evaluate((h) => document.body.insertAdjacentHTML("beforeend", h), island);
  await pub.screenshot({ path: `${OUT}/claim-public.png` });

  await page.goto(`${B}/api/dev/as?role=owner`);
  await page.goto(`${B}/admin`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await page.evaluate((h) => {
    const h1 = document.querySelector("main h1")!;
    const anchor = h1.parentElement!.tagName === "MAIN" ? h1 : h1.parentElement!;
    anchor.insertAdjacentHTML("afterend", h);
  }, ownerRow);
  await shot(page, "claim-owner");

  // The board.
  const b64 = (f: string) => `data:image/png;base64,${readFileSync(`${OUT}/${f}.png`).toString("base64")}`;
  const frame = (lab: string, sub: string, f: string) =>
    `<figure><figcaption><b>${lab}</b><span>${sub}</span></figcaption><div class="ph"><img src="${b64(f)}"></div></figure>`;
  const css = `<style>
    body{margin:0;background:#04070b;color:#f4f4f5;font:15px -apple-system,system-ui;padding:36px 40px}
    h1{font-size:24px;margin:0 0 6px;font-weight:700} p.s{color:#97a3b0;margin:0 0 26px;font-size:15px}
    .r{display:flex;gap:30px;align-items:flex-start;margin-bottom:40px}
    figure{margin:0}.sep{width:1px;align-self:stretch;background:#202b37}
    figcaption{height:56px}figcaption b{display:block;font-size:19px}figcaption span{color:#97a3b0;font-size:14px}
    .ph{width:345px;height:750px;border-radius:44px;overflow:hidden;border:5px solid #1b2330;background:#000}
    .ph img{width:100%;display:block}
  </style>`;
  const board = await (await browser.newContext({ viewport: { width: 2390, height: 960 }, deviceScaleFactor: 2 })).newPage();
  await board.setContent(`${css}
    <h1>Credits, picked 1</h1><p class="s">A Credits row in ⋮. Every source is a row that opens it; a clip opens where it starts.</p>
    <div class="r">
      ${frame("⋮", "Credits row", "opt-1-menu")}
      ${frame("Whole video", "Hassan Saleh, Qaf", "opt-1-credits")}
      ${frame("Clip of a long video", "Ahmed Ali, An-Nahl, from 7:20", "state-clip")}
      ${frame("Full mushaf", "Maher Al-Muaiqly, An-Nisa", "state-mushaf")}
      ${frame("A sent file", "No link to give", "state-file")}
    </div>`);
  await board.screenshot({ path: `${OUT}/board-1-where.png`, fullPage: true });
  await board.setContent(`${css}
    <h1>Credits: every kind of source</h1><p class="s">Real sources from the library. A clip opens the video where the clip starts.</p>
    <div class="r">
      ${frame("Clip of a long video", "Ahmed Ali, An-Nahl, from 7:20", "state-clip")}
      ${frame("Whole video", "Abdullah Abualnaja, Fatir", "state-reel")}
      ${frame("Full mushaf", "Maher Al-Muaiqly, An-Nisa", "state-mushaf")}
      ${frame("A sent file", "No link to give", "state-file")}
    </div>`);
  await board.screenshot({ path: `${OUT}/board-2-sources.png`, fullPage: true });
  await board.setContent(`${css}
    <h1>Is this yours?</h1><p class="s">A reciter or channel has no Layl invite, so the request is a public page. Testers reach the same form from Credits. Example request.</p>
    <div class="r">
      ${frame("Public page", "No sign-in, linked from Support", "claim-public")}
      ${frame("In the app", "From Credits", "claim-app")}
      ${frame("Sent", "", "claim-sent")}
      ${frame("You", "Requests, on Add", "claim-owner")}
    </div>`);
  await board.screenshot({ path: `${OUT}/board-3-claim.png`, fullPage: true });
  await browser.close();
})();
