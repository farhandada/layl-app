/**
 * Stills for the rest of the Dec 14 2026 walk: reciter rows, Add's queue,
 * the full player. Real screens in WebKit as the dev tester, only the part
 * in question redrawn in the page.   npx tsx mockups/walk-dec-14b/make.ts
 */
import { devices } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";

const BASE = "http://localhost:3000";
const OUT = new URL(".", import.meta.url).pathname;

async function main() {
  const browser = await launchWebKit({ headless: true });
  const context = await browser.newContext({ ...devices["iPhone 15"], viewport: { width: 393, height: 760 } });
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  await page.request.get(`${BASE}/api/dev/as?role=tester`, { maxRedirects: 0 });
  const quiet = async () => {
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.waitForTimeout(400);
  };
  const shot = (name: string) => page.screenshot({ path: `${OUT}${name}.png` });

  // ---- a reciter's rows ---------------------------------------------------
  await page.goto(`${BASE}/reciters`);
  const href = await page.locator('a[href^="/reciter/"]', { hasText: "Hani" }).first().getAttribute("href");
  await page.goto(`${BASE}${href}`);
  await page.waitForTimeout(2500);
  await quiet();
  await page.evaluate(() => {
    const h = [...document.querySelectorAll("h2")].find((x) => x.textContent?.trim() === "Popular")!;
    window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 70);
  });
  await page.waitForTimeout(600);
  await shot("rows-now");
  // 1: no picture; the number, the name, the length.
  await page.evaluate(() => {
    for (const b of document.querySelectorAll<HTMLElement>('main button[aria-label^="Play "]')) {
      const img = b.querySelector("img");
      if (img && !b.closest("[data-place]")) (img as HTMLElement).style.display = "none";
    }
  });
  await shot("rows-1");
  // 2: the surah's own tile where the photo was.
  await page.evaluate(() => {
    for (const b of document.querySelectorAll<HTMLElement>('main button[aria-label^="Play "]')) {
      const img = b.querySelector("img");
      const n = b.previousElementSibling?.textContent?.trim();
      if (img && n && /^\d+$/.test(n)) {
        (img as HTMLElement).style.display = "";
        img.setAttribute("src", `/surah-art/small/${n}.jpg`);
      }
    }
  });
  await page.waitForTimeout(1200);
  await shot("rows-2");

  // ---- Add's queue --------------------------------------------------------
  await page.goto(`${BASE}/add`);
  await page.waitForTimeout(2000);
  await quiet();
  await shot("add-now");
  await page.evaluate(() => {
    for (const li of document.querySelectorAll<HTMLElement>("main li")) {
      if (!/Not added/.test(li.textContent ?? "")) continue;
      const x = document.createElement("span");
      x.style.cssText = "display:flex;width:44px;height:44px;flex-shrink:0;align-items:center;justify-content:center;color:var(--color-muted);margin-right:-10px";
      x.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
      li.appendChild(x);
    }
  });
  await shot("add-1");

  // ---- the full player ----------------------------------------------------
  await page.goto(`${BASE}/surah/36`);
  await page.waitForTimeout(1500);
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")?.pause());
  await page.locator('button[aria-label="Open now playing"]').tap();
  await page.waitForTimeout(1500);
  await quiet();
  await shot("player-now");
  console.log(await page.evaluate(() => {
    const seek = document.querySelector<HTMLElement>('.sheet-rise input[aria-label="Seek"]')!;
    const times = seek.nextElementSibling as HTMLElement;
    const s = seek.getBoundingClientRect(), t = times.getBoundingClientRect();
    const sheet = document.querySelector<HTMLElement>(".sheet-rise.z-50")!;
    const last = [...sheet.querySelectorAll("button")].pop()!.getBoundingClientRect();
    return JSON.stringify({ line: s.top + s.height / 2, timesTop: t.top, lastControlBottom: last.bottom, screen: innerHeight });
  }));
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
