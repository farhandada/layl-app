// Draws the tab bar options over the real Home (owner sign-in, iPhone 17 size):
//   npx tsx mockups/tab-bar/shoot.ts
// Each option is the real page with only the bar's markup swapped, so the
// colours, the fade above it and the content behind are the app's own.
import { writeFileSync } from "node:fs";
import { launchWebKit } from "../../scripts/webkit-ready";

const OUT = __dirname;
const TABS = ["Home", "Search", "Discover", "Library", "Add"] as const;
type Tab = (typeof TABS)[number];

const S = `fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"`;
const HOUSE = "M4.5 10.6 12 4l7.5 6.6V19a1.5 1.5 0 0 1-1.5 1.5h-3.5V15a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1v5.5H6A1.5 1.5 0 0 1 4.5 19Z";
const TILE = "M8.5 3.5h7a5 5 0 0 1 5 5v7a5 5 0 0 1-5 5h-7a5 5 0 0 1-5-5v-7a5 5 0 0 1 5-5Z";
const PLAY = "M10 8.4v7.2l6-3.6Z";
const svg = (inner: string, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24">${inner}</svg>`;

/** Our own five, each as an outline (at rest) and a solid (selected). */
const OWN: Record<Tab, { rest: string; on: string }> = {
  Home: {
    rest: svg(`<path d="${HOUSE}" ${S} stroke-width="1.8"/>`),
    on: svg(`<path d="${HOUSE}" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`),
  },
  Search: {
    rest: svg(`<g ${S} stroke-width="1.8"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></g>`),
    on: svg(`<g ${S} stroke-width="2.8"><circle cx="11" cy="11" r="6.2" fill="currentColor" fill-opacity=".28"/><path d="m16.2 16.2 4.2 4.2"/></g>`),
  },
  Discover: {
    rest: svg(`<g ${S} stroke-width="1.8"><path d="${TILE}"/><path d="${PLAY}"/></g>`),
    on: svg(`<path d="${TILE} M9.5 7.6v8.8l7.4-4.4Z" fill="currentColor" fill-rule="evenodd" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>`),
  },
  Library: {
    rest: svg(`<g ${S} stroke-width="1.8"><path d="M5 4.5v15M10 4.5v15M14.6 5.4l4.6 14"/></g>`),
    on: svg(`<g ${S} stroke-width="3"><path d="M5 4.8v14.4M10.2 4.8v14.4M15 5.8l4.2 13"/></g>`),
  },
  Add: {
    rest: svg(`<g ${S} stroke-width="1.8"><circle cx="12" cy="12" r="8.6"/><path d="M12 8.2v7.6M8.2 12h7.6"/></g>`),
    on: svg(`<circle cx="12" cy="12" r="9.5" fill="currentColor"/><path d="M12 8v8M8 12h8" fill="none" stroke="#0f161e" stroke-width="2.2" stroke-linecap="round"/>`),
  },
};

const link = (color: string, inner: string, extra = "") =>
  `<a style="position:relative;flex:1;min-height:49px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px 0;font-size:11px;color:${color};${extra}">${inner}</a>`;
const box = (inner: string) => `<span style="height:24px;display:flex;align-items:center;justify-content:center">${inner}</span>`;
const ACCENT = "var(--color-accent)", MUTED = "var(--color-muted)", TEXT = "var(--color-text)";

type Variant = { id: string; bar: (active: Tab, stock: Record<Tab, string>) => string };
const VARIANTS: Variant[] = [
  {
    // What ships today, rebuilt so the Discover-selected close-up can be drawn too.
    id: "now",
    bar: (active, stock) =>
      `<nav style="display:flex;border-top:1px solid var(--color-border)">${TABS.map((t) =>
        link(t === active ? ACCENT : MUTED, `${stock[t]}${t}`),
      ).join("")}</nav>`,
  },
  {
    // 1. Filled: the selected tab's picture fills in. Add is a plus.
    id: "1",
    bar: (active) =>
      `<nav style="display:flex;border-top:1px solid var(--color-border)">${TABS.map((t) =>
        link(t === active ? ACCENT : MUTED, `${box(t === active ? OWN[t].on : OWN[t].rest)}${t}`),
      ).join("")}</nav>`,
  },
  {
    // 2. Filled, and Discover sits on a tile in the middle.
    id: "2",
    bar: (active) =>
      `<nav style="display:flex;border-top:1px solid var(--color-border)">${TABS.map((t) => {
        const on = t === active;
        if (t !== "Discover") return link(on ? ACCENT : MUTED, `${box(on ? OWN[t].on : OWN[t].rest)}${t}`);
        const tile = `<span style="width:28px;height:28px;margin:-2px 0;border-radius:9px;display:flex;align-items:center;justify-content:center;background:${on ? ACCENT : "color-mix(in srgb, var(--color-text) 10%, transparent)"};color:${on ? "#04130d" : TEXT}">${svg(`<path d="M8.6 5.6v12.8a.8.8 0 0 0 1.2.7l10.4-6.4a.8.8 0 0 0 0-1.4L9.8 4.9a.8.8 0 0 0-1.2.7Z" fill="currentColor"/>`, 15)}</span>`;
        return link(on ? ACCENT : MUTED, `${box(tile)}${t}`);
      }).join("")}</nav>`,
  },
  {
    // 3. Quiet: no hairline, the selected tab is white with a green line over it.
    id: "3",
    bar: (active) =>
      `<nav style="display:flex">${TABS.map((t) => {
        const on = t === active;
        const mark = on ? `<i style="position:absolute;top:0;left:50%;width:20px;height:3px;margin-left:-10px;border-radius:0 0 3px 3px;background:${ACCENT}"></i>` : "";
        return link(on ? TEXT : MUTED, `${mark}${box(on ? OWN[t].on : OWN[t].rest)}${t}`, on ? "font-weight:600" : "");
      }).join("")}</nav>`,
  },
];

// The iPhone's own clock, Dynamic Island and home indicator, so nothing is judged without them.
const chrome = `<style>nextjs-portal{display:none!important}[data-bottom-stack]{padding-bottom:34px!important;background:var(--color-surface)!important}body{padding-top:50px}</style>
  <div style="position:fixed;z-index:999;top:0;left:0;right:0;height:54px;pointer-events:none;font:600 16px -apple-system,system-ui">
  <span style="position:absolute;left:52px;top:18px;color:#fff">9:41</span>
  <span style="position:absolute;left:50%;top:11px;width:124px;height:36px;margin-left:-62px;border-radius:20px;background:#000"></span>
  <span style="position:absolute;right:34px;top:20px;width:25px;height:12px;border-radius:4px;border:1px solid #fff9"><i style="position:absolute;inset:1.5px;border-radius:2px;background:#fff"></i></span></div>
  <div style="position:fixed;z-index:999;bottom:8px;left:50%;width:139px;height:5px;margin-left:-69.5px;border-radius:3px;background:#fff;pointer-events:none"></div>`;

(async () => {
  const browser = await launchWebKit();
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto("http://localhost:3000/api/dev/as?role=owner");
  await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), chrome);
  const stock = await page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll("[data-bottom-stack] nav a")].map((a) => [a.textContent!.trim(), a.querySelector("svg")!.outerHTML])),
  ) as Record<Tab, string>;

  for (const v of VARIANTS) {
    for (const active of ["Home", "Discover"] as const) {
      await page.evaluate((html) => (document.querySelector("[data-bottom-stack] nav")!.outerHTML = html), v.bar(active, stock));
      await page.waitForTimeout(150);
      if (active === "Home") await page.screenshot({ path: `${OUT}/option-${v.id}.png` });
      const b = (await page.locator("[data-bottom-stack] nav").boundingBox())!;
      await page.screenshot({ path: `${OUT}/bar-${v.id}-${active.toLowerCase()}.png`, clip: { x: 0, y: b.y - 6, width: 402, height: b.height + 12 } });
    }
  }

  // The board: four phones, and each bar again close up with Discover selected.
  const board = await browser.newPage({ viewport: { width: 1840, height: 1300 }, deviceScaleFactor: 2 });
  const names: Record<string, [string, string]> = {
    now: ["Now", "Stock outlines, green when selected"],
    "1": ["1", "Filled when selected · Add is a plus"],
    "2": ["2", "Filled · Discover on a tile"],
    "3": ["3", "No line · white when selected, green mark"],
  };
  const html = `<meta charset="utf-8"><body style="margin:0;background:#04070b;color:#f4f4f5;font:15px -apple-system,system-ui">
    <div id="board" style="display:flex;gap:36px;padding:40px 44px 44px;width:max-content">
    ${VARIANTS.map((v) => `<div style="width:402px">
      <div style="display:flex;align-items:baseline;gap:12px;margin-bottom:16px"><b style="font-size:34px;${v.id === "now" ? "color:#97a3b0" : "color:#34d399"}">${names[v.id][0]}</b><span style="color:#97a3b0">${names[v.id][1]}</span></div>
      <img src="option-${v.id}.png" style="display:block;width:402px;border-radius:52px;outline:1px solid #202b37">
      <div style="margin:26px 0 8px;color:#97a3b0;font-size:13px">Home selected</div>
      <img src="bar-${v.id}-home.png" style="display:block;width:402px;border-radius:10px;outline:1px solid #202b37">
      <div style="margin:16px 0 8px;color:#97a3b0;font-size:13px">Discover selected</div>
      <img src="bar-${v.id}-discover.png" style="display:block;width:402px;border-radius:10px;outline:1px solid #202b37">
    </div>`).join("")}</div></body>`;
  writeFileSync(`${OUT}/board.html`, html);
  await board.goto(`file://${OUT}/board.html`);
  await board.waitForTimeout(600);
  await board.locator("#board").screenshot({ path: `${OUT}/options.png` });
  await browser.close();
})();
