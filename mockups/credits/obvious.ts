// Dec 11 2026: the owner couldn't find Credits behind ⋮ and asked for it in
// plain sight. Four placements drawn over the real player (tester sign-in,
// iPhone 17 size), real source: Hassan Saleh's Qaf, posted by his own YouTube
// channel on 13 Jun 2019. Run: npx tsx mockups/credits/obvious.ts
import { readFileSync } from "node:fs";
import type { Page } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";

const OUT = __dirname;
const B = process.env.BASE ?? "http://localhost:3001";
const QAF = "cmx8g08p20000oqu3qt8jpdkq";
const HASSAN = "cmx88m4to0000fpu3szf96t9c";

const yt = (s: number) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" style="flex:none"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1c.4-1.6.5-4.8.5-4.8s0-3.2-.5-4.8zM9.8 15V9l5.7 3-5.7 3z"/></svg>`;
const out = (s: number) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></svg>`;

const island = `<style>nextjs-portal{display:none!important}.pt-safe{padding-top:50px!important}</style>
  <div style="position:fixed;z-index:999;top:0;left:0;right:0;height:54px;pointer-events:none;font:600 16px -apple-system,system-ui">
  <span style="position:absolute;left:52px;top:18px;color:#fff">9:41</span>
  <span style="position:absolute;left:50%;top:11px;width:124px;height:36px;margin-left:-62px;border-radius:20px;background:#000"></span>
  <span style="position:absolute;right:34px;top:20px;width:25px;height:12px;border-radius:4px;border:1px solid #fff9"><i style="position:absolute;inset:1.5px;border-radius:2px;background:#fff"></i></span></div>`;

async function openPlayer(page: Page) {
  await page.goto(`${B}/reciter/${HASSAN}`, { waitUntil: "networkidle" });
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
/** The player's reciter line under the title. */
const RECITER_LINK = `(() => [...document.querySelectorAll('.sheet-rise.z-50 a[href^="/reciter/"]')].filter((a) => a.closest("[data-card-focus]") === null).pop())()`;

const OPTIONS: { name: string; label: string; sub: string; paint: string }[] = [
  {
    name: "ob-1-line",
    label: "1  Line under the reciter",
    sub: "Who posted it, on the player",
    paint: `(${RECITER_LINK}).insertAdjacentHTML("afterend",
      '<span style="display:flex;align-items:center;gap:7px;min-height:44px;margin-top:-4px;font-size:14px;color:var(--color-muted)">${yt(16)}<span>Hassan Saleh on YouTube</span>${out(14)}</span>')`,
  },
  {
    name: "ob-2-cover",
    label: "2  On the cover",
    sub: "A tag in the picture's corner",
    paint: `(() => {
      const img = [...document.querySelectorAll(".sheet-rise.z-50 img")].sort((a, b) => b.clientWidth - a.clientWidth)[0];
      const box = img.parentElement; if (getComputedStyle(box).position === "static") box.style.position = "relative";
      box.insertAdjacentHTML("beforeend", '<span style="position:absolute;left:12px;bottom:12px;display:flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;background:rgba(6,10,15,.62);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);color:#fff;font-size:13px;font-weight:500">${yt(15)}<span>Hassan Saleh</span>${out(13)}</span>');
    })()`,
  },
  {
    name: "ob-3-row",
    label: "3  Beside Timer",
    sub: "In the player's bottom row",
    paint: `(() => {
      const timer = [...document.querySelectorAll(".sheet-rise.z-50 button")].find((b) => b.textContent?.trim() === "Timer");
      const row = timer.parentElement; row.style.position = "relative";
      row.insertAdjacentHTML("beforeend", '<span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;gap:7px;height:44px;font-size:15px;color:var(--color-muted)">${yt(18)}<span>Original</span></span>');
    })()`,
  },
  {
    name: "ob-4-card",
    label: "4  Credits card",
    sub: "Under the controls, always open",
    paint: `(() => {
      const timer = [...document.querySelectorAll(".sheet-rise.z-50 button")].find((b) => b.textContent?.trim() === "Timer");
      timer.parentElement.insertAdjacentHTML("afterend", '<div style="margin:14px 0 0;display:flex;align-items:center;gap:12px;min-height:60px;padding:0 16px;border-radius:14px;background:var(--color-surface)"><span style="color:var(--color-text);display:flex">${yt(22)}</span><span style="flex:1;min-width:0"><span style="display:block;font-size:12px;color:var(--color-muted)">Original</span><span style="display:block;font-size:15px;font-weight:600">Hassan Saleh, YouTube</span></span><span style="color:var(--color-muted);display:flex">${out(18)}</span></div>');
    })()`,
  },
];

(async () => {
  const browser = await launchWebKit();
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${B}/api/dev/as?role=tester`);
  await openPlayer(page);
  await shot(page, "ob-0-now");
  for (const o of OPTIONS) {
    await openPlayer(page);
    await page.evaluate(o.paint);
    await page.waitForTimeout(500);
    await shot(page, o.name);
  }

  const b64 = (f: string) => `data:image/png;base64,${readFileSync(`${OUT}/${f}.png`).toString("base64")}`;
  const frame = (lab: string, sub: string, f: string) =>
    `<figure><figcaption><b>${lab}</b><span>${sub}</span></figcaption><div class="ph"><img src="${b64(f)}"></div></figure>`;
  const board = await (await browser.newContext({ viewport: { width: 2050, height: 960 }, deviceScaleFactor: 2 })).newPage();
  await board.setContent(`<style>
    body{margin:0;background:#04070b;color:#f4f4f5;font:15px -apple-system,system-ui;padding:36px 40px}
    h1{font-size:24px;margin:0 0 6px;font-weight:700} p.s{color:#97a3b0;margin:0 0 26px;font-size:15px}
    .r{display:flex;gap:30px;align-items:flex-start}
    figure{margin:0} figcaption{height:56px}figcaption b{display:block;font-size:19px;white-space:pre}figcaption span{color:#97a3b0;font-size:14px}
    .ph{width:345px;height:750px;border-radius:44px;overflow:hidden;border:5px solid #1b2330;background:#000}
    .ph img{width:100%;display:block}
  </style>
  <h1>Credits, out from behind ⋮</h1><p class="s">Each one opens the Credits sheet. Shown on Hassan Saleh's Qaf, from his YouTube channel.</p>
  <div class="r">
    ${frame("Now", "Behind ⋮", "ob-0-now")}
    ${OPTIONS.map((o) => frame(o.label, o.sub, o.name)).join("")}
  </div>`);
  await board.screenshot({ path: `${OUT}/board-obvious.png`, fullPage: true });
  await browser.close();
})();
