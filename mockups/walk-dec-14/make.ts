/**
 * Stills for the Dec 14 2026 walk: Home's top row, Search with no match,
 * Library for a new listener. Each is the real screen in WebKit as the dev
 * tester, with only the part in question redrawn in the page. Nothing in
 * the app is changed.   npx tsx mockups/walk-dec-14/make.ts
 */
import { devices, type Page } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";

const BASE = "http://localhost:3000";
const OUT = new URL(".", import.meta.url).pathname;
const ICON = {
  chevron: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
  mic: `<svg width="SZ" height="SZ" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/></svg>`,
  heart: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.500c0 2.3 1.5 4.05 3 5.500l7 7Z"/></svg>`,
};
const requestRow = `
  <div style="margin-top:28px;display:flex;align-items:center;gap:14px;min-height:64px;padding:0 16px;border-radius:16px;background:var(--color-surface);border:1px solid var(--color-border)">
    <span style="color:var(--color-muted);display:flex">${ICON.mic.replaceAll("SZ", "20")}</span>
    <span style="flex:1;font-size:16px;font-weight:600">Request a reciter</span>
    <span style="color:var(--color-muted);display:flex">${ICON.chevron}</span>
  </div>`;

async function main() {
  const browser = await launchWebKit({ headless: true });
  const context = await browser.newContext({ ...devices["iPhone 15"], viewport: { width: 393, height: 760 } });
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  await page.request.get(`${BASE}/api/dev/as?role=tester`, { maxRedirects: 0 });
  const quiet = async (p: Page) => {
    // The dev badge is not the app.
    await p.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await p.waitForTimeout(400);
  };
  const shot = (name: string) => page.screenshot({ path: `${OUT}${name}.png` });

  // ---- Home ---------------------------------------------------------------
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(2500);
  await quiet(page);
  await shot("home-now");
  const popular = await page.evaluate(() => {
    const h = [...document.querySelectorAll("h2")].find((x) => x.textContent?.trim() === "Popular in Layl");
    return h?.closest("section")?.outerHTML ?? "";
  });
  await page.evaluate(() => {
    const header = document.querySelector("main header, header")!;
    const pills = [...header.querySelectorAll("button")].filter((b) => /Request a reciter|Feedback/.test(b.textContent ?? ""));
    pills.find((b) => /Request/.test(b.textContent ?? ""))?.remove();
    const name = document.createElement("p");
    name.textContent = "LAYL";
    name.style.cssText = "position:absolute;left:0;right:0;text-align:center;font-size:15px;font-weight:700;letter-spacing:0.25em;color:var(--color-accent);pointer-events:none";
    header.appendChild(name);
  });
  await shot("home-1");

  // ---- Search, nothing matched --------------------------------------------
  await page.goto(`${BASE}/search`);
  await page.waitForTimeout(1500);
  await page.locator('input[type="search"]').fill("zzzq");
  await page.waitForTimeout(1200);
  await page.locator('input[type="search"]').blur();
  await quiet(page);
  await shot("search-now");
  const redraw = (extra: string) =>
    page.evaluate(
      ([row, extra]) => {
        const p = [...document.querySelectorAll("p")].find((x) => x.textContent?.includes("Nothing matched"))
          ?? document.querySelector("[data-mock]")!;
        const box = document.createElement("div");
        box.setAttribute("data-mock", "");
        box.innerHTML = `<p style="padding-top:44px;text-align:center;font-size:20px;font-weight:700;letter-spacing:-0.01em">No results for “zzzq”</p>${row}${extra}`;
        p.replaceWith(box);
      },
      [requestRow, extra],
    );
  await redraw("");
  await shot("search-1");
  await redraw(`<div style="margin-top:36px;max-height:196px;overflow:hidden">${popular.replace(/See all/g, "")}</div>`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1200);
  await shot("search-2");

  // ---- Library, nothing in it ---------------------------------------------
  await page.goto(`${BASE}/library`);
  await page.waitForTimeout(2000);
  await quiet(page);
  await shot("library-now");
  await page.evaluate(
    ([heart, chevron, mic]) => {
      // Favorites with nothing in it: a row, not a banner of empty sky.
      const fav = [...document.querySelectorAll("main a")].find((a) => /Favorites/.test(a.textContent ?? "")) as HTMLElement;
      const row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:center;gap:14px;min-height:64px;padding:0 16px;border-radius:16px;background:var(--color-surface);border:1px solid var(--color-border);margin-bottom:28px";
      row.innerHTML = `<span style="color:var(--color-accent);display:flex">${heart}</span><span style="flex:1;font-size:16px;font-weight:600">Favorites</span><span style="font-size:14px;color:var(--color-muted)">Nothing yet</span><span style="color:var(--color-muted);display:flex">${chevron}</span>`;
      fav.replaceWith(row);
      // Beside Find reciters, its twin: Request a reciter.
      const find = [...document.querySelectorAll("main a")].find((a) => /Find reciters/.test(a.textContent ?? "")) as HTMLElement;
      const twin = find.cloneNode(true) as HTMLElement;
      const svg = twin.querySelector("svg");
      if (svg) svg.outerHTML = mic;
      for (const n of twin.querySelectorAll("*")) if (n.childElementCount === 0 && /Find reciters/.test(n.textContent ?? "")) n.textContent = "Request a reciter";
      find.after(twin);
      const grid = find.parentElement as HTMLElement;
      grid.style.cssText += ";display:grid;grid-template-columns:1fr 1fr;gap:10px";
      for (const chip of [find, twin]) { chip.style.width = "auto"; chip.style.whiteSpace = "nowrap"; }
    },
    [ICON.heart, ICON.chevron, ICON.mic.replaceAll("SZ", "18")],
  );
  await shot("library-1");
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
