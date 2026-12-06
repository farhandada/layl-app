/**
 * Coming back to Discover after the phone has thrown its audio away
 * (lib/clip-audio.ts, lib/clip-stream.ts). The owner, Dec 6 2026: "I was
 * playing a reel, then paused it, exited the app, then went back in, and then
 * played it, and it doesn't play. And then I go down, and it's still not
 * playing."
 *
 * A real iPhone may empty the stream's buffer, or drop the stream, while the
 * app is away; no simulator does, so each is done by hand here
 * (`__clip.evict`, `__clip.kill`), before the return and after it, and both a
 * tap and a swipe must then bring sound. In Playwright's WebKit at iPhone
 * size, against the dev server:
 *
 *   pnpm test:discover-return
 *
 * Seen to fail on the code before the fix: three of the four swipe cases
 * (a swipe never asked whether its passage was still held, and only the
 * passage on screen was mended on return; "stream dropped while away"
 * passed, the return having rebuilt the stream). The two "unseen" cases switch that asking off and
 * leave only the watch on the clock: the swipe fails with `guardClip` out.
 */
import { devices, type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));

let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(62)} ${detail}`);
}

type Clip = { time(): number; kind(): string; debug(): string; evict(): unknown; kill(): unknown; blind(): unknown; nextStreamed(): boolean };
const clip = <T>(page: Page, what: keyof Clip) => page.evaluate((what) => (window as unknown as { __clip: Record<string, () => unknown> }).__clip[what](), what) as Promise<T>;

const state = (page: Page) =>
  page.evaluate(() => {
    const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]");
    const w = window as unknown as { __clip?: { time(): number } };
    return { paused: a ? a.paused : true, t: w.__clip ? w.__clip.time() : 0, rs: a ? a.readyState : 0 };
  });

/**
 * Sounding: not paused, the recitation's clock going forward, and audio
 * under it (`readyState` 3 or more). The clock alone is not enough: in
 * Playwright's WebKit it ticks on through a buffer that has been emptied.
 */
async function moving(page: Page) {
  const a = await state(page);
  await page.waitForTimeout(800);
  const b = await state(page);
  return !b.paused && b.t - a.t > 0.3 && b.rs >= 3;
}

const hide = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

const swipe = (page: Page) =>
  page.evaluate(async () => {
    const pager = document.querySelector<HTMLElement>("[data-pager]")!;
    const at = (type: string, y: number) =>
      pager.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: 190, clientY: y, bubbles: true }));
    at("pointerdown", 480);
    for (let i = 1; i <= 10; i++) {
      at("pointermove", 480 - 30 * i);
      await new Promise((r) => setTimeout(r, 12));
    }
    at("pointerup", 180);
  });

async function scenario(page: Page, lose: "evict" | "kill", when: "away" | "back", then: "tap" | "swipe", unseen = false) {
  const label = `${unseen ? "unseen, " : ""}${lose === "evict" ? "buffer emptied" : "stream dropped"} ${when === "away" ? "while away" : "after coming back"}: a ${then} plays`;
  // On a streamed passage that is sounding, with the next one's opening in
  // the stream too (in the local library some passages are whole files,
  // which have nothing to lose).
  for (let n = 0; n < 14; n++) {
    if ((await clip<string>(page, "kind")) === "stream" && (await moving(page)) && (await clip<boolean>(page, "nextStreamed"))) break;
    await swipe(page);
    await page.waitForTimeout(2500);
  }
  if ((await clip<string>(page, "kind")) !== "stream" || !(await clip<boolean>(page, "nextStreamed")) || !(await moving(page))) {
    check(label, false, `could not get two streamed passages in a row: ${await clip<string>(page, "debug")}`);
    return;
  }
  // The owner's order: pause, leave, come back.
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(800);
  const paused = (await state(page)).paused;
  await hide(page, true);
  await page.waitForTimeout(300);
  if (when === "away") await clip(page, lose);
  await page.waitForTimeout(400);
  await hide(page, false);
  await page.waitForTimeout(1200);
  if (when === "back") {
    await clip(page, lose);
    await page.waitForTimeout(400);
  }
  if (then === "tap") await page.touchscreen.tap(150, 300);
  else await swipe(page);
  await page.waitForTimeout(1000);
  if (process.env.DBG) console.log("   +1s", await clip<string>(page, "debug"));
  // Longer than the feed's own wait before it takes a silent play for lost.
  await page.waitForTimeout(5000);
  if (process.env.DBG) console.log("   +6s", await clip<string>(page, "debug"));
  const ok = await moving(page);
  check(label, paused && ok, !paused ? "the tap did not pause it" : ok ? "sounding" : await clip<string>(page, "debug"));
  // Left sounding for the next one.
  if (!ok) {
    await page.reload();
    await page.waitForTimeout(3000);
    await page.touchscreen.tap(150, 300);
    await page.waitForTimeout(2500);
  }
}

/**
 * A passage that starts by itself as the app comes back is stopped, and a
 * finger's play a moment later is not (lib/audio-session.ts
 * `unaskedOnReturn`); and the log names the touches. The owner's log, Dec 6
 * 2026, had "play, no tap" 0.6s after "app shown" on three returns of five.
 * Fails with the rule out: the passage plays on.
 */
async function unasked(page: Page) {
  if (!(await moving(page))) {
    await page.touchscreen.tap(150, 300);
    await page.waitForTimeout(2500);
  }
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(800);
  await hide(page, true);
  await page.waitForTimeout(600);
  await hide(page, false);
  // "No tap" is acted, as pnpm test:phone wake does: Playwright's evaluate
  // counts as a tap (userActivation.isActive is true inside it).
  const activation = false;
  await page.evaluate(() => {
    Object.defineProperty(navigator, "userActivation", { configurable: true, get: () => ({ isActive: false, hasBeenActive: true }) });
    void document.querySelector<HTMLAudioElement>("audio[data-clip-active]")!.play().catch(() => {});
  });
  await page.waitForTimeout(1200);
  const stopped = (await state(page)).paused;
  check("a passage starting by itself on return is stopped", stopped, stopped ? "paused" : `playing (userActivation ${activation})`);
  // The finger's own play, well inside the same moment after the return.
  await page.evaluate(() => {
    delete (navigator as unknown as { userActivation?: unknown }).userActivation;
  });
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(2500);
  const plays = await moving(page);
  check("and the tap after it plays", plays, plays ? "sounding" : await clip<string>(page, "debug"));
  await swipe(page);
  await page.waitForTimeout(1500);
  const log = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => (localStorage.getItem(k) ?? "").includes('"what":"touch"'));
    return key ? (JSON.parse(localStorage.getItem(key)!) as { what: string; detail?: string }[]).map((l) => `${l.what} ${l.detail ?? ""}`) : [];
  });
  const has = (text: string) => log.some((l) => l.includes(text));
  check("the audio log names the touches and what was stopped", has("tap: pause") && has("tap: play") && has("swipe down to passage") && has("unasked play stopped") && has("discover back:"),
    ["tap: pause", "tap: play", "swipe down to passage", "unasked play stopped", "discover back:"].filter((t) => !has(t)).join(", ") || "tap, swipe, return and the stop are all there");
}

async function main() {
  const browser = await launchWebKit();
  const context = await browser.newContext({ ...devices["iPhone 15"] });
  await context.addCookies([{ name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE }]);
  // tsx's keepNames wraps functions in `__name`, which the page lacks.
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  const res = await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  if (res.status() >= 400) throw new Error(`Couldn't sign in through /api/dev/as (${res.status()}) — is this the dev server?`);
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(4000);
  await page.locator("nav a[href='/discover']").first().tap();
  await page.waitForSelector("section[data-index='0'] [data-meaning]");
  await page.waitForTimeout(2500);
  if (!(await moving(page))) {
    await page.touchscreen.tap(150, 300);
    await page.waitForTimeout(2500);
  }
  for (const lose of ["evict", "kill"] as const)
    for (const when of ["away", "back"] as const)
      for (const then of ["tap", "swipe"] as const) {
        const name = `${lose}-${when}-${then}`;
        if (only.length === 0 || only.some((o) => name.includes(o))) await scenario(page, lose, when, then);
      }
  if (only.length === 0 || only.includes("unasked")) await unasked(page);
  // Last, since it can't be undone: the check before a play sees nothing,
  // so only the watch on the clock (`guardClip`) is left to bring sound.
  await clip(page, "blind");
  for (const then of ["tap", "swipe"] as const)
    if (only.length === 0 || only.some((o) => `unseen-${then}`.includes(o))) await scenario(page, "evict", "back", then, true);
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
