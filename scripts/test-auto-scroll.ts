/**
 * Discover's Auto scroll (lib/auto-scroll.ts, components/auto-scroll-switch.tsx,
 * the owner's pick 1, Dec 11 2026). In Playwright's WebKit at iPhone size,
 * against the dev server:
 *
 *   pnpm test:auto-scroll
 *
 * A passage is dragged to its last moment on its progress line, the way a
 * thumb would, and left to end:
 *   - off: it goes round again, the same passage on screen;
 *   - on: the next passage is on screen and its sound moving, and the turn
 *     is not counted as a swipe (the audio log says "auto scroll").
 * The switch reads "Auto scroll", is a switch to the accessibility tree,
 * has a 44px+ target, and is still on after a reload.
 *
 * Seen to fail with the end-of-passage branch taken out of the clock
 * (components/discover-feed.tsx): "on: the next passage" fails.
 */
import { devices, type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";

let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}  (${detail})`);
}

/** The slide on screen. */
const onScreen = (page: Page) =>
  page.evaluate(() => {
    const feed = document.querySelector<HTMLElement>("[data-feed]")!.getBoundingClientRect();
    const s = [...document.querySelectorAll<HTMLElement>("section[data-index]")].find((x) => Math.abs(x.getBoundingClientRect().top - feed.top) < 1);
    return s ? Number(s.dataset.index) : -1;
  });
const clipTime = (page: Page) => page.evaluate(() => (window as unknown as { __clip: { time: () => number } }).__clip.time());

/** Drags the progress line (one, under the feed) to 99.5% and lets go. */
async function toTheEnd(page: Page) {
  await page.evaluate(() => {
    const s = document.querySelector<HTMLElement>("[data-scrub]")!;
    const r = s.getBoundingClientRect();
    const y = r.top + r.height / 2;
    const at = (type: string, f: number) =>
      s.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", clientX: r.left + r.width * f, clientY: y, isPrimary: true }));
    at("pointerdown", 0.5);
    at("pointermove", 0.9);
    at("pointerup", 0.995);
  });
}

async function main() {
  const browser = await launchWebKit();
  const context = await browser.newContext({ ...devices["iPhone 15"] });
  await context.addInitScript({ content: "window.__name = (f) => f; try { localStorage.setItem('layl:discover-swiped', '1') } catch {}" });
  const page = await context.newPage();
  const res = await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  if (res.status() >= 400) throw new Error(`Couldn't sign in through /api/dev/as (${res.status()}) — is this the dev server?`);
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(4000);
  await page.locator("nav a[href='/discover']").first().tap();
  await page.waitForSelector("section[data-index='0'] [data-meaning]");
  await page.waitForTimeout(2500);
  const t0 = await clipTime(page);
  await page.waitForTimeout(800);
  if ((await clipTime(page)) === t0) {
    await page.touchscreen.tap(150, 300);
    await page.waitForTimeout(2500);
  }
  await page.evaluate(() => document.querySelectorAll<HTMLAudioElement>("audio").forEach((a) => (a.muted = true)));

  // ---- the switch ---------------------------------------------------------
  const sw = page.getByRole("switch", { name: "Auto scroll" });
  check("the switch is there, named Auto scroll, a switch", (await sw.count()) === 1, `${await sw.count()} found`);
  check("it starts off", !(await sw.isChecked()), "checked");
  const target = await page.locator("[data-auto-scroll]").boundingBox();
  check("its target is at least 44px each way", !!target && target.height >= 44 && target.width >= 44, `${target?.width.toFixed(0)}×${target?.height.toFixed(0)}`);
  const inside = !!target && target.x + target.width <= 393 + 0.5 && target.x >= 0;
  check("it fits inside the screen on the tabs' row", inside, `${target?.x.toFixed(0)}..${((target?.x ?? 0) + (target?.width ?? 0)).toFixed(0)}`);

  // ---- off: round again ---------------------------------------------------
  const first = await onScreen(page);
  await toTheEnd(page);
  await page.waitForTimeout(3000);
  check("off: the passage goes round, still on screen", (await onScreen(page)) === first, `slide ${await onScreen(page)}, was ${first}`);

  // ---- on: the next -------------------------------------------------------
  await page.locator("[data-auto-scroll]").tap();
  await page.waitForTimeout(700);
  check("tapped, it is on", await sw.isChecked(), "not checked");
  const thumb = await page.evaluate(() => getComputedStyle(document.querySelector(".auto-switch-thumb")!).transform);
  check("the thumb has moved across", /matrix\(1, 0, 0, 1, 16/.test(thumb), thumb);
  await toTheEnd(page);
  await page.waitForTimeout(3500);
  const now = await onScreen(page);
  check("on: the next passage is on screen", now === first + 1, `slide ${now}, was ${first}`);
  const a = await clipTime(page);
  await page.waitForTimeout(1200);
  const b = await clipTime(page);
  check("and its sound is moving", b > a, `${a.toFixed(2)} → ${b.toFixed(2)}`);
  const log = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.includes("audio-log"));
    return key ? (localStorage.getItem(key) ?? "") : "";
  });
  check("logged as auto scroll, not a swipe", log.includes("auto scroll to passage") && !log.includes(`swipe down to passage ${now + 1}`), log.includes("auto scroll") ? "auto scroll" : "missing");

  // ---- kept ---------------------------------------------------------------
  await page.reload();
  await page.waitForSelector("section[data-index] [data-meaning]");
  await page.waitForTimeout(1500);
  check("still on after a reload", await page.getByRole("switch", { name: "Auto scroll" }).isChecked(), "off");
  const moved = await page.evaluate(() => document.querySelector("[data-auto-scroll]")!.hasAttribute("data-moved"));
  check("and arrives on without sliding there", !moved, "animating");

  await browser.close();
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
