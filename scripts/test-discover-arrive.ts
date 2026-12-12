/**
 * Arriving on Discover, and turning its pages (components/discover-feed.tsx,
 * components/player-bar.tsx). The owner, Dec 4 2026: going from Home to
 * Discover "the thing at the bottom, it doesn't transfer properly"; the ayah
 * "starts all white, and then like 0.1 seconds later becomes like grayish";
 * and the swipe should be "similar to Instagram where you don't fully scroll
 * until you go to a specific amount".
 *
 * Read frame by frame in Playwright's WebKit at iPhone size, against the dev
 * server:
 *
 *   pnpm test:discover-arrive
 *
 * Each check was seen to fail on the code before the fix: the feed's foot
 * 4.5px off the tabs for two frames, the bar's 71px gone in one, every word
 * of a waiting ayah white (then, Dec 5, its first word white), a slow drag of a third of the screen turning the
 * page.
 */
import { devices, type Page } from "playwright";
import sharp from "sharp";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";

let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(58)} ${detail}`);
}

type Frame = { ms: number; bar: number; gap: number | null; op: number | null; white: number | null; words: boolean | null; lit: boolean; scene: string | null; sceneOp: number | null };

/** Starts writing down every frame from now: the bar's height, the feed's foot against the tabs, the words' colours. */
async function record(page: Page) {
  await page.evaluate(() => {
    const frames: Frame[] = [];
    (window as unknown as { __frames: Frame[] }).__frames = frames;
    type Frame = { ms: number; bar: number; gap: number | null; op: number | null; white: number | null; words: boolean | null; lit: boolean; scene: string | null; sceneOp: number | null };
    const t0 = performance.now();
    const f = () => {
      const feed = document.querySelector<HTMLElement>("[data-feed]");
      const nav = document.querySelector<HTMLElement>("[data-bottom-stack] nav")!;
      const words = [...document.querySelectorAll<HTMLElement>("section[data-index] [data-word]")].filter(
        (w) => w.closest("section")!.getBoundingClientRect().top === feed?.getBoundingClientRect().top,
      );
      const shown = [...document.querySelectorAll<HTMLElement>("section[data-index]")].find(
        (x) => feed && Math.abs(x.getBoundingClientRect().top - feed.getBoundingClientRect().top) < 1,
      );
      const img = shown?.querySelector<HTMLImageElement>("img[data-scene]") ?? null;
      frames.push({
        ms: performance.now() - t0,
        bar: document.querySelector<HTMLElement>("[data-player-bar]")?.getBoundingClientRect().height ?? 0,
        gap: feed ? nav.getBoundingClientRect().top - feed.getBoundingClientRect().bottom : null,
        op: feed ? Number(getComputedStyle(feed).opacity) : null,
        // Words at full white: alpha 1 of the text colour.
        white: words.length ? words.filter((w) => !/\/|rgba/.test(getComputedStyle(w).color)).length : null,
        words: words.length ? words[0].parentElement!.hasAttribute("data-words") : null,
        lit: !!document.querySelector("section[data-index] [data-lit]"),
        scene: img ? img.getAttribute("src") : null,
        sceneOp: img ? Number(getComputedStyle(img).opacity) : null,
      });
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
}
const frames = (page: Page) => page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);

/** A finger on the pager: down at `y0`, to `y1` in `steps` moves `everyMs` apart, held `restMs`, lifted. */
function drag(page: Page, y0: number, y1: number, steps: number, everyMs: number, restMs = 0) {
  return page.evaluate(async ([y0, y1, steps, everyMs, restMs]) => {
    const pager = document.querySelector<HTMLElement>("[data-pager]")!;
    const at = (type: string, y: number) =>
      pager.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: 190, clientY: y, bubbles: true }));
    at("pointerdown", y0);
    for (let i = 1; i <= steps; i++) {
      await new Promise((r) => setTimeout(r, everyMs));
      at("pointermove", y0 + ((y1 - y0) * i) / steps);
    }
    if (restMs) await new Promise((r) => setTimeout(r, restMs));
    at("pointerup", y1);
  }, [y0, y1, steps, everyMs, restMs]);
}
const onScreen = (page: Page) =>
  page.evaluate(() => {
    const feed = document.querySelector<HTMLElement>("[data-feed]")!.getBoundingClientRect();
    const s = [...document.querySelectorAll<HTMLElement>("section[data-index]")].find((x) => Math.abs(x.getBoundingClientRect().top - feed.top) < 1);
    return s ? Number(s.dataset.index) : -1;
  });

async function main() {
  const browser = await launchWebKit({ headless: !process.argv.includes("--headed") });
  const context = await browser.newContext({ ...devices["iPhone 15"] });
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  const res = await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  if (res.status() >= 400) throw new Error(`Couldn't sign in through /api/dev/as (${res.status()}) — is this the dev server?`);
  // The peek that teaches the swipe moves the slides by itself: not here.
  await context.addInitScript({ content: "try { localStorage.setItem('layl:discover-swiped', '1') } catch {}" });

  // ---- Home, with a recitation in the bar, to Discover --------------------
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(4000);
  await page.locator("button[aria-label^='Resume']").first().tap();
  await page.waitForSelector("[data-player-bar]");
  await page.waitForTimeout(1500);
  const barBefore = await page.evaluate(() => document.querySelector<HTMLElement>("[data-player-bar]")!.getBoundingClientRect().height);
  await record(page);
  await page.waitForTimeout(200);
  await page.locator("nav a[href='/discover']").first().tap();
  await page.waitForSelector("section[data-index] [data-lit]", { timeout: 15_000 });
  await page.waitForTimeout(600);
  const seen = await frames(page);
  const fed = seen.filter((f) => f.gap !== null);
  const worst = Math.max(...fed.map((f) => Math.abs(f.gap!)));
  check("the feed's foot is on the tabs from its first frame", fed.length > 0 && worst < 1,
    `${worst.toFixed(1)}px off at worst over ${fed.length} frames`);
  // Nothing of the screen the tab was tapped on shows through the feed: it
  // faded in over 180ms for a few hours on Dec 5 2026, and for those frames
  // Search's faces and rows sat under the ayah (the owner: "not really the
  // best").
  const faint = fed.filter((f) => (f.op ?? 1) < 0.999).length;
  check("the feed is whole from its first frame, nothing showing through", fed.length > 0 && faint === 0,
    `${faint} of ${fed.length} frames see-through`);
  // The night scene is the passage's own from the feed's first frame (the
  // owner, Dec 11 2026: opening Discover it showed one background "then
  // switches like 0.5 seconds later"). The picture was asked for only once
  // the slide was drawn, so the plain glow sat there while it loaded and the
  // scene faded in over it, 700ms.
  const sceneFrames = fed.filter((f) => f.scene !== null);
  const srcs = new Set(sceneFrames.map((f) => f.scene));
  const dim = sceneFrames.filter((f) => (f.sceneOp ?? 0) < 0.99).length;
  check("the scene is there whole from the feed's first frame", sceneFrames.length > 0 && sceneFrames.length === fed.length && dim === 0 && srcs.size === 1,
    `${dim} of ${fed.length} frames without it whole, ${srcs.size} picture(s), first ${sceneFrames[0]?.sceneOp?.toFixed(2) ?? "none"}`);
  // Folding: heights strictly between open and shut are frames of it moving.
  const between = seen.filter((f) => f.bar > 1 && f.bar < barBefore - 1).length;
  const shut = seen[seen.length - 1].bar;
  check("the mini player folds away, not gone in a frame", barBefore > 40 && between >= 4 && shut < 0.5,
    `${barBefore.toFixed(0)}px before, ${between} frames on the way, ${shut.toFixed(1)}px at rest`);

  // ---- the night scene moves, and can be seen to ---------------------------
  // The owner, Dec 5 2026, a day after the scenes were made to drift: "i dont
  // see animations", then "it looks like it moving a lil but its not
  // noticeable". It ran, and was too little to see: the picture's far corner
  // went 1.6px in the first three seconds of a passage (a 24s ease-in-out
  // from rest spends its opening nearly still, which is when anyone looks).
  // Read off the picture's own box, the first three seconds of recitation.
  const corner = () =>
    page.evaluate(() => {
      const feed = document.querySelector<HTMLElement>("[data-feed]")!.getBoundingClientRect();
      const s = [...document.querySelectorAll<HTMLElement>("section[data-index]")].find((x) => Math.abs(x.getBoundingClientRect().top - feed.top) < 1);
      const r = s?.querySelector<HTMLElement>("img[data-scene]")?.getBoundingClientRect();
      return r ? { x: r.left, y: r.bottom, top: r.top, left: r.left, right: r.right, bottom: r.bottom, w: feed.width, h: feed.bottom } : null;
    });
  const c0 = await corner();
  await page.waitForTimeout(3000);
  const c1 = await corner();
  const went = c0 && c1 ? Math.hypot(c1.x - c0.x, c1.y - c0.y) : 0;
  check("the scene travels far enough to see in a passage's first 3s", went >= 9, `${went.toFixed(1)}px at its far corner`);
  // …and never far enough to show the glow under it at an edge.
  const covers = !!c1 && c1.left <= 0.5 && c1.top <= 0.5 && c1.right >= c1.w - 0.5;
  check("the scene still covers the slide edge to edge", covers, c1 ? `left ${c1.left.toFixed(1)}, top ${c1.top.toFixed(1)}, right ${(c1.right - c1.w).toFixed(1)} past the edge` : "no scene");

  // ---- the words, before the recitation has reached them -------------------
  // A slide waiting under the one on screen is an ayah not yet reached, held
  // still: what it shows is what a passage opens on. Swiped through until one
  // comes up that is lit word by word once playing (most of a dev library
  // has no measured words), and judged on how it looked while it waited.
  const wordsOf = (index: number) =>
    page.evaluate((index) => {
      const words = [...document.querySelectorAll<HTMLElement>(`section[data-index='${index}'] [data-word]`)];
      if (!words.length) return null;
      return {
        dimmed: words[0].parentElement!.hasAttribute("data-words"),
        // Full white is the text colour with no alpha.
        white: words.filter((w) => !/\/|rgba/.test(getComputedStyle(w).color)).length,
        of: words.length,
        lit: !!words[0].closest("[data-lit]"),
      };
    }, index);
  let judged = false;
  for (let i = 0; i < 25 && !judged; i++) {
    const next = (await onScreen(page)) + 1;
    const waiting = await wordsOf(next);
    await drag(page, 480, 180, 10, 12);
    await page.waitForFunction((n) => !!document.querySelector(`section[data-index='${n}'] [data-lit]`), next, { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(500);
    const playing = await wordsOf(next);
    if (!waiting || !playing?.dimmed || waiting.of < 2) continue;
    judged = true;
    // Every word grey, none white: a white first word read as a flash
    // before the glow (the owner, Dec 5 2026: "just start off with the gray").
    check("an ayah lit word by word waits as it will be read", !waiting.lit && waiting.dimmed && waiting.white === 0,
      `before it was reached: ${waiting.white} of ${waiting.of} words white, the rest ${waiting.dimmed ? "sat back" : "not sat back"}`);
  }
  if (!judged) check("an ayah lit word by word waits as it will be read", false, "no passage with measured words in 25 swipes");

  // ---- turning the page ----------------------------------------------------
  const h = await page.evaluate(() => document.querySelector<HTMLElement>("[data-pager]")!.clientHeight);
  let at = await onScreen(page);
  // A third of the screen, slowly, and held before letting go: back.
  await drag(page, 500, 500 - Math.round(h * 0.33), 20, 30, 160);
  await page.waitForTimeout(500);
  check("a slow drag of a third of the screen goes back", (await onScreen(page)) === at, `on ${await onScreen(page)}, was ${at}`);
  // Past half, as slowly: turns.
  await drag(page, 560, 560 - Math.round(h * 0.6), 30, 30, 160);
  await page.waitForTimeout(500);
  check("a slow drag past half the screen turns", (await onScreen(page)) === at + 1, `on ${await onScreen(page)}, was ${at}`);
  at = await onScreen(page);
  // A short flick: 90px in 60ms, lifted moving.
  await drag(page, 480, 390, 6, 10);
  await page.waitForTimeout(500);
  check("a short flick turns", (await onScreen(page)) === at + 1, `on ${await onScreen(page)}, was ${at}`);
  at = await onScreen(page);
  // Fast there, then the finger stops before it lifts: not a flick.
  await drag(page, 480, 390, 6, 10, 250);
  await page.waitForTimeout(500);
  check("a quick move that stops before lifting goes back", (await onScreen(page)) === at, `on ${await onScreen(page)}, was ${at}`);

  // ---- leaving, to a tab that has to be fetched ---------------------------
  // The tab is lit, and the mini player opens, from the tap; the page comes
  // in under it. It all waited on the address: on the production build with
  // page requests held 400ms, 270-330ms after the tap with Discover still
  // lit and nothing moving, then the page cut in and the bar rose over it
  // (Dec 5 2026). Held here too, so the wait is there to be seen.
  await page.route((u) => u.searchParams.has("_rsc"), async (r) => {
    await new Promise((x) => setTimeout(x, 400));
    await r.continue().catch(() => {});
  });
  await page.evaluate(() => {
    type Leave = { ms: number; path: string; lit: string | null; bar: number };
    const out: Leave[] = [];
    (window as unknown as { __leave: Leave[] }).__leave = out;
    const t0 = performance.now();
    const f = () => {
      out.push({
        ms: performance.now() - t0,
        path: location.pathname,
        lit: document.querySelector("[data-bottom-stack] nav a[aria-current]")?.getAttribute("href") ?? null,
        bar: document.querySelector<HTMLElement>("[data-player-bar]")?.getBoundingClientRect().height ?? 0,
      });
      if (performance.now() - t0 < 2500) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await page.locator("nav a[href='/library']").first().tap();
  await page.waitForTimeout(2600);
  const left = await page.evaluate(() => (window as unknown as { __leave: { ms: number; path: string; lit: string | null; bar: number }[] }).__leave);
  const waiting = left.filter((f) => f.path === "/discover");
  const ack = waiting.find((f) => f.lit === "/library" && f.bar > 1);
  const arrived = left.find((f) => f.path === "/library");
  check("leaving, the tab lights and the bar opens before the page is in", !!ack && !!arrived,
    ack ? `at ${ack.ms.toFixed(0)}ms, the page at ${arrived?.ms.toFixed(0)}ms` : `nothing moved in ${waiting.length} frames before the page (at ${arrived?.ms.toFixed(0) ?? "never"}ms)`);

  // ---- the picture still on its way --------------------------------------
  // The owner, Dec 12 2026, the day after the scene was fetched ahead: "it
  // shows another background for a sec before getting to the background
  // that's set". Ahead is not enough on a phone's network or the first open
  // after a deploy: the slide showed the surah's glow and the scene faded in
  // a second or more later. Here the pictures take 2.5s; the sky above the
  // words, read the moment the slide is drawn, must already be the scene's.
  // Before the inline copy: 6.7 and 10.3 of 255 apart; with it, 0.4 to 0.8.
  {
    const cold = await browser.newContext({ ...devices["iPhone 15"] });
    await cold.addInitScript({ content: "window.__name = (f) => f; try { localStorage.setItem('layl:discover-swiped', '1') } catch {}" });
    await cold.route("**/discover-scenes/**", async (r) => {
      await new Promise((x) => setTimeout(x, 2500));
      await r.continue();
    });
    const p = await cold.newPage();
    await p.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
    await p.goto(`${BASE}/`);
    await p.waitForTimeout(1200);
    await p.locator("nav a[href='/discover']").first().tap();
    await p.waitForSelector("section[data-index] [data-word]", { timeout: 20_000 });
    // The background alone: the words are drawn after the slide, and a long
    // ayah reaching up into the sky read as a different background.
    const bare = "[data-feed] section[data-index] > :not([aria-hidden]) { visibility: hidden !important }";
    const shot = async () => {
      const tag = await p.addStyleTag({ content: bare });
      const png = await p.screenshot();
      await tag.evaluate((t) => (t as Element).remove());
      return png;
    };
    const early = await shot();
    await p.waitForTimeout(4000);
    const late = await shot();
    const sky = async (buf: Buffer) => {
      const img = sharp(buf);
      const m = await img.metadata();
      const { data } = await img
        .extract({ left: 0, top: Math.round(m.height! * 0.12), width: m.width!, height: Math.round(m.height! * 0.5) })
        .resize(8, 4, { fit: "fill" })
        .raw()
        .toBuffer({ resolveWithObject: true });
      return [...data];
    };
    const [a, b] = [await sky(early), await sky(late)];
    const apart = a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
    check("the scene is the slide's own before its picture is in", apart < 3, `${apart.toFixed(1)} of 255 apart, drawn vs 4s later`);
    await cold.close();
  }

  await browser.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
