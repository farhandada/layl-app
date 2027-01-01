/**
 * The phone checks: the app driven in WebKit — Safari's engine — at iPhone
 * size, touch and all, by script, with every answer measured off the page.
 *
 *   pnpm test:phone                 every check, headless
 *   pnpm test:phone repeat english  only those
 *   pnpm test:phone --headed        watch it
 *   PHONE_SURAH=26 PHONE_BASE_URL=http://localhost:3000 pnpm test:phone
 *
 * Why this exists (Nov 2026): phone behaviour was being checked by tapping
 * the iOS Simulator and asking the owner to listen, and the Simulator on this
 * Mac plays no audio at all — iOS loads a recitation and its audio service
 * fails ("Failed to allocate AVSystemController"), so nothing that depends on
 * playback could be seen there. WebKit here plays (muted), its timeupdate
 * comes at Safari's quarter-second pace, and a script can watch every frame,
 * which no pair of eyes can.
 *
 * What it cannot stand in for: iOS itself — a locked phone, the lock screen,
 * the installed home-screen app, real network. Those stay on the iPhone.
 *
 * Needs the dev server (it signs in through /api/dev/as, which exists only
 * there) and a surah in the local library with an ayah timeline. Writes
 * nothing: it plays, reads and toggles, and the only state it leaves is the
 * English preference in its own throwaway browser profile.
 */
import { devices, type Browser, type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";
import { MIN_BREAK_SECONDS, type ConfirmedBreak } from "../lib/gap-skip";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const SURAH = Number(process.env.PHONE_SURAH ?? 26);
/** A surah with a recording that has a rakah break in it, for `breaks`. */
const BREAK_SURAH = Number(process.env.PHONE_BREAK_SURAH ?? 2);
/** And one with a timeline and no break at all, which is most of them. */
const PLAIN_SURAH = Number(process.env.PHONE_PLAIN_SURAH ?? 55);
const args = process.argv.slice(2);
const headed = args.includes("--headed");
const only = args.filter((a) => !a.startsWith("--"));
const DEVICE = devices["iPhone 15"];

type Ayah = { ayah: number; startSeconds: number; endSeconds: number };

let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(52)} ${detail}`);
}

async function signedInPage(browser: Browser, opts: { js?: boolean } = {}): Promise<Page> {
  const context = await browser.newContext({ ...DEVICE, javaScriptEnabled: opts.js ?? true });
  // The phone's time zone, as components/time-zone-cookie.tsx sets it.
  await context.addCookies([{ name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE }]);
  // tsx compiles this file with esbuild's keepNames, which wraps named
  // functions in a `__name` helper — and functions handed to page.evaluate
  // carry that call into the page, where nothing defines it.
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  const res = await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  if (res.status() >= 400) throw new Error(`Couldn't sign in through /api/dev/as (${res.status()}) — is this the dev server?`);
  // The request context's cookie lands in the page's context.
  return page;
}

/** Home, with JavaScript off: what the first paint can show before any fetch. */
async function checkStreakFirstPaint(browser: Browser) {
  const page = await signedInPage(browser, { js: false });
  await page.goto(`${BASE}/`);
  const label = await page.locator('button[aria-label$="Open streak."]').first().getAttribute("aria-label").catch(() => null);
  check("streak is in the first paint, before any script", Boolean(label), label ?? "only the blank card");
  await page.context().close();
}

/**
 * Home's "See all" on On repeat lands on that list on the account screen, not
 * at the top of the page. Next's own jump to the #hash missed it: the page
 * streams in behind its loading skeleton, which has no such section
 * (Nov 2026, seen in the Simulator). components/scroll-to-hash.tsx lands it.
 */
async function checkSeeAllLands(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/`);
  const link = page.locator('main a[href="/account#most-played"]');
  // Waited for, not counted at once: Home streams in, and counting before it
  // had read "no See all" on one run in four.
  const found = await link
    .first()
    .waitFor({ timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  if (!found) {
    check("See all lands on the account's On repeat", false, "no See all on Home (nothing played?)");
    await page.context().close();
    return;
  }
  await link.scrollIntoViewIfNeeded();
  await link.tap();
  await page.waitForURL(/\/account#most-played$/);
  await page.locator("#most-played").waitFor();
  await page.waitForTimeout(800);
  const top = await page.evaluate(() => Math.round(document.getElementById("most-played")!.getBoundingClientRect().top));
  check("See all lands on the account's On repeat", top >= 0 && top < 120, `section top at ${top}px`);
  await page.context().close();
}

/**
 * Plays the first recitation on the surah page that has a timeline, and
 * opens Follow along. Not every recording has one (a stream with no
 * published or measured timings), and those draw no Follow along card.
 */
async function openFollowAlong(page: Page): Promise<{ trackId: string; ayat: Ayah[] }> {
  const found = await playWithTimeline(page);
  await page.getByText("Follow along", { exact: true }).tap();
  await page.locator("[data-ayah]").first().waitFor();
  // PHONE_SHOT=<file.png> keeps a picture of follow-along as it opened,
  // for looking at a change to its type or its header.
  if (process.env.PHONE_SHOT) {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: process.env.PHONE_SHOT });
  }
  return found;
}

/** A recitation of SURAH with a timeline, playing muted, the full player open. */
async function playWithTimeline(page: Page, surah = SURAH): Promise<{ trackId: string; ayat: Ayah[] }> {
  await page.goto(`${BASE}/surah/${surah}`);
  // By name, read once: a row that starts playing is renamed "Pause …", which
  // shifts every index after it.
  const labels = await page.locator('button[aria-label^="Play "]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));
  // The player asks for a track's ayat more than once (bar, sheet), so a
  // late answer for the track tapped before can arrive after the next tap:
  // judge only the newest track asked about.
  const asked: string[] = [];
  page.on("request", (r) => {
    const m = r.url().match(/\/api\/tracks\/([^/]+)\/ayat/);
    if (m) asked.push(m[1]);
  });
  for (const label of labels) {
    const from = asked.length;
    const button = page.locator(`button[aria-label="${label}"]`);
    if ((await button.count()) !== 1) continue;
    await button.tap();
    const deadline = Date.now() + 15_000;
    while (asked.length === from && Date.now() < deadline) await page.waitForTimeout(200);
    if (asked.length === from) continue;
    const id = asked[asked.length - 1];
    const res = await page.request.get(`${BASE}/api/tracks/${id}/ayat`);
    if (!res.ok()) continue;
    const body = await res.json().catch(() => null);
    const ayat: Ayah[] = (body?.ayat ?? body?.timeline?.ayat ?? []).filter((a: Ayah) => a.ayah > 0);
    if (ayat.length < 10) continue;
    const trackId = id;
    await page.waitForFunction(() => {
      const a = document.querySelector("audio");
      return a && !a.paused && a.currentTime > 0.2;
    }, null, { timeout: 30_000 });
    await page.evaluate(() => {
      document.querySelector("audio")!.muted = true;
    });
    await page.locator('button[aria-label="Open now playing"]').tap();
    await page.locator("[data-card-focus]").waitFor();
    return { trackId, ayat };
  }
  throw new Error(`No recitation of surah ${SURAH} in this library has a timeline; set PHONE_SURAH.`);
}

/** The ayah at index i of the list, tapped — which seeks there. */
async function goToAyah(page: Page, ayah: number) {
  await page.locator(`[data-ayah="${ayah}"] button`).tap();
  await page.waitForTimeout(400);
}

/**
 * Turning English on or off keeps the ayah being read where it is. The
 * control is the scroll the list had to absorb: without it the same text
 * would have moved by that much.
 */
async function checkEnglishKeepsPlace(page: Page, ayat: Ayah[]) {
  const target = ayat[Math.min(12, ayat.length - 1)].ayah;
  await goToAyah(page, target);
  await page.evaluate(() => document.querySelector("audio")!.pause());
  await page.waitForTimeout(300);
  const toggle = page.locator('button[aria-label$="English meaning"]');
  for (let pass = 0; pass < 2; pass++) {
    const before = await page.evaluate((n) => {
      const li = document.querySelector<HTMLElement>(`[data-ayah="${n}"]`)!;
      const list = li.closest<HTMLElement>(".overflow-y-auto")!;
      return { top: li.getBoundingClientRect().top, scroll: list.scrollTop };
    }, target);
    const label = await toggle.getAttribute("aria-label");
    await toggle.tap();
    await page.waitForTimeout(400);
    const after = await page.evaluate((n) => {
      const li = document.querySelector<HTMLElement>(`[data-ayah="${n}"]`)!;
      const list = li.closest<HTMLElement>(".overflow-y-auto")!;
      return { top: li.getBoundingClientRect().top, scroll: list.scrollTop };
    }, target);
    const moved = Math.abs(after.top - before.top);
    const absorbed = Math.abs(after.scroll - before.scroll);
    check(
      `${label === "Show English meaning" ? "English on" : "English off"}: ayah ${target} keeps its place`,
      moved <= 2 && absorbed > 100,
      `moved ${moved.toFixed(1)}px; ${absorbed}px of text above it absorbed`,
    );
  }
}

/**
 * Repeat 3x: every jump back lands before the ayah's end (which is 0.12s
 * before the next ayah's first sound), the repeated ayah is lit on every
 * frame, the page never scrolls, and it is three passes.
 */
async function checkRepeat(page: Page, ayat: Ayah[]) {
  // A short ayah mid-surah, so three passes take seconds, not minutes.
  const pick =
    ayat.slice(4).find((a) => a.endSeconds - a.startSeconds >= 3 && a.endSeconds - a.startSeconds <= 9) ?? ayat[4];
  const length = pick.endSeconds - pick.startSeconds;
  await goToAyah(page, pick.ayah);
  await page.evaluate(() => document.querySelector("audio")!.play());
  await page.waitForTimeout(300);

  await page.evaluate(() => {
    const w = window as unknown as { __rec: [number, string | undefined, number][]; __tu: number[] };
    const a = document.querySelector("audio")!;
    const list = document.querySelector("[data-ayah]")!.closest<HTMLElement>(".overflow-y-auto")!;
    w.__rec = [];
    w.__tu = [];
    a.addEventListener("timeupdate", () => w.__tu.push(performance.now()));
    const tick = () => {
      // The lit ayah carries `data-lit` (components/follow-along.tsx).
      const lit = document.querySelector<HTMLElement>("[data-ayah][data-lit]")?.dataset.ayah;
      w.__rec.push([a.currentTime, lit, list.scrollTop]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // Repeat opens its counts in a sheet; 3x is one more tap.
  await page.locator('button[aria-label="Repeat this ayah"]').tap();
  await page.locator('button[aria-label="3 times"]').tap();
  await page.waitForTimeout((length * 3 + 2.5) * 1000);

  const { rec, tu } = await page.evaluate(() => {
    const w = window as unknown as { __rec: [number, string | undefined, number][]; __tu: number[] };
    return { rec: w.__rec, tu: w.__tu };
  });
  await page.evaluate(() => document.querySelector("audio")!.pause());

  const jumps: number[] = [];
  for (let i = 1; i < rec.length; i++) if (rec[i][0] < rec[i - 1][0] - 0.5) jumps.push(i);
  const pastEnd = jumps.map((i) => Math.round((rec[i - 1][0] - pick.endSeconds) * 1000));
  const lastJump = jumps.at(-1) ?? 0;
  const during = rec.slice(rec.findIndex((r) => r[0] >= pick.startSeconds), lastJump + 1);
  const wrongLit = during.filter((r) => r[0] >= pick.startSeconds && r[1] !== String(pick.ayah)).length;
  const scrolls = new Set(during.map((r) => Math.round(r[2])));
  const gaps = tu.slice(1).map((t, i) => t - tu[i]).filter((g) => g > 0 && g < 1000).sort((x, y) => x - y);
  const cadence = gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)]) : NaN;

  console.log(`      ayah ${pick.ayah}, ${pick.startSeconds.toFixed(2)}-${pick.endSeconds.toFixed(2)}s; timeupdate every ${cadence}ms`);
  check("repeat 3x plays three passes", jumps.length === 2, `${jumps.length + 1} passes`);
  check(
    "every jump back lands before the next ayah",
    pastEnd.length > 0 && pastEnd.every((ms) => ms <= 0),
    pastEnd.map((ms) => `${ms > 0 ? "+" : ""}${ms}ms`).join(", ") + " against the ayah's end",
  );
  check("the repeated ayah is lit on every frame", wrongLit === 0, `${wrongLit} of ${during.length} frames lit another`);
  check("the page does not scroll during the repeat", scrolls.size === 1, `${scrolls.size} scroll positions`);
}

/**
 * A passage, chosen on the page (the owner's pick, Dec 22 2026): the box
 * starts on the ayah being recited, a tap stretches or shortens it, a dot is
 * dragged, the page is scrolled under the sheet and never moves by itself.
 * Then it loops first ayah to last, a tap inside it carries on repeating and
 * one outside it ends it.
 */
async function checkPassage(page: Page, ayat: Ayah[], trackId: string) {
  // Three short ayat in a row with room either side.
  const at = ayat.findIndex((a, i) => i >= 4 && i + 4 < ayat.length && ayat[i + 2].endSeconds - a.startSeconds < 26 && ayat[i + 2].endSeconds - a.startSeconds > 6);
  const [first, middle, last] = ayat.slice(at, at + 3);
  const next = ayat[at + 3];
  const row = (n: number) => page.locator(`[data-ayah="${n}"] > button`);
  const state = () =>
    page.evaluate(() => {
      const list = document.querySelector("[data-ayah]")?.closest<HTMLElement>(".overflow-y-auto");
      const a = document.querySelector("audio")!;
      return {
        box: document.querySelector<HTMLElement>("[data-passage]")?.dataset.passage ?? null,
        title: document.querySelector("[role=dialog]")?.getAttribute("aria-label") ?? null,
        scroll: Math.round(list?.scrollTop ?? 0),
        time: a.currentTime,
        playing: !a.paused,
        dots: Array.from(document.querySelectorAll<HTMLElement>("[data-edge]")).filter((d) => getComputedStyle(d).visibility === "visible").map((d) => d.getBoundingClientRect().width),
        chip: document.querySelector('footer button[aria-label^="Repeat"]')?.getAttribute("aria-label") ?? "",
      };
    });
  const open = async () => {
    await page.locator('footer button[aria-label^="Repeat"]').tap();
    await page.waitForTimeout(700);
  };

  await goToAyah(page, middle.ayah);
  await page.evaluate(() => document.querySelector("audio")!.pause());
  await page.waitForTimeout(700);
  await open();
  let s = await state();
  check("passage: Repeat opens on the ayah being recited", s.box === `${middle.ayah}-${middle.ayah}` && s.title === `Repeat ayah ${middle.ayah}`, `${s.box}, "${s.title}"`);
  check("passage: two dots, 44px to the thumb", s.dots.length === 2 && s.dots.every((w) => w >= 44), s.dots.join(", "));
  const before = s;
  await row(first.ayah).tap();
  await row(last.ayah).tap();
  await page.waitForTimeout(400);
  s = await state();
  check("passage: a tap either side takes both in", s.box === `${first.ayah}-${last.ayah}` && s.title === `Repeat ayah ${first.ayah} to ${last.ayah}`, `${s.box}, "${s.title}"`);
  check("passage: choosing neither seeks nor scrolls", Math.abs(s.time - before.time) < 0.05 && s.scroll === before.scroll, `${(s.time - before.time).toFixed(2)}s, ${s.scroll - before.scroll}px`);
  const sitting = () => page.evaluate(([f, l]) => {
    const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
    const b = r("[data-passage]");
    return [b.top - r(`[data-ayah="${f}"]`).top, r(`[data-ayah="${l}"]`).bottom - b.bottom].map(Math.round);
  }, [first.ayah, last.ayah]);
  const sits = await sitting();
  check("passage: the box is round those ayat", sits.every((d) => d === 4), sits.join(", "));

  // A dot dragged down an ayah, and back.
  const dot = async (edge: string) => (await page.locator(`[data-edge="${edge}"]`).boundingBox())!;
  const drag = async (edge: string, to: number) => {
    const b = await dot(edge);
    const target = (await page.locator(`[data-ayah="${to}"]`).boundingBox())!;
    const x = b.x + b.width / 2;
    await page.mouse.move(x, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, b.y + b.height / 2 + 10, { steps: 2 });
    await page.mouse.move(x, target.y + target.height / 2 + (edge === "to" ? 6 : -6), { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
  };
  await drag("to", middle.ayah);
  s = await state();
  check("passage: a dot dragged up shortens it", s.box === `${first.ayah}-${middle.ayah}`, `${s.box}`);
  await row(last.ayah).tap();
  await row(middle.ayah).tap();
  s = await state();
  check("passage: a tap inside makes it shorter", s.box === `${first.ayah}-${middle.ayah}`, `${s.box}`);
  await row(last.ayah).tap();

  // Scrolled well away under the open sheet, and left there past the six
  // seconds that hand the page back to the recitation.
  // (Mobile WebKit takes no wheel here; what is under a finger is asked.)
  const reached = await page.evaluate((n) => {
    const list = document.querySelector<HTMLElement>("[data-ayah]")!.closest<HTMLElement>(".overflow-y-auto")!;
    const r = document.querySelector(`[data-ayah="${n}"]`)!.getBoundingClientRect();
    const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    list.scrollTop += 900;
    return list.contains(under);
  }, middle.ayah);
  check("passage: a finger on the text reaches the text", reached, "");
  await page.waitForTimeout(500);
  const scrolled = await state();
  // Playing on into the next ayah, which is what would bring the page back.
  await page.evaluate((t) => {
    const a = document.querySelector("audio")!;
    a.currentTime = t;
    void a.play();
  }, middle.endSeconds - 2);
  await page.waitForTimeout(7000);
  s = await state();
  check("passage: the page scrolls under the sheet and stays", scrolled.scroll - before.scroll > 300 && s.scroll === scrolled.scroll && s.title !== null, `${scrolled.scroll - before.scroll}px, then ${s.scroll - scrolled.scroll}px by itself`);

  await page.evaluate((t) => {
    const a = document.querySelector("audio")!;
    a.pause();
    a.currentTime = t;
  }, middle.startSeconds + 0.5);
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const w = window as unknown as { __rec: [number, string | undefined][]; __stop?: boolean };
    const a = document.querySelector("audio")!;
    w.__rec = [];
    w.__stop = false;
    const tick = () => {
      w.__rec.push([a.currentTime, document.querySelector<HTMLElement>("[data-ayah][data-lit]")?.dataset.ayah]);
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.locator('button[aria-label="3 times"]').tap();
  const length = last.endSeconds - first.startSeconds;
  await page.waitForTimeout(1200);
  s = await state();
  check("passage: chosen, the sheet and dots go and the block stays", s.title === null && s.dots.length === 0 && s.box === `${first.ayah}-${last.ayah}`, `${s.title}, ${s.dots.length} dots, ${s.box}`);
  check("passage: the chip says what repeats", s.chip.startsWith(`Repeating ayah ${first.ayah} to ${last.ayah} 3 times`), s.chip);
  await page.waitForTimeout((length * 2 + 1) * 1000);
  const rec = await page.evaluate(() => {
    const w = window as unknown as { __rec: [number, string | undefined][]; __stop?: boolean };
    w.__stop = true;
    return w.__rec;
  });
  const from = rec.findIndex((r) => Math.abs(r[0] - first.startSeconds) < 0.2);
  const run = rec.slice(from);
  const jumps = run.map((r, i) => (i && r[0] < run[i - 1][0] - 1 ? i : 0)).filter(Boolean);
  check("passage: paused, choosing a count plays it", s.playing, "");
  check("passage: starts at its first ayah", from >= 0, `frame ${from}`);
  check("passage: goes round, first ayah to last", jumps.length === 2 && jumps.every((i) => Math.abs(run[i][0] - first.startSeconds) < 0.3), `${jumps.length} jumps back`);
  check("passage: every jump lands before the next ayah", jumps.every((i) => run[i - 1][0] <= last.endSeconds), jumps.map((i) => `${Math.round((run[i - 1][0] - last.endSeconds) * 1000)}ms`).join(", "));
  const wrong = run.filter((r) => {
    const inIt = [first, middle, last].find((a) => r[0] >= a.startSeconds + 0.05 && r[0] < a.endSeconds - 0.08);
    return inIt ? r[1] !== String(inIt.ayah) : r[1] !== undefined && ![first, middle, last].some((a) => String(a.ayah) === r[1]);
  });
  check("passage: the ayah being recited is the one lit", wrong.length === 0 && run.length > 60, `${wrong.length} of ${run.length} frames`);

  await row(middle.ayah).tap();
  await page.waitForTimeout(500);
  s = await state();
  check("passage: a tap inside goes there and keeps repeating", s.time >= middle.startSeconds - 0.1 && s.time < middle.startSeconds + 2 && s.box === `${first.ayah}-${last.ayah}`, `${s.time.toFixed(1)}s, ${s.box}`);
  // The text changing size under it.
  await page.locator('button[aria-label="Show English meaning"]').tap();
  await page.waitForTimeout(600);
  const withEnglish = await sitting();
  await page.locator('button[aria-label="Hide English meaning"]').tap();
  await page.waitForTimeout(600);
  const without = await sitting();
  await page.locator('button[aria-label="Text size"]').tap();
  await page.getByRole("button", { name: /larger|bigger/i }).tap();
  await page.waitForTimeout(600);
  const larger = await sitting();
  await page.getByRole("button", { name: /smaller/i }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).tap();
  await page.waitForTimeout(700);
  check("passage: English and the text size keep the box round it", [...withEnglish, ...without, ...larger].every((d) => d === 4), [withEnglish, without, larger].join(" | "));
  await row(next.ayah).tap();
  await page.waitForTimeout(500);
  s = await state();
  check("passage: a tap outside ends it and plays from there", s.box === null && s.chip === "Repeat this ayah" && s.time >= next.startSeconds - 0.1, `${s.time.toFixed(1)}s, ${s.box}`);
  await page.evaluate(() => document.querySelector("audio")!.pause());

  // Prev and Next: inside it keeps, off either end it is over.
  await open();
  await row(first.ayah).tap();
  await row(middle.ayah).tap();
  await page.locator('button[aria-label="Until stopped"]').tap();
  await page.waitForTimeout(800);
  s = await state();
  const kept = s.box;
  await page.locator('button[aria-label="Next ayah"]').tap();
  await page.waitForTimeout(300);
  const inside = (await state()).box;
  // Changed while repeating: a tap stretches what repeats, at the count it had.
  await open();
  const reopened = (await state()).title;
  await row(ayat[at + 4].ayah).tap();
  await page.waitForTimeout(300);
  s = await state();
  check("passage: opened again it shows what repeats, and a tap stretches it", kept !== null && inside === kept && reopened === `Repeat ayah ${kept.replace("-", " to ")}` && s.box !== kept && s.chip.includes("until stopped"), `${kept}, then ${s.box}`);
  await page.locator('button[aria-label="Off"]').tap();
  await page.waitForTimeout(800);
  s = await state();
  check("passage: Off ends it", s.box === null && s.title === null && s.chip === "Repeat this ayah", `${s.box}`);
  await page.evaluate(() => document.querySelector("audio")!.pause());

  // Shut by its handle with nothing chosen: nothing repeats.
  await open();
  await page.locator('[role=dialog] button[aria-label="Close"]').tap();
  await page.waitForTimeout(700);
  s = await state();
  check("passage: closed without choosing, nothing repeats", s.title === null && s.box === null, `${s.title}, ${s.box}`);

  // The timer running out with a section's end inside the passage: played to
  // the passage's end, not stopped at the section's.
  const answer = await (await page.request.get(`${BASE}/api/tracks/${trackId}/ayat`)).json();
  const stops: { fromSeconds: number; toSeconds: number }[] = answer.sleepStops ?? [];
  const around = stops
    .map((stop) => ({ stop, a: ayat.findLast((x) => x.startSeconds < stop.fromSeconds), b: ayat.find((x) => x.startSeconds >= stop.toSeconds - 0.2) }))
    .find((x) => x.a && x.b && x.b.ayah === x.a.ayah + 1);
  if (!around) return check("passage: a section's end to put one over", false, "none in this recording");
  const { stop, a, b } = { ...around, a: around.a!, b: around.b! };
  await goToAyah(page, a.ayah);
  await open();
  await row(b.ayah).tap();
  await page.locator('button[aria-label="Until stopped"]').tap();
  await page.waitForTimeout(700);
  await page.locator('button[aria-label="Close follow along"]').tap();
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Timer" }).tap();
  const fetched = page.waitForResponse((r) => /\/api\/tracks\/[^/]+\/ayat/.test(r.url()), { timeout: 8000 }).catch(() => null);
  await page.getByRole("dialog", { name: "Stop after" }).getByRole("button", { name: "15 min" }).tap();
  await fetched;
  await page.waitForTimeout(500);
  const jump = (to: number) => page.evaluate((t) => { document.querySelector("audio")!.currentTime = t; }, to);
  await page.evaluate(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 16 * 60_000;
  });
  await jump(stop.fromSeconds - 2);
  await page.waitForTimeout(4500);
  s = await state();
  check("passage: the timer up, it plays past a section's end inside it", s.playing && s.time > stop.toSeconds, `${s.playing ? "playing" : "paused"} at ${s.time.toFixed(1)}s; section ends ${stop.fromSeconds.toFixed(1)}s`);
  await jump(b.endSeconds - 2);
  await page.waitForTimeout(3500);
  s = await state();
  check("passage: and stops at the passage's end", !s.playing && s.time <= b.endSeconds && s.time > b.endSeconds - 0.3, `${s.playing ? "playing" : "paused"} at ${s.time.toFixed(2)}s; ayah ${b.ayah} ends ${b.endSeconds.toFixed(2)}s`);
}

/**
 * Follow-along as one ayah in focus (look 3, Nov 27 2026). The lit ayah is
 * drawn larger than the rest, so each change shrinks one block and grows the
 * next: the page must be held still across it, the buttons must go an ayah
 * on and back, and scrolled away there must be a way back that is tapped.
 */
async function checkFocus(page: Page, ayat: Ayah[]) {
  const lit = () => page.evaluate(() => Number(document.querySelector<HTMLElement>("[data-ayah][data-lit]")?.dataset.ayah ?? -1));
  // Two ayat that follow on, the first short, so the change comes soon.
  const at = ayat.findIndex((a, i) => i > 3 && ayat[i + 1]?.ayah === a.ayah + 1 && a.endSeconds - a.startSeconds <= 12);
  const first = ayat[at];
  const next = ayat[at + 1];
  await goToAyah(page, first.ayah);
  await page.evaluate(() => document.querySelector("audio")!.play());
  await page.waitForTimeout(700);

  // The ayah about to be lit, watched on every frame across the change: it
  // may glide to the middle, and must not jump there in one frame.
  await page.evaluate((n) => {
    const w = window as unknown as { __tops: [number, boolean][]; __stop: boolean };
    const el = document.querySelector<HTMLElement>(`[data-ayah="${n}"]`)!;
    w.__tops = [];
    w.__stop = false;
    const tick = () => {
      w.__tops.push([el.getBoundingClientRect().top, el.hasAttribute("data-lit")]);
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, next.ayah);
  await page.evaluate((t) => { document.querySelector("audio")!.currentTime = t; }, next.startSeconds - 1.2);
  await page.waitForTimeout(3200);
  const tops = await page.evaluate(() => {
    const w = window as unknown as { __tops: [number, boolean][]; __stop: boolean };
    w.__stop = true;
    return w.__tops;
  });
  // The frame the light arrives in. The glide to the middle that follows is
  // tens of pixels a frame at its fastest and is meant to be; a jump is the
  // whole of the old ayah's shrinking landing in this one frame.
  const lights = tops.findIndex((t) => t[1]);
  const worst = lights > 0 ? Math.abs(tops[lights][0] - tops[lights - 1][0]) : NaN;
  check("the ayah lit next is", (await lit()) === next.ayah, `ayah ${await lit()} lit, wanted ${next.ayah}`);
  check("the page is held still as the lit ayah changes", worst <= 6, `moved ${worst.toFixed(1)}px in the frame the light arrived`);
  const mid = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>("[data-ayah][data-lit]")!;
    const list = el.closest<HTMLElement>(".overflow-y-auto")!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return Math.round(r.top + r.height / 2 - (list.top + list.height / 2));
  });
  check("the lit ayah is in the middle", Math.abs(mid) <= 12, `${mid}px from the middle`);
  await page.evaluate(() => document.querySelector("audio")!.pause());
  await page.waitForTimeout(300);

  // An ayah on, and back. Back within two seconds of a start goes to the one before.
  const before = await lit();
  await page.locator('button[aria-label="Next ayah"]').tap();
  await page.waitForTimeout(500);
  const onward = await lit();
  check("Next ayah goes one on", onward === before + 1, `${before} to ${onward}`);
  await page.locator('button[aria-label="Previous ayah"]').tap();
  await page.waitForTimeout(500);
  check("Previous ayah goes one back", (await lit()) === before, `${onward} to ${await lit()}`);
  await page.evaluate(() => document.querySelector("audio")!.pause());
  await page.waitForTimeout(300);

  // Scrolled right away: nothing snaps back, and a pill names the way back.
  const here = await lit();
  await page.evaluate(() => {
    const l = document.querySelector("[data-ayah]")!.closest<HTMLElement>(".overflow-y-auto")!;
    l.dispatchEvent(new WheelEvent("wheel"));
    l.scrollTop += 1200;
  });
  await page.waitForTimeout(6800);
  const parked = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>("[data-ayah][data-lit]")!;
    return el.getBoundingClientRect().bottom < 0 || el.getBoundingClientRect().top > window.innerHeight || el.getBoundingClientRect().bottom < el.closest<HTMLElement>(".overflow-y-auto")!.getBoundingClientRect().top + 48;
  });
  const pill = page.getByRole("button", { name: `Back to ayah ${here}` });
  check("scrolled away, the page stays where it was put", parked, parked ? "still away after 6.8s" : "it went back by itself");
  check("and a pill offers the way back", (await pill.count()) === 1, `${await pill.count()} pill`);
  if ((await pill.count()) === 1) {
    const box = await pill.boundingBox();
    check("the pill is a 44px target", (box?.height ?? 0) >= 44, `${box?.height}px tall`);
    await pill.tap();
    await page.waitForTimeout(1200);
    const back = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>("[data-ayah][data-lit]")!;
      const list = el.closest<HTMLElement>(".overflow-y-auto")!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return Math.round(r.top + r.height / 2 - (list.top + list.height / 2));
    });
    check("the pill brings the lit ayah back to the middle", Math.abs(back) <= 12 && (await pill.count()) === 0, `${back}px from the middle`);
  }
}

/**
 * The two chips under the transport stay where they are when Repeat turns
 * on. Sized to their words and centred as a pair, both slid sideways when
 * "Repeat ayah" became its count (the owner, Nov 27 2026: "it goes out of
 * place and doesn't stay into place").
 */
async function checkChipsStay(page: Page) {
  const places = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('footer button[aria-label^="Repeat"], footer button[aria-label$="English meaning"]')).map((b) => {
        const r = b.getBoundingClientRect();
        return [Math.round(r.left), Math.round(r.width)];
      }),
    );
  const before = await places();
  await page.locator('button[aria-label="Repeat this ayah"]').tap();
  await page.locator('button[aria-label="Until stopped"]').tap();
  await page.waitForTimeout(500);
  const during = await places();
  await page.locator('footer button[aria-label^="Repeating"]').tap();
  await page.locator('button[aria-label="Off"]').tap();
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector("audio")!.pause());
  check(
    "Repeat and English stay put when Repeat turns on",
    before.length === 2 && JSON.stringify(before) === JSON.stringify(during),
    `${JSON.stringify(before)} then ${JSON.stringify(during)}`,
  );
}

/**
 * Discover's swipe feed: it opens playing when the tab's tap unlocked it, a
 * passage stays inside its own edges and goes round again at the end, the
 * ayah lit is the one being recited, a swipe plays the next passage with no
 * tap (already loaded in the second element — components/discover-feed.tsx),
 * two taps like without pausing, and one pauses.
 */
async function checkDiscover(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/`);
  // The app readies the first passage a moment after it opens.
  await page.waitForTimeout(4000);
  // Through the tab, as a thumb gets there: that tap starts it.
  const tappedAt = Date.now();
  await page.locator("nav a[href='/discover']").first().tap();
  const soundAfter = await page.waitForFunction(() => {
    const a = [...document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")].find((x) => !x.paused);
    return !!a && a.currentTime > 0 && a.readyState >= 3;
  }, undefined, { timeout: 8000, polling: 20 }).then(() => Date.now() - tappedAt, () => -1);
  // Measured to the clock actually moving, not to "playing": a cut reports
  // playing at once and takes 0.5-0.9s to sound in WebKit, which an earlier
  // version of this check (it accepted a clock already past zero) hid, and
  // which is the pause the owner feels. 1500 is a ceiling, not a target.
  // A cut is in memory. A whole file (this dev library's
  // VBR uploads, which can't be cut) has to seek minutes into itself first.
  const firstIsCut = await page.evaluate(() => (window as unknown as { __clip: { kind(): string } }).__clip.kind() === "stream");
  check("sound starts with the tab's tap", soundAfter >= 0 && soundAfter < (firstIsCut ? 1500 : 3000),
    soundAfter < 0 ? "never started" : `${soundAfter}ms after the tap, ${firstIsCut ? "a cut" : "a whole file, sought"}`);
  await page.waitForSelector("section[data-index='0'] [data-meaning]");
  const edges = (i: number) =>
    page.evaluate((i) => {
      const el = document.querySelector<HTMLElement>(`section[data-index='${i}']`)!;
      return { start: Number(el.dataset.start), end: Number(el.dataset.end) };
    }, i);
  // The feed's own account of itself (lib/clip-audio.ts puts it on the
  // window): the element sounding, the recitation's time, how it is played.
  const audio = () =>
    page.evaluate(() => {
      const w = window as unknown as { __clip?: { time(): number; kind(): string } };
      const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]");
      return a && w.__clip
        ? { paused: a.paused, t: w.__clip.time(), clip: a.dataset.clip ?? `${a.currentTime < 0 ? "" : Math.floor(a.currentTime / 150)}`, cut: w.__clip.kind() === "stream" || a.currentSrc.includes("/api/files/") }
        : { paused: true, t: 0, clip: "", cut: false };
    });
  const playingNow = () =>
    page.waitForFunction(() => {
      const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]");
      return a && !a.paused && a.readyState >= 3 && a.currentTime > 0;
    }, undefined, { timeout: 8000 }).then(() => true, () => false);

  // Long enough on Home for the app to have fetched the first passage.
  const first = await edges(0);
  const opened = await playingNow();
  check("it opens playing, from the tab's own tap", opened, opened ? "playing with no tap on the feed" : "still waiting for a tap");
  if (!opened) {
    await page.touchscreen.tap(180, 300);
    await playingNow();
  }

  // Every frame for three seconds: where the audio is, and what is lit.
  const watch = (ms: number) =>
    page.evaluate(
      (ms) =>
        new Promise<{ t: number; lit: number }[]>((resolve) => {
          const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]")!;
          const out: { t: number; lit: number }[] = [];
          const until = performance.now() + ms;
          const step = () => {
            out.push({ t: (window as unknown as { __clip: { time(): number } }).__clip.time(), lit: document.querySelectorAll("[data-lit]").length });
            if (performance.now() < until) requestAnimationFrame(step);
            else resolve(out);
          };
          requestAnimationFrame(step);
        }),
      ms,
    );
  check("the passage is its own small file", (await audio()).cut, (await audio()).cut ? "cut by bytes, or a local VBR file rightly sought" : "seeking a file that could have been cut");
  // Nothing may seek while a passage simply plays: a seek that doesn't land
  // exactly (an iPhone's, in a file with no index) was chased with another,
  // every frame, and the owner heard it as glitching.
  await page.evaluate(() => {
    const w = window as unknown as { __seeks: number };
    w.__seeks = 0;
    // The one that is sounding: the other is put back to zero after being
    // readied, which is a seek and is meant.
    document.querySelector("audio[data-clip-active]")!.addEventListener("seeking", () => w.__seeks++);
  });
  const frames = await watch(3000);
  const seeks = await page.evaluate(() => (window as unknown as { __seeks: number }).__seeks);
  check("it plays without seeking", seeks === 0, `${seeks} seeks in three seconds`);
  const outside = frames.filter((f) => f.t < first.start - 0.3 || f.t > first.end + 0.3);
  check("a passage plays inside its own edges", outside.length === 0 && frames.length > 30,
    `${outside.length} of ${frames.length} frames outside ${first.start.toFixed(1)}-${first.end.toFixed(1)}s`);
  const unlit = frames.slice(15).filter((f) => f.lit !== 1);
  check("one ayah is lit while it plays", unlit.length <= frames.length * 0.15, `${unlit.length} of ${frames.length} frames with none or two`);

  // Two seconds from the end: it must come round to the start, not run on.
  await page.evaluate((end) => {
    const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]")!;
    const now = (window as unknown as { __clip: { time(): number } }).__clip.time();
    a.currentTime += end - 2 - now;
  }, first.end);
  // The seek has to land before the clock starts: over a slow stream it
  // buffered for longer than the watch and the check failed on nothing.
  await page.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]")!;
    return !a.seeking && a.readyState >= 3;
  }, undefined, { timeout: 15000 }).catch(() => {});
  const round = await watch(4500);
  const ranOn = round.filter((f) => f.t > first.end + 0.35).length;
  const cameBack = round.some((f, i) => i > 0 && round[i - 1].t > first.end - 1 && f.t < first.start + 1.5);
  check("it repeats at the end", cameBack && ranOn === 0, `${ranOn} frames past the end, ${cameBack ? "went" : "never went"} back to the start`);

  // The next passage's opening is in before anyone swipes to it.
  const second = await edges(1);
  const nextReady = await page.evaluate(() => {
    const w = window as unknown as { __clip: { nextReady?: () => boolean } };
    return w.__clip.nextReady ? w.__clip.nextReady() : null;
  });
  check("the next passage is ready before the swipe", nextReady !== false, nextReady === null ? "not reported" : "its opening is in");

  // Swipe: the next passage, playing, without another tap — and how long
  // from the slide landing to sound.
  const swipedAt = Date.now();
  // A flick up the screen, as a thumb makes it: 300px in 120ms.
  await page.evaluate(async () => {
    const pager = document.querySelector<HTMLElement>("[data-pager]")!;
    const at = (type: string, y: number) =>
      pager.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: 190, clientY: y, bubbles: true }));
    at("pointerdown", 480);
    for (let y = 450; y >= 180; y -= 30) {
      at("pointermove", y);
      await new Promise((r) => setTimeout(r, 12));
    }
    at("pointerup", 180);
  });
  let after = await audio();
  for (let i = 0; i < 80 && (after.paused || after.t <= second.start || after.t > second.end + 0.3); i++) {
    await page.waitForTimeout(100);
    after = await audio();
  }
  check("a swipe plays the next passage with no tap",
    !after.paused && after.t >= second.start - 0.3 && after.t <= second.end + 0.3,
    `${after.paused ? "paused" : "playing"} at ${after.t.toFixed(1)}s of ${second.start.toFixed(1)}-${second.end.toFixed(1)}s, ${Date.now() - swipedAt}ms after the swipe began`);
  const others = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")].filter((a) => !a.paused).length);
  check("only one passage sounds", others === 1, `${others} elements playing`);
  // …and stays the only one: an iPhone gives a page one stream, so the
  // feed must never start a second element for any reason while one plays
  // (a "ready the next one silently" version did, and stopped this one).
  await page.evaluate(() => {
    const w = window as unknown as { __extraPlays: number };
    w.__extraPlays = 0;
    for (const a of document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")) {
      a.addEventListener("play", () => {
        if (!a.dataset.clipActive) w.__extraPlays++;
      });
    }
  });
  await page.waitForTimeout(3000);
  const extra = await page.evaluate(() => (window as unknown as { __extraPlays: number }).__extraPlays);
  const still = !(await audio()).paused;
  check("nothing else is started while a passage plays", extra === 0 && still, `${extra} other plays, ${still ? "still playing" : "STOPPED"}`);

  // Two taps 120ms apart, with a real gap so React commits in between: a
  // like, and the recitation carries on.
  const heart = page.locator("section[data-index='1'] button[aria-label*='Favorites']");
  const wasLiked = (await heart.getAttribute("aria-pressed")) === "true";
  if (wasLiked) { await heart.tap(); await page.waitForTimeout(300); }
  // Watching for the play mark throughout: a like must never flash it.
  await page.evaluate(() => {
    const w = window as unknown as { __glyph: number; __glyphWatch?: MutationObserver };
    w.__glyph = 0;
    w.__glyphWatch = new MutationObserver(() => {
      if (document.querySelector(".glyph-in")) w.__glyph++;
    });
    w.__glyphWatch.observe(document.body, { childList: true, subtree: true });
    // …and for the recitation stopping: a like is not a pause and a play.
    const ww = window as unknown as { __likePauses: number };
    ww.__likePauses = 0;
    for (const a of document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")) a.addEventListener("pause", () => ww.__likePauses++);
  });
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(600);
  const flashed = await page.evaluate(() => {
    const w = window as unknown as { __glyph: number; __glyphWatch?: MutationObserver };
    w.__glyphWatch?.disconnect();
    return w.__glyph;
  });
  check("a double tap never shows the play mark", flashed === 0, `${flashed} times`);
  const liked = (await heart.getAttribute("aria-pressed")) === "true";
  check("a double tap likes and does not pause", liked && !(await audio()).paused, `${liked ? "liked" : "not liked"}, ${(await audio()).paused ? "paused" : "playing"}`);
  const likePauses = await page.evaluate(() => (window as unknown as { __likePauses: number }).__likePauses);
  check("a double tap never breaks the recitation off", likePauses === 0, `${likePauses} pauses`);
  // The heart belongs to the passage it was given on: one count shared by
  // every slide drew it again on the next passage ("still flashing", the
  // owner, Nov 2026). Forward one, look, and back.
  const flick = (fromY: number, toY: number) =>
    page.evaluate(async ([y0, y1]) => {
      const pager = document.querySelector<HTMLElement>("[data-pager]")!;
      const at = (type: string, y: number) =>
        pager.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: 190, clientY: y, bubbles: true }));
      at("pointerdown", y0);
      const step = (y1 - y0) / 10;
      for (let i = 1; i <= 10; i++) {
        at("pointermove", y0 + step * i);
        await new Promise((r) => setTimeout(r, 12));
      }
      at("pointerup", y1);
    }, [fromY, toY]);
  await flick(480, 180);
  await page.waitForTimeout(700);
  const strayHearts = await page.evaluate(() => document.querySelectorAll("section[data-index='2'] .heart-pop").length);
  check("the heart is not drawn again on the next passage", strayHearts === 0, `${strayHearts} on the passage after`);
  await flick(180, 480);
  await playingNow();
  await page.waitForTimeout(600);
  // Put the library back as it was.
  if (!wasLiked) { await heart.tap(); await page.waitForTimeout(400); }
  check("the heart button takes it back", ((await heart.getAttribute("aria-pressed")) === "true") === wasLiked, "back as it was");

  // The progress line is dragged: the time shows while a finger is on it,
  // and letting go moves the recitation there, still playing, inside the
  // passage ("to see how long it is… and to go back", the owner, Nov 2026).
  const scrubbed = await page.evaluate(async () => {
    const strip = document.querySelector<HTMLElement>("[data-scrub]");
    const section = [...document.querySelectorAll<HTMLElement>("section[data-index]")].find((e) => {
      const r = e.getBoundingClientRect();
      return r.top >= -1 && r.top < 10;
    });
    if (!strip || !section) return null;
    const box = strip.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const at = (type: string, x: number) =>
      strip.dispatchEvent(new PointerEvent(type, { pointerId: 11, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, bubbles: true }));
    at("pointerdown", box.left + box.width * 0.8);
    for (let f = 0.7; f >= 0.3; f -= 0.1) {
      at("pointermove", box.left + box.width * f);
      await new Promise((r) => setTimeout(r, 30));
    }
    const label = [...document.querySelectorAll("span")].find((e) => /^\d+:\d\d \/ \d+:\d\d$/.test(e.textContent ?? "") && e.getBoundingClientRect().height > 0)?.textContent ?? "";
    at("pointerup", box.left + box.width * 0.25);
    await new Promise((r) => setTimeout(r, 900));
    const w = window as unknown as { __clip: { time: () => number } };
    const start = Number(section.dataset.start);
    const end = Number(section.dataset.end);
    const playing = [...document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")].some((x) => !x.paused);
    return { label, playing, want: start + (end - start) * 0.25, got: w.__clip.time(), start, end };
  });
  check("dragging the progress line shows the time and moves the recitation",
    !!scrubbed && scrubbed.label !== "" && scrubbed.playing && scrubbed.got >= scrubbed.want - 0.5 && scrubbed.got <= scrubbed.want + 3,
    scrubbed ? `"${scrubbed.label}" while dragging; let go at ${scrubbed.want.toFixed(1)}s, ${scrubbed.playing ? "playing" : "PAUSED"} at ${scrubbed.got.toFixed(1)}s of ${scrubbed.start.toFixed(1)}-${scrubbed.end.toFixed(1)}s` : "no progress strip");

  // A long ayah with a long meaning fits its space: Al-Ahzab 35 was taller
  // than the box, which centres and clips, so its first line lost its top
  // (the owner's screenshot, Nov 2026). The slide on screen is given that
  // much text, shown to overflow, and then fitted.
  const fitted = await page.evaluate(() => {
    const w = window as unknown as { __fitAyah?: (el: HTMLElement) => void };
    const el = [...document.querySelectorAll<HTMLElement>("section[data-index] .meaning-in")].find((e) => {
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.top < window.innerHeight;
    });
    const box = el?.parentElement;
    const arabic = el?.querySelector<HTMLElement>("[lang='ar']");
    if (!el || !box || !arabic || !w.__fitAyah) return null;
    let meaning = el.querySelector<HTMLElement>("[data-meaning]");
    if (!meaning) {
      meaning = document.createElement("span");
      meaning.dataset.meaning = "";
      meaning.className = "mx-auto mt-4 block max-w-[34ch] text-[15px] leading-snug text-text/75";
      el.appendChild(meaning);
    }
    arabic.className = arabic.className.replace(/text-\[\d+px\]/, "text-[21px]");
    arabic.textContent = "إِنَّ ٱلْمُسْلِمِينَ وَٱلْمُسْلِمَٰتِ وَٱلْمُؤْمِنِينَ وَٱلْمُؤْمِنَٰتِ وَٱلْقَٰنِتِينَ وَٱلْقَٰنِتَٰتِ وَٱلصَّٰدِقِينَ وَٱلصَّٰدِقَٰتِ وَٱلصَّٰبِرِينَ وَٱلصَّٰبِرَٰتِ وَٱلْخَٰشِعِينَ وَٱلْخَٰشِعَٰتِ وَٱلْمُتَصَدِّقِينَ وَٱلْمُتَصَدِّقَٰتِ وَٱلصَّٰٓئِمِينَ وَٱلصَّٰٓئِمَٰتِ وَٱلْحَٰفِظِينَ فُرُوجَهُمْ وَٱلْحَٰفِظَٰتِ وَٱلذَّٰكِرِينَ ٱللَّهَ كَثِيرًا وَٱلذَّٰكِرَٰتِ أَعَدَّ ٱللَّهُ لَهُم مَّغْفِرَةً وَأَجْرًا عَظِيمًا";
    meaning.textContent = "Indeed, the Muslim men and Muslim women, the believing men and believing women, the obedient men and obedient women, the truthful men and truthful women, the patient men and patient women, the humble men and humble women, the charitable men and charitable women, the fasting men and fasting women, the men who guard their private parts and the women who do so, and the men who remember Allah often and the women who do so - for them Allah has prepared forgiveness and a great reward.";
    const overBy = () => box.scrollHeight - box.clientHeight;
    const before = overBy();
    (window as unknown as { __fitBox?: HTMLElement }).__fitBox = box;
    w.__fitAyah(el);
    const top = arabic.getBoundingClientRect().top - box.getBoundingClientRect().top;
    return { before, after: overBy(), top: Math.round(top), zoom: el.style.getPropertyValue("zoom") || "1", meaning: meaning.style.display !== "none" };
  });
  check("a long ayah fits its space, top and bottom", !!fitted && fitted.before > 1 && fitted.after <= 1 && fitted.top >= 0,
    fitted ? `over by ${fitted.before}px before, ${fitted.after}px after, first line ${fitted.top}px below the top, zoom ${fitted.zoom}, meaning ${fitted.meaning ? "shown" : "left out"}` : "no slide to try it on");
  // …and still fits when its space shrinks after the fit. On the owner's
  // iPhone the feed's bottom moves up once it has measured the tab bar plus
  // the home indicator, which this browser has none of, and Al-Ahzab 35's
  // meaning lost its last two lines (Nov 22 2026). A taller bar stands in.
  const shrunk = await page.evaluate(async () => {
    const box = (window as unknown as { __fitBox?: HTMLElement }).__fitBox;
    const bar = document.querySelector<HTMLElement>("[data-bottom-stack]");
    if (!box || !bar) return null;
    const spacer = document.createElement("div");
    spacer.style.height = "60px";
    bar.append(spacer);
    await new Promise((r) => setTimeout(r, 500));
    const over = box.scrollHeight - box.clientHeight;
    spacer.remove();
    return over;
  });
  check("a long ayah still fits when its space shrinks after", shrunk !== null && shrunk <= 1, shrunk === null ? "no slide to try it on" : `over by ${shrunk}px with the bar 60px taller`);

  // One tap pauses, and says so promptly: the play mark waited out the whole
  // double-tap window (280 ms, then its own animation) and the owner felt
  // every pause as slow. 240 fails that and passes 150 with room for a frame.
  await page.evaluate(() => {
    const w = window as unknown as { __markAt: number; __markWatch?: MutationObserver };
    w.__markAt = 0;
    w.__markWatch = new MutationObserver(() => {
      if (!w.__markAt && document.querySelector(".glyph-in")) w.__markAt = performance.now();
    });
    w.__markWatch.observe(document.body, { childList: true, subtree: true });
  });
  const pauseTapAt = await page.evaluate(() => performance.now());
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(500);
  const markAfter = await page.evaluate(() => {
    const w = window as unknown as { __markAt: number; __markWatch?: MutationObserver };
    w.__markWatch?.disconnect();
    return w.__markAt;
  });
  const loadingLine = await page.evaluate(() => !!document.querySelector("[data-loading]"));
  check("a tap pauses and shows the play mark promptly", (await audio()).paused && markAfter > 0 && markAfter - pauseTapAt < 240 && !loadingLine,
    `${(await audio()).paused ? "paused" : "playing"}, mark ${markAfter ? Math.round(markAfter - pauseTapAt) + " ms after the tap" : "never"}${loadingLine ? ", loading line showing" : ""}`);
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(500);
  check("and a tap plays it again", !(await audio()).paused, (await audio()).paused ? "paused" : "playing");

  // Leaving the app: the page goes hidden and the feed stops, until a tap.
  const hide = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await hide(true);
  await page.waitForTimeout(300);
  const whileAway = (await audio()).paused;
  await hide(false);
  await page.waitForTimeout(800);
  const onReturn = (await audio()).paused;
  check("leaving the app stops it, and it stays stopped on return", whileAway && onReturn,
    `${whileAway ? "paused" : "playing"} while away, ${onReturn ? "paused" : "playing"} on return`);
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(900);
  check("a tap starts it again", !(await audio()).paused, "playing after the tap");
  // Past the double-tap window, so the next tap is a tap of its own.
  await page.waitForTimeout(400);

  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(700);
  check("one tap pauses", (await audio()).paused, "paused after the tap");

  // A double tap on a paused passage likes it and leaves it paused. The
  // first tap used to play at once, so a like on a paused passage started
  // it too (found Nov 20 2026, fixed Nov 22).
  await page.waitForTimeout(400);
  if ((await heart.getAttribute("aria-pressed")) === "true") { await heart.tap(); await page.waitForTimeout(300); }
  // By the clock, not by play events: the feed's unlock is a play() paused
  // at once, and fires them.
  const pausedAt = (await audio()).t;
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(150, 300);
  await page.waitForTimeout(600);
  const pausedLiked = (await heart.getAttribute("aria-pressed")) === "true";
  const afterLike = await audio();
  check("a double tap on a paused passage likes it and leaves it paused", pausedLiked && afterLike.paused && Math.abs(afterLike.t - pausedAt) < 0.05,
    `${pausedLiked ? "liked" : "not liked"}, ${afterLike.paused ? "paused" : "playing"}, clock ${pausedAt.toFixed(2)} → ${afterLike.t.toFixed(2)}`);
  await page.waitForTimeout(400);

  // Continue full surah: the full player opens over the feed and carries on
  // from where the passage was, and the passage stops.
  await page.touchscreen.tap(150, 300);
  await playingNow();
  await page.waitForTimeout(1500);
  const left = (await audio()).t;
  // The phone's Now Playing tile (the Dynamic Island, the lock screen) is
  // the passage's while the passage sounds, the surah's in the player, and
  // the passage's again once the player is put away. It showed the player's
  // last recitation over the feed until Nov 2026.
  const tile = () => page.evaluate(() => `${navigator.mediaSession.metadata?.title ?? "none"} / ${navigator.mediaSession.metadata?.album ?? ""} / ${navigator.mediaSession.playbackState}`);
  const tileInFeed = await tile();
  await page.locator("section[data-index='1'] button", { hasText: "Continue full surah" }).tap();
  const sheet = await page.waitForSelector("[aria-label='Close now playing']", { timeout: 8000 }).then(() => true, () => false);
  await page.waitForFunction(() => {
    const p = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return !!p && !p.paused && p.currentTime > 0;
  }, undefined, { timeout: 10000 }).catch(() => {});
  const handed = await page.evaluate(() => {
    const p = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
    const clips = [...document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")];
    return { player: p.paused ? -1 : p.currentTime, clipsPlaying: clips.filter((c) => !c.paused).length };
  });
  check("Continue full surah opens the full player, carrying on", sheet && handed.player >= left - 1 && handed.player <= left + 8 && handed.clipsPlaying === 0,
    `${sheet ? "player open" : "no player"}, recitation at ${handed.player.toFixed(1)}s after the passage's ${left.toFixed(1)}s, ${handed.clipsPlaying} passages still sounding`);
  const tileInPlayer = await tile();
  // The mini player is not under the full player on Discover: it showed as
  // the sheet slid away, until the surah's pause had landed.
  const barUnder = await page.evaluate(() => {
    // Folded shut there, not unmounted (components/player-bar.tsx): what
    // counts is that none of it is drawn.
    const b = document.querySelector<HTMLElement>("[data-player-bar]");
    return !!b && b.getBoundingClientRect().height > 0.5;
  });
  check("no player bar sits under the full player on Discover", !barUnder, barUnder ? "drawn under the sheet" : "not drawn");
  // Put the player away while the surah plays: the surah stops, the passage
  // takes the sound back from where the surah had reached, and no bar is
  // left over the feed. It played on under a silent feed until Nov 2026.
  await page.waitForTimeout(1500);
  const surahAt = await page.evaluate(() => document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.currentTime);
  await page.locator("[aria-label='Close now playing']").first().tap({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const back = await page.evaluate(() => {
    const p = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
    const clips = [...document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")];
    return {
      surahPaused: p.paused,
      clipsPlaying: clips.filter((c) => !c.paused).length,
      sheet: !!document.querySelector("[aria-label='Close now playing']"),
      bar: (document.querySelector<HTMLElement>("[data-player-bar]")?.getBoundingClientRect().height ?? 0) > 0.5,
    };
  });
  const backAt = (await audio()).t;
  check("putting the player away stops the surah and the passage carries on",
    back.surahPaused && back.clipsPlaying === 1 && !back.sheet && backAt >= surahAt - 1 && backAt <= surahAt + 6,
    `surah ${back.surahPaused ? "stopped" : "still playing"}, ${back.clipsPlaying} passage sounding at ${backAt.toFixed(1)}s after the surah's ${surahAt.toFixed(1)}s, ${back.sheet ? "player still open" : "player closed"}`);
  const tileBack = await tile();
  check("Now Playing names what is sounding",
    tileInFeed.includes("/ Discover / playing") && !tileInPlayer.includes("/ Discover /") && tileInPlayer.endsWith("playing") && tileBack === tileInFeed,
    `feed "${tileInFeed}", player "${tileInPlayer}", back in the feed "${tileBack}"`);
  check("no player bar is left over the feed", !back.bar, back.bar ? "bar showing" : "no bar");

  // Following: follow this passage's reciter, and the other tab is only them.
  const follow = page.locator("section[data-index='1'] button[aria-pressed]", { hasText: /^Follow(ing)?$/ });
  const wasFollowing = (await follow.textContent())?.trim() === "Following";
  if (!wasFollowing) { await follow.tap(); await page.waitForTimeout(500); }
  const reciter = (await page.locator("section[data-index='1']").getAttribute("aria-label"))!.split(", ").pop()!;
  // The tab, not the pill on a slide that now says the same word.
  await page.locator("[data-feed-tab='following']").tap();
  await page.waitForSelector("section[data-index='0'] [data-lit], section[data-index='0'] [data-meaning]", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const labels = await page.locator("section[data-index]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  const followedOnly = await page.evaluate(async () => {
    const res = await fetch("/api/clips?only=following");
    const { clips } = (await res.json()) as { clips: { following: boolean }[] };
    return clips.length > 0 && clips.every((c) => c.following);
  });
  check("Following holds only followed reciters", labels.length > 0 && labels.some((l) => l.endsWith(reciter)) && followedOnly,
    `${labels.length} passages, ${labels.filter((l) => l.endsWith(reciter)).length} by ${reciter}; others: ${[...new Set(labels.filter((l) => !l.endsWith(reciter)).map((l) => l.split(", ").pop()))].join(" | ") || "none"}`);
  const playsThere = await playingNow();
  check("switching tabs plays without another tap", playsThere, playsThere ? "playing" : "not playing");

  // What a real iPhone can do while the app is away and no simulator does:
  // throw the stream's buffered audio out, or the stream itself. The owner
  // came back, tapped, and nothing played until the app was closed (Nov
  // 2026). Each is done by hand here, and the tap must still bring sound.
  const moving = async () => {
    const a = (await audio()).t;
    await page.waitForTimeout(700);
    const b = await audio();
    return !b.paused && Math.abs(b.t - a) > 0.3;
  };
  // A passage that is streamed: in the local library some are whole files.
  // From For you, which has more than the two the Following tab may hold.
  await page.locator("[data-feed-tab='forYou']").tap();
  await page.waitForTimeout(2500);
  const streamed = () => page.evaluate(() => (window as unknown as { __clip: { kind(): string } }).__clip.kind() === "stream");
  for (let n = 0; n < 14 && !((await streamed()) && (await moving())); n++) {
    await flick(480, 180);
    await page.waitForTimeout(2500);
  }
  for (const [name, lose] of [["its buffered audio", "evict"], ["the whole stream", "kill"]] as const) {
    if (!(await streamed())) {
      check(`a tap plays after the phone dropped ${name}`, true, "not a stream here, nothing to lose");
      continue;
    }
    await page.waitForTimeout(400);
    await page.touchscreen.tap(150, 300);
    await page.waitForTimeout(700);
    await hide(true);
    await page.evaluate((lose) => (window as unknown as { __clip: Record<string, () => unknown> }).__clip[lose](), lose);
    await page.waitForTimeout(500);
    await hide(false);
    await page.waitForTimeout(1500);
    await page.touchscreen.tap(150, 300);
    await page.waitForTimeout(3500);
    const ok = await moving();
    check(`a tap plays after the phone dropped ${name}`, ok,
      ok ? "playing, clock moving" : await page.evaluate(() => (window as unknown as { __clip: { debug(): string } }).__clip.debug()));
    await page.waitForTimeout(400);
  }
  // Put the library back as it was.
  if (!wasFollowing) {
    await page.evaluate(async (name) => {
      const res = await fetch("/api/clips?only=following");
      const { clips } = (await res.json()) as { clips: { track: { reciterId: string; reciterName: string } }[] };
      const id = clips.find((c) => c.track.reciterName === name)?.track.reciterId;
      if (id) await fetch("/api/follows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reciterId: id, follow: false }) });
    }, reciter);
  }
  await page.close();
}

/**
 * The reason Discover's audio is a stream: on a slow connection a passage
 * must start on its opening seconds, not wait to arrive whole. Every large
 * request for audio is held back six seconds here — what a 1-2 MB passage
 * costs on a poor signal — and a swipe must still sound at once. With
 * passages fetched whole (how it was first built) this is six seconds of
 * silence on every swipe, which is what the owner described.
 */
async function checkDiscoverSlow(browser: Browser) {
  const page = await signedInPage(browser);
  let held = 0;
  await page.route(/mp3quran\.net/, async (route) => {
    const m = /bytes=(\d+)-(\d+)/.exec(route.request().headers()["range"] ?? "");
    if (m && Number(m[2]) - Number(m[1]) > 250_000) {
      held++;
      await new Promise((r) => setTimeout(r, 6000));
    }
    await route.continue().catch(() => {});
  });
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(4000);
  await page.locator("nav a[href='/discover']").first().tap();
  await page.waitForSelector("section[data-index='0'] [data-meaning]");
  await page.waitForTimeout(2500);
  const swipe = () =>
    page.evaluate(async () => {
      const pager = document.querySelector<HTMLElement>("[data-pager]")!;
      const at = (type: string, y: number) =>
        pager.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: 190, clientY: y, bubbles: true }));
      at("pointerdown", 480);
      for (let y = 450; y >= 180; y -= 30) {
        at("pointermove", y);
        await new Promise((r) => setTimeout(r, 12));
      }
      at("pointerup", 180);
      // From the finger lifting to the recitation's clock moving.
      const w = window as unknown as { __clip: { time(): number; kind(): string } };
      const t0 = performance.now();
      const from = await new Promise<number>((r) => setTimeout(() => r(w.__clip.time()), 60));
      return new Promise<{ ms: number; kind: string }>((resolve) => {
        const f = () => {
          const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]");
          if (a && !a.paused && !a.seeking && w.__clip.time() > from + 0.05) resolve({ ms: Math.round(performance.now() - t0), kind: w.__clip.kind() });
          else if (performance.now() - t0 > 9000) resolve({ ms: -1, kind: w.__clip.kind() });
          else requestAnimationFrame(f);
        };
        f();
      });
    });
  const times: number[] = [];
  for (let i = 0; i < 6 && times.length < 3; i++) {
    const r = await swipe();
    // Only streamed passages are the claim; this dev library's own uploads
    // are VBR and played the older way.
    if (r.kind === "stream") times.push(r.ms);
    await page.waitForTimeout(1200);
  }
  check(
    "on a slow connection a swipe still sounds at once",
    times.length > 0 && times.every((t) => t >= 0 && t < 1200),
    times.length ? `${times.join(", ")} ms from finger to sound, with ${held} large audio requests each held 6s` : "no streamed passage came up to test",
  );
  // And what arrived late joined on: one unbroken stretch for the passage.
  await page.waitForTimeout(7500);
  const whole = await page.evaluate(() => {
    const a = document.querySelector<HTMLAudioElement>("audio[data-clip-active]")!;
    const b = a.buffered;
    const t = a.currentTime;
    for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.1 && t <= b.end(i)) return { seconds: b.end(i) - b.start(i), ranges: b.length };
    return { seconds: 0, ranges: b.length };
  });
  const kind = await page.evaluate(() => (window as unknown as { __clip: { kind(): string } }).__clip.kind());
  check("the rest joins on without a break", kind !== "stream" || whole.seconds > 20, kind === "stream" ? `${whole.seconds.toFixed(1)}s in one stretch` : "ended on a passage played the older way");
  await page.close();
}

/**
 * Skip breaks, in the player itself: a rakah break is jumped to the ayah
 * after it, and nothing shorter is touched.
 *
 * What a break is, is `pnpm test:gap-skip`; this is that the player obeys
 * the list it is handed, on a real recording, at Safari's timeupdate pace.
 * The two controls are the inside of an ayah, and a pause between two ayat
 * too short to be a break.
 */
async function checkBreaks(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/surah/${BREAK_SURAH}`);
  const buttons = page.locator('button[aria-label^="Play "]');
  const count = await buttons.count();
  for (let i = 0; i < count; i++) {
    const ayatResponse = page
      .waitForResponse((r) => /\/api\/tracks\/[^/]+\/ayat/.test(r.url()), { timeout: 15_000 })
      .catch(() => null);
    await buttons.nth(i).tap();
    const res = await ayatResponse;
    const body = res?.ok() ? await res.json().catch(() => null) : null;
    const ayat: Ayah[] = body?.ayat ?? [];
    // The breaks are the server's: measured and confirmed (lib/break-check.ts,
    // `pnpm breaks:check`), never worked out from the ayat on the phone.
    const all: ConfirmedBreak[] = body?.breaks ?? [];
    const stretch = all[0];
    if (!stretch) continue;

    await page.waitForFunction(() => {
      const a = document.querySelector("audio");
      return a && !a.paused && a.currentTime > 0.2;
    }, null, { timeout: 30_000 });
    // Its own fetch of the timeline has to be in before a skip can happen.
    await page.waitForTimeout(1500);
    const seekAndWait = (to: number) =>
      page.evaluate(async (t) => {
        const a = document.querySelector("audio")!;
        a.muted = true;
        a.currentTime = t;
        await new Promise((r) => setTimeout(r, 2500));
        return a.currentTime;
      }, to);

    const into = stretch.startSeconds + 5;
    const landed = await seekAndWait(into);
    check(
      "breaks: a rakah break is skipped to the next ayah",
      landed >= stretch.endSeconds - 0.5 && landed < stretch.endSeconds + 4,
      `${(stretch.endSeconds - stretch.startSeconds).toFixed(1)}s break; from ${into.toFixed(1)}s to ${landed.toFixed(1)}s (next ayah ${stretch.endSeconds.toFixed(1)}s)`,
    );

    const sorted = [...ayat].sort((x, y) => x.startSeconds - y.startSeconds);
    const long = sorted.find((x) => x.endSeconds - x.startSeconds > 12)!;
    const inAyah = await seekAndWait(long.startSeconds + 2);
    check(
      "breaks: inside an ayah plays on",
      inAyah > long.startSeconds + 2 && inAyah < long.startSeconds + 8,
      `ayah ${long.ayah}: from ${(long.startSeconds + 2).toFixed(1)}s to ${inAyah.toFixed(1)}s`,
    );

    // A pause between two ayat that follow on, long enough to seek into and
    // short of a break: what was skipped from 10s until the bound moved.
    const pause = sorted
      .slice(1)
      .map((next, k) => ({ prev: sorted[k], next, len: next.startSeconds - sorted[k].endSeconds }))
      .filter((g) => g.len >= 4 && g.len < MIN_BREAK_SECONDS && g.next.ayah === g.prev.ayah + 1)
      .sort((x, y) => y.len - x.len)[0];
    if (pause) {
      const at = pause.prev.endSeconds + 0.5;
      const after = await seekAndWait(at);
      check(
        "breaks: a pause short of a break is played",
        after < pause.next.startSeconds - 0.3 || pause.len < 3.2,
        `${pause.len.toFixed(1)}s after ayah ${pause.prev.ayah}: from ${at.toFixed(1)}s to ${after.toFixed(1)}s (next ayah ${pause.next.startSeconds.toFixed(1)}s)`,
      );
    } else {
      console.log("      breaks: no pause of 4s or more between ayat in this recording to try");
    }

    // ---- and what the player says about it
    await page.locator('button[aria-label="Open now playing"]').tap();
    const chip = page.getByRole("button", { name: /\d+ breaks?$/ });
    await chip.waitFor({ timeout: 10_000 });
    const label = (await chip.innerText()).trim();
    check(
      "breaks: the player counts them, by the same list",
      label === `Skipping ${all.length} ${all.length === 1 ? "break" : "breaks"}`,
      `"${label}", ${all.length} in the list`,
    );
    const track = await page
      .locator('[aria-modal="true"] input[aria-label="Seek"], input[aria-label="Seek"].w-full').first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--range-track"));
    // Marked in the "Skipping" row's own gold (the owner, Nov 22 2026: marks
    // on the line showing what is cut out). A mark the playhead is inside of
    // is two stretches of the gradient, so at least one per break.
    const marks = (track.match(/#f5c66a/gi) ?? []).length;
    check("breaks: each is marked on the seek line", marks >= all.length, `${marks} marked stretches`);

    // A passage either side of it, repeating: still skipped, every pass.
    const across = all.map((b) => ({
      b,
      prev: sorted.findLast((x) => x.endSeconds <= b.startSeconds + 0.5),
      next: sorted.find((x) => x.startSeconds >= b.endSeconds - 0.5),
    })).find((x) => x.prev && x.next && x.next.ayah === x.prev.ayah + 1);
    if (across && (await page.getByText("Follow along", { exact: true }).count())) {
      await page.getByText("Follow along", { exact: true }).tap();
      await page.waitForTimeout(800);
      await page.locator(`[data-ayah="${across.prev!.ayah}"] > button`).tap();
      await page.waitForTimeout(600);
      await page.locator('button[aria-label="Repeat this ayah"]').tap();
      await page.waitForTimeout(700);
      await page.locator(`[data-ayah="${across.next!.ayah}"] > button`).tap();
      await page.locator('button[aria-label="Until stopped"]').tap();
      await page.waitForTimeout(800);
      const over = await seekAndWait(across.b.startSeconds + 5);
      const box = await page.evaluate(() => document.querySelector<HTMLElement>("[data-passage]")?.dataset.passage);
      check(
        "breaks: one inside a repeating passage is skipped too",
        over >= across.b.endSeconds - 0.5 && box === `${across.prev!.ayah}-${across.next!.ayah}`,
        `ayah ${box}: from ${(across.b.startSeconds + 5).toFixed(1)}s to ${over.toFixed(1)}s (next ayah ${across.b.endSeconds.toFixed(1)}s)`,
      );
      await page.locator('footer button[aria-label^="Repeating"]').tap();
      await page.locator('button[aria-label="Off"]').tap();
      await page.waitForTimeout(700);
      await page.locator('button[aria-label="Close follow along"]').tap();
      await page.waitForTimeout(700);
    } else check("breaks: one inside a repeating passage is skipped too", false, "no break between two ayat to try");
    await chip.tap();
    const rows = page.getByRole("button", { name: /^Hear the break at/ });
    check("breaks: the panel lists each one", (await rows.count()) === all.length, `${await rows.count()} rows`);

    // Hear it: the break plays, from its start, and is not jumped.
    await rows.first().tap();
    await page.waitForTimeout(3000);
    const hearing = await page.evaluate(() => document.querySelector("audio")!.currentTime);
    check(
      "breaks: Hear it plays the break and doesn't skip it",
      hearing > all[0].startSeconds + 1.5 && hearing < all[0].startSeconds + 6,
      `3s after the tap at ${hearing.toFixed(1)}s (break ${all[0].startSeconds.toFixed(1)}s to ${all[0].endSeconds.toFixed(1)}s)`,
    );
    // …once: left and come back to, it is skipped again, and says so.
    await seekAndWait(long.startSeconds + 2);
    const again = await seekAndWait(all[0].startSeconds + 5);
    const said = await page.getByText(/^Skipped a .+ break$/).count();
    check(
      "breaks: a skip says so on screen, over the player",
      again >= all[0].endSeconds - 0.5 && said === 1,
      `to ${again.toFixed(1)}s; ${said} toast`,
    );

    // Off: the same seek plays on, and the line is whole again.
    await page.getByRole("switch", { name: "Skip breaks" }).tap();
    const off = await seekAndWait(all[0].startSeconds + 5);
    const offLabel = (await chip.innerText()).trim();
    const offTrack = await page
      .locator('[aria-modal="true"] input[aria-label="Seek"], input[aria-label="Seek"].w-full').first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--range-track"));
    check(
      "breaks: switched off, the break plays",
      off < all[0].startSeconds + 10 && !/^Skipping/.test(offLabel) && !/#f5c66a/i.test(offTrack),
      `from ${(all[0].startSeconds + 5).toFixed(1)}s to ${off.toFixed(1)}s; "${offLabel}"`,
    );
    await page.getByRole("switch", { name: "Skip breaks" }).tap();

    // A recording with no break has no such control: it was on every one.
    await page.evaluate(() => document.querySelector("audio")!.pause());
    await page.goto(`${BASE}/surah/${PLAIN_SURAH}`);
    const others = page.locator('button[aria-label^="Play "]');
    await others.first().waitFor({ timeout: 15_000 });
    let tried = false;
    // By name, read once: a row that starts playing is renamed "Pause …",
    // which shifted every index after it. And the newest recitation asked
    // about is the row's: a late answer is the last row's.
    let newest = "";
    page.on("request", (r) => {
      newest = r.url().match(/\/api\/tracks\/([^/]+)\/ayat/)?.[1] ?? newest;
    });
    for (const label of await others.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!))) {
      const row = page.locator(`button[aria-label="${label}"]`);
      if ((await row.count()) !== 1) continue;
      await row.tap();
      await page.waitForTimeout(1500);
      const r = await page.request.get(`${BASE}/api/tracks/${newest}/ayat`).catch(() => null);
      const theirs = r?.ok() ? await r.json().catch(() => null) : null;
      const its: Ayah[] = theirs?.ayat ?? [];
      if (its.length === 0 || (theirs?.breaks ?? []).length > 0) continue;
      await page.locator('button[aria-label="Open now playing"]').tap();
      await page.getByRole("button", { name: "Timer" }).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(2500);
      check(
        "breaks: no control on a recording without one",
        (await page.getByRole("button", { name: /breaks?$/ }).count()) === 0 &&
          (await page.getByText("Skip gaps").count()) === 0,
        `surah ${PLAIN_SURAH}, ${its.length} ayat timed`,
      );
      tried = true;
      break;
    }
    if (!tried) check("breaks: no control on a recording without one", false, `nothing in surah ${PLAIN_SURAH} to try it on; set PHONE_PLAIN_SURAH`);
    await page.context().close();
    return;
  }
  await page.context().close();
  throw new Error(`No recitation of surah ${BREAK_SURAH} here has a confirmed break; run pnpm breaks:check, or set PHONE_BREAK_SURAH.`);
}

/**
 * A play started on a surah page says so. The queue goes on with that
 * reciter's following surahs, so the player named the reciter over a play
 * started from the surah (found walking the app as a tester, Nov 2026);
 * once it moves on to his next surah, the reciter is the right name.
 */
async function checkPlayingFrom(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/surah/${SURAH}`);
  const name = (await page.locator("h1").first().textContent())?.trim() ?? "";
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return a && !a.paused;
  }, null, { timeout: 30_000 });
  await page.evaluate(() => {
    document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.muted = true;
  });
  await page.locator('button[aria-label="Open now playing"]').tap();
  const header = page.locator("header p").filter({ hasText: /Playing from|Now playing/ }).first();
  await header.waitFor();
  // The reciter's following surahs arrive behind the play.
  await page.waitForTimeout(2500);
  const first = (await header.innerText()).replace(/\s+/g, " ").trim();
  check("a play from a surah page names the surah", /playing from surah/i.test(first) && first.includes(name), `"${first}"`);
  const next = page.locator('button[aria-label="Next"]:not([disabled])').last();
  if (!(await next.count())) {
    check("and the reciter once it moves on", true, "nothing after it in this library");
  } else {
    await next.tap();
    await page.waitForTimeout(800);
    const after = (await header.innerText()).replace(/\s+/g, " ").trim();
    check("and the reciter once it moves on", !/playing from surah/i.test(after), `"${after}"`);
  }
  await page.context().close();
}

/**
 * The credit line under the reciter (components/credit-line.tsx, the owner's
 * pick Dec 11 2026: Credits behind ⋮ wasn't found). In the player it names
 * who posted the recitation, opens the original in a new tab, is a 44px
 * target, and holds its height, so nothing under it moves when it answers.
 * On Discover every passage carries one, and a YouTube passage opens where
 * the passage starts, not where the recitation does.
 */
async function checkCreditLine(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/surah/${process.env.PHONE_CREDIT_SURAH ?? 50}`);
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return a && !a.paused;
  }, null, { timeout: 30_000 });
  await page.evaluate(() => {
    document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.muted = true;
  });
  await page.locator('button[aria-label="Open now playing"]').tap();
  const seek = page.locator('.sheet-rise.z-50 input[aria-label="Seek"]');
  await seek.waitFor();
  // From the title, not the screen: the sheet is still rising as this reads.
  const fromTitle = () =>
    seek.evaluate((e) => Math.round(e.getBoundingClientRect().top - e.closest(".sheet-rise")!.querySelector("h2")!.getBoundingClientRect().top));
  const before = await fromTitle();
  const line = page.locator(".sheet-rise.z-50 [data-credit-line]").first();
  const shown = await line.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  check("the player credits who posted it", shown, shown ? `"${(await line.innerText()).trim()}"` : "no line (a sent file?)");
  if (shown) {
    const after = await fromTitle();
    check("nothing under it moves as it answers", before === after, `scrubber ${before} → ${after}`);
    // The times belong to the line (Dec 14 2026): the range field is 44px
    // for a thumb and takes 40 back in margin, but as an inline box its line
    // put the descender's room under it and the times sat 34px below the
    // line they count, nearer the transport than the scrubber.
    const gap = await seek.evaluate((e) => {
      const s = e.getBoundingClientRect();
      return Math.round(e.nextElementSibling!.getBoundingClientRect().top - (s.top + s.height / 2));
    });
    check("the times sit just under the line they count", gap >= 4 && gap <= 12, `${gap}px under it`);
    const box = (await line.boundingBox())!;
    check("the line is a thumb's target", box.height >= 44, `${Math.round(box.height)}px tall`);
    const [href, target] = await line.evaluate((e) => [e.getAttribute("href"), e.getAttribute("target")]);
    check("it opens the original, in a new tab", /^https?:\/\//.test(href ?? "") && target === "_blank", `${href} ${target}`);
  }

  const res = await page.request.get(`${BASE}/api/clips`);
  const body = (await res.json()) as { clips?: { credit?: { platform: string; opensAt: number | null; href: string | null } | null; startSeconds: number }[] };
  const clips = body.clips ?? [];
  check("every Discover passage carries its credit", clips.length > 0 && clips.every((c) => c.credit !== undefined), `${clips.filter((c) => c.credit).length} of ${clips.length} credited`);
  const yt = clips.filter((c) => c.credit?.platform === "youtube" && c.credit.opensAt !== null);
  check(
    "a YouTube passage opens at its own moment",
    yt.every((c) => c.credit!.opensAt! >= Math.floor(c.startSeconds) && c.credit!.href!.includes(`t=${c.credit!.opensAt}s`)),
    yt.length ? yt.slice(0, 3).map((c) => `${Math.floor(c.startSeconds)}s → ${c.credit!.opensAt}s`).join(", ") : "none in this draw",
  );
  await page.context().close();
}

/**
 * When a recitation ends, the next one is already loading in that same
 * moment, not a render later. With the phone locked, iOS may freeze a page
 * the instant its sound stops, and the owner's queue stopped there between
 * recitations (Nov 27 2026); the Simulator doesn't freeze it, so this
 * reads the element's address inside the `ended` dispatch itself, after
 * the player's own listener ran. Fails with the start moved back into the
 * load effect.
 */
async function checkNextOnEnd(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/surah/112`);
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return a && !a.paused && Number.isFinite(a.duration) && a.duration > 0;
  }, null, { timeout: 30_000 });
  await page.waitForSelector('button[aria-label="Next"]:not([disabled])', { timeout: 10_000 }).catch(() => null);
  const result = await page.evaluate(
    () =>
      new Promise<{ before: string; inEnded: string; playingAfter: boolean }>((resolve) => {
        const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
        a.muted = true;
        const before = a.src;
        // Added after the player's own listener, so it hears the event second.
        a.addEventListener(
          "ended",
          () => {
            const inEnded = a.src;
            setTimeout(() => resolve({ before, inEnded, playingAfter: !a.paused }), 1500);
          },
          { once: true },
        );
        a.currentTime = Math.max(0, a.duration - 0.4);
      }),
  );
  check(
    "the next recitation loads in the ended event itself",
    result.inEnded !== result.before,
    result.inEnded !== result.before ? "address changed inside ended" : "still the finished recitation",
  );
  check("and plays", result.playingAfter, result.playingAfter ? "playing" : "paused");
  await page.context().close();
}

/**
 * A lock-screen Play that iOS held while the page slept, let go when the app
 * is opened, doesn't start the recitation (lib/audio-session.ts,
 * `heldOverPlay`; the owner's log, Nov 30 2026). WebKit here never freezes
 * the page, so the sleep is acted: the page is told it is hidden, the clock
 * moved on a minute, then shown, and play() is called with no tap in the
 * same instant — what iOS does on thawing. Playwright's evaluate counts as
 * a tap (userActivation.isActive is true inside it), so "no tap" is acted
 * too, as the phone's log reported it. The control is the same play
 * after a hidden spell of a second, which must keep playing.
 */
async function checkHeldOverPlay(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/surah/112`);
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return a && !a.paused && a.readyState >= 2;
  }, null, { timeout: 30_000 });
  const run = (hiddenMs: number) =>
    page.evaluate(async (hiddenMs) => {
      const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
      a.muted = true;
      a.pause();
      await new Promise((r) => setTimeout(r, 300));
      const setHidden = (h: boolean) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
        document.dispatchEvent(new Event("visibilitychange"));
      };
      const realNow = Date.now.bind(Date);
      Object.defineProperty(navigator, "userActivation", { configurable: true, get: () => ({ isActive: false, hasBeenActive: true }) });
      setHidden(true);
      const shift = hiddenMs;
      Date.now = () => realNow() + shift;
      setHidden(false);
      await a.play().catch(() => {});
      await new Promise((r) => setTimeout(r, 800));
      const playing = !a.paused;
      Date.now = realNow;
      return playing;
    }, hiddenMs);
  // A real second between this run and the last, so the wake window of one
  // isn't the other's.
  const slept = await run(60_000);
  check("a play held over a sleep doesn't start it", !slept, slept ? "started playing" : "stayed paused");
  await page.waitForTimeout(2000);
  const awake = await run(1000);
  check("a play after a short hide still plays", awake, awake ? "playing" : "was stopped");
  await page.context().close();
}

/**
 * A deploy or a dropped connection doesn't reload the page under a playing
 * recitation (lib/hold-reload.ts). The owner's audio log, Nov 30 2026: taps
 * on Circles while another session deployed reloaded the app three times in
 * 26 seconds and the recitation went with it — Next turns a navigation whose
 * fetch fails into a full page load. The deploy's 502 is put on every
 * request here; a circle is the screen that showed it, since its board is
 * fetched on every tap. Then: tapped again while still down (Next's router
 * must not be left stuck), the server back (everything opens, same page),
 * and paused (the reload may go ahead — nothing to lose).
 */
async function checkHoldReload(browser: Browser) {
  type Seen = { same: boolean; playing: boolean; path: string };
  // A page playing on Home with a circle row to tap, or null with no circle.
  const playingOnHome = async () => {
    const page = await signedInPage(browser);
    const loads = { n: 0 };
    page.on("load", () => loads.n++);
    await page.goto(`${BASE}/surah/112`);
    // The dev server's issue badge sits over the tab bar and takes the taps;
    // it is dev-only and says nothing about this.
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.locator("button", { hasText: /^Play$/ }).first().tap();
    await page.waitForFunction(() => {
      const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
      return a && !a.paused && a.currentTime > 0.2;
    }, null, { timeout: 30_000 });
    await page.evaluate(() => {
      document.querySelector("audio")!.muted = true;
      (window as unknown as { __samePage: boolean }).__samePage = true;
    });
    await page.locator('nav a[href="/"]').first().tap();
    const row = page.locator('a[href^="/circles/"]').first();
    try {
      await row.waitFor({ timeout: 30_000 });
    } catch {
      check("a deploy doesn't reload under the recitation", false, `no circle row on ${page.url()}; the owner needs a circle locally`);
      await page.context().close();
      return null;
    }
    // The Friends sheet, once per account (components/profile-notice.tsx),
    // stands over the row until it is closed.
    const notice = page.locator('[role="dialog"]').getByRole("button", { name: "Done" });
    if (await notice.waitFor({ timeout: 2500 }).then(() => true, () => false)) {
      await notice.tap();
      await notice.waitFor({ state: "detached" });
    }
    const state = async (path?: RegExp): Promise<Seen> => {
      if (path) await page.waitForURL(path, { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(1500);
      return page.evaluate(() => {
        const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
        return { same: Boolean((window as unknown as { __samePage?: boolean }).__samePage), playing: Boolean(a && !a.paused), path: location.pathname };
      });
    };
    const said = (s: Seen) => `${s.same ? "same page" : "page reloaded"}, ${s.playing ? "playing" : "silent"}, ${s.path}, ${loads.n} load(s)`;
    // Caddy's answer for the minute a deploy takes, on every request.
    const down = () => page.route("**/*", (r) => r.fulfill({ status: 502, body: "" }));
    return { page, row, loads, state, said, down };
  };

  const a = await playingOnHome();
  if (!a) return;
  await a.down();
  await a.row.tap();
  const held = await a.state();
  check("a tap during a deploy keeps the recitation", held.same && held.playing, a.said(held));
  await a.page.waitForTimeout(3000);
  await a.row.tap();
  const again = await a.state();
  check("and a second tap there is held too", again.same && again.playing, a.said(again));
  await a.page.evaluate(() => document.querySelector("audio")!.pause());
  const before = a.loads.n;
  await a.row.tap();
  await a.page.waitForTimeout(2500);
  check("paused, the load is left to happen", a.loads.n > before, `${a.loads.n - before} load(s) after the pause`);
  await a.page.context().close();

  const b = await playingOnHome();
  if (!b) return;
  await b.down();
  await b.row.tap();
  await b.state();
  await b.page.unroute("**/*");
  await b.page.locator('nav a[href="/library"]').first().tap();
  const tab = await b.state(/\/library/);
  check("the app still navigates after a hold", tab.same && tab.playing && tab.path === "/library", b.said(tab));
  await b.page.locator('nav a[href="/"]').first().tap();
  await b.page.locator('a[href^="/circles/"]').first().tap();
  const back = await b.state(/\/circles\//);
  check("with the server back the circle opens", back.same && back.playing && back.path.startsWith("/circles/"), b.said(back));
  await b.page.context().close();
}

/**
 * An app left open picks up a new build where no one sees it
 * (lib/build-check.ts). Dec 7 2026: a friend's phone was still on the
 * morning's build at 12:41, three hours after a Discover fix went live —
 * nothing told an open page about a deploy unless it fetched a screen.
 * The server is made to answer a newer build; the page is acted hidden.
 */
async function checkNewBuild(browser: Browser) {
  const open = async () => {
    const page = await signedInPage(browser);
    await page.addInitScript(() => {
      let h = false;
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
      (window as unknown as { __hide: (v: boolean) => void }).__hide = (v) => {
        h = v;
        document.dispatchEvent(new Event("visibilitychange"));
      };
    });
    await page.route("**/api/build", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ build: "newer-than-this-page" }) }));
    const loads = { n: 0 };
    page.on("load", () => loads.n++);
    const asked = page.waitForResponse((r) => r.url().endsWith("/api/build"), { timeout: 15_000 }).catch(() => null);
    return { page, loads, asked };
  };
  const mark = (page: Page) => page.evaluate(() => void ((window as unknown as { __same: boolean }).__same = true));
  const same = (page: Page) => page.evaluate(() => Boolean((window as unknown as { __same?: boolean }).__same)).catch(() => false);
  const hide = (page: Page, v: boolean) => page.evaluate((x) => (window as unknown as { __hide: (v: boolean) => void }).__hide(x), v);

  // Nothing loaded: in front it stays, hidden it reloads, and only once.
  const a = await open();
  await a.page.goto(`${BASE}/library`);
  await a.asked;
  await mark(a.page);
  await a.page.waitForTimeout(2000);
  check("a new build in front of the listener: no reload", await same(a.page), `${a.loads.n} load(s)`);
  await hide(a.page, true);
  await a.page.waitForTimeout(4000);
  check("hidden with nothing playing, it loads the new build", !(await same(a.page)), `${a.loads.n} load(s)`);
  await a.page.waitForLoadState("load");
  await a.page.waitForTimeout(2500);
  await mark(a.page);
  await hide(a.page, true);
  await a.page.waitForTimeout(4000);
  check("and only once for that build (no reload loop)", await same(a.page), `${a.loads.n} load(s)`);
  await a.page.context().close();

  // A recitation sounding, then paused part way: the lock screen still has it.
  const b = await open();
  await b.page.goto(`${BASE}/surah/112`);
  await b.page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await b.page.locator("button", { hasText: /^Play$/ }).first().tap();
  await b.page.waitForFunction(() => {
    const el = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return el && !el.paused && el.currentTime > 0.5;
  }, null, { timeout: 30_000 });
  await b.asked;
  await b.page.evaluate(() => void (document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.muted = true));
  await mark(b.page);
  await hide(b.page, true);
  await b.page.waitForTimeout(4000);
  check("hidden while a recitation sounds: no reload", await same(b.page), `${b.loads.n} load(s)`);
  await b.page.evaluate(() => document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.pause());
  await b.page.waitForTimeout(4000);
  check("paused part way while hidden: no reload (lock-screen tile kept)", await same(b.page), `${b.loads.n} load(s)`);
  await b.page.context().close();
}

/**
 * A lock-screen Play while hidden resumes a levelled stream from the
 * recitation's own address, at the same place (lib/stuck-resume.ts: on the
 * owner's phone the worker's stream stalled in the background). The lock
 * screen's handler is caught as the page registers it, and called with the
 * page acted hidden. Development has no service worker, so the levelled
 * address is put on by hand; the server answers /level-audio the same.
 */
async function checkLockResume(browser: Browser) {
  const page = await signedInPage(browser);
  await page.addInitScript(() => {
    const w = window as unknown as { __h: Record<string, MediaSessionActionHandler | null> };
    w.__h = {};
    const proto = MediaSession.prototype;
    const set = proto.setActionHandler;
    proto.setActionHandler = function (a, h) {
      w.__h[a] = h;
      return set.call(this, a, h);
    };
  });
  await page.goto(`${BASE}/surah/${SURAH}`);
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return a && !a.paused && a.currentTime > 1;
  }, null, { timeout: 30_000 });
  const r = await page.evaluate(async () => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
    a.muted = true;
    const own = a.src;
    a.src = `/level-audio?u=${encodeURIComponent(own)}&g=0`;
    a.currentTime = 0;
    await new Promise((res) => a.addEventListener("loadedmetadata", res, { once: true }));
    a.currentTime = 20;
    await a.play();
    await new Promise((res) => setTimeout(res, 800));
    a.pause();
    const from = a.currentTime;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    const h = (window as unknown as { __h: Record<string, MediaSessionActionHandler | null> }).__h;
    if (!h.play) throw new Error(`no play handler caught: ${Object.keys(h).join(",")}`);
    h.play({ action: "play" });
    // The swap fetches the recitation again before it sounds.
    await new Promise((res) => setTimeout(res, 6000));
    const log = JSON.parse(localStorage.getItem("layl:audio-log") ?? "[]") as { what: string }[];
    return { own, src: a.src, from, at: a.currentTime, playing: !a.paused, log: log.slice(-12).map((e) => e.what) };
  });
  check("hidden, Play resumes from the recitation's own address", r.src === r.own, r.src.slice(0, 70));
  check("at the same place, and plays", r.playing && r.at >= r.from && r.at - r.from < 8, `${r.from.toFixed(1)}s → ${r.at.toFixed(1)}s, ${r.playing ? "playing" : "paused"}`);
  check("and the log says so", r.log.includes("resumed direct") && r.log.includes("lock screen play sounding"), r.log.join(", "));
  await page.context().close();
}

/**
 * The feed meets the tab bar with nothing between them. Its bottom was the
 * bar's height rounded to a whole pixel, and in the Home Screen app the
 * home-indicator padding makes that height fractional: on the owner's
 * iPhone a sliver under a point tall was left open, with the screen
 * underneath showing through as white specks (Nov 22 2026). Playwright has
 * no safe area, so a fractional one is given to the bar here.
 */
async function checkFeedMeetsBar(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(1500);
  await page.locator("nav a[href='/discover']").first().tap();
  await page.waitForSelector("[data-pager]");
  // Every fraction of a pixel, since which ones open a gap depends on the
  // bar's own height.
  let worst = -Infinity;
  let at = 0;
  for (let tenth = 0; tenth < 10; tenth++) {
    const pad = 34 + tenth / 10;
    // A spacer, not padding: the feed's ResizeObserver watches the bar's
    // content box, which padding doesn't change.
    await page.evaluate((pad) => {
      const bar = document.querySelector<HTMLElement>("[data-bottom-stack]")!;
      let spacer = bar.querySelector<HTMLElement>("[data-test-spacer]");
      if (!spacer) {
        spacer = document.createElement("div");
        spacer.dataset.testSpacer = "";
        bar.append(spacer);
      }
      spacer.style.height = `${pad}px`;
    }, pad);
    await page.waitForTimeout(250);
    const gap = await page.evaluate(() => {
      const feed = document.querySelector<HTMLElement>("[data-pager]")!.parentElement!;
      const bar = document.querySelector<HTMLElement>("[data-bottom-stack]")!;
      return bar.getBoundingClientRect().top - feed.getBoundingClientRect().bottom;
    });
    if (gap > worst) [worst, at] = [gap, pad];
  }
  check("the feed meets the tab bar, no gap", worst <= 0, `worst ${worst.toFixed(2)}px between them, with a ${at}px spacer in the bar`);
  await page.context().close();
}

/**
 * The page under a sheet is as tall as the screen. A sheet pins the body
 * (lib/scroll-lock.ts), which leaves the document with nothing in it, and an
 * iOS Home Screen app then lays the page out 62pt short of the bottom edge:
 * every fixed layer, the sheet and its backdrop included, stopped there over
 * a strip of bare page (owner's recording, follow-along's Text sheet, Nov 30
 * 2026; measured in the Simulator's Home Screen app, innerHeight 812 of 874).
 * WebKit here never shortens the page (its root is the full 659px either
 * way), so the strip can't be seen from here; what this holds is the floor
 * that stops it, `html { min-height: 100lvh }` in app/globals.css, still in
 * force with the body pinned. Without the rule it reads 0px. The strip itself
 * is checked in the Simulator's Home Screen app.
 */
async function checkFullHeight(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/`);
  await page.locator('button[aria-label^="More options for"]').first().tap();
  await page.locator('[role="dialog"]').first().waitFor();
  const m = await page.evaluate(() => ({
    pinned: getComputedStyle(document.body).position,
    floor: parseFloat(getComputedStyle(document.documentElement).minHeight) || 0,
    screen: window.innerHeight,
  }));
  check("with a sheet open the page is held to the screen", m.pinned === "fixed" && m.floor >= m.screen, `body ${m.pinned}, page floor ${m.floor}px of ${m.screen}px`);
  await page.context().close();
}

/**
 * A sheet that opens with a field is already standing where the keyboard
 * will be when the field takes focus. The owner's recording (Nov 30 2026,
 * "Start or join a circle"): the field took focus at the foot of the screen,
 * iOS pushed the page up about 250pt to show it, and the sheet was lifted
 * the rest of the way afterwards; in the Simulator a field tapped behind the
 * keyboard does the same (innerHeight 874 to 505, scrollY 369). So
 * components/keyboard-watch.tsx lifts the sheets inside the `focus()` call
 * itself, by the height the keyboard had last time. WebKit here has no
 * keyboard: what this holds is where the field is at that moment (0px of
 * lift without the fix, the field 100pt and more into where the keys go),
 * and that a keyboard which never comes lets the sheet back down. The motion
 * is checked in the Simulator's Home Screen app.
 */
async function checkKeyboardLift(browser: Browser) {
  const page = await signedInPage(browser);
  await page.addInitScript(() => {
    document.addEventListener("focusin", (e) => {
      const field = e.target as HTMLElement;
      if (!field.closest('[role="dialog"]')) return;
      // Read once the script that focused it is done, which is when iOS
      // reads it (a field moved after `focus()` is found where it was moved
      // to), and on every frame of the rise after that: the sheet slides up
      // around a field that has to stay where it is.
      const w = window as unknown as { __lift?: { inset: number; fieldBottom: number; screen: number } };
      const until = performance.now() + 700;
      const read = () => {
        const bottom = field.getBoundingClientRect().bottom;
        w.__lift = {
          inset: parseFloat(document.documentElement.style.getPropertyValue("--keyboard-inset")) || w.__lift?.inset || 0,
          fieldBottom: Math.max(bottom, w.__lift?.fieldBottom ?? 0),
          screen: window.innerHeight,
        };
        if (performance.now() < until) requestAnimationFrame(read);
      };
      queueMicrotask(read);
    });
  });
  await page.goto(`${BASE}/`);
  await page.locator("button", { hasText: /Start (or join )?a circle/ }).first().tap();
  await page.locator('[role="dialog"] input').first().waitFor();
  await page.waitForTimeout(750);
  const at = await page.evaluate(
    () => (window as unknown as { __lift?: { inset: number; fieldBottom: number; screen: number } }).__lift ?? null,
  );
  check(
    "a sheet's field is above where the keyboard will stand, from focus to the end of the rise",
    !!at && at.inset > 150 && at.fieldBottom <= at.screen - at.inset,
    at ? `lifted ${at.inset}px; field never below ${Math.round(at.fieldBottom)}px, keys from ${at.screen - at.inset}px` : "the field never took focus",
  );
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => document.documentElement.style.getPropertyValue("--keyboard-inset"));
  check("with no keyboard after a second, the sheet comes back down", after === "0px", `inset ${after}`);
  await page.context().close();
}

/**
 * A tester's Send opens the reciter sheet (components/reciter-sheet.tsx).
 * Two phone bugs found in the Simulator, Dec 10 2026: with eight rows, Send
 * went under the sheet's fold (here, on a 659pt screen) and under Safari's
 * bar; and "New reciter" shrank the sheet so its field sat where the keys
 * would stand, unfocused, and tapping it made iOS scroll the page ~290pt.
 * Held: Send is what a finger on it touches; after New reciter the field
 * has focus at once and sits above where the keyboard will stand
 * (KEYBOARD_GUESS, 0.42 of the screen, components/keyboard-watch.tsx).
 */
async function checkReciterSheet(browser: Browser) {
  const context = await browser.newContext(DEVICE);
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  const res = await page.request.get(`${BASE}/api/dev/as?role=tester`, { maxRedirects: 0 });
  if (res.status() >= 400) throw new Error(`Couldn't sign in as a tester (${res.status()})`);
  await page.goto(`${BASE}/add`);
  // Typed before React takes the page over, the field's text never reaches
  // its state and Send stays off.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1000);
  const dialog = page.locator('[role="dialog"]');
  // Dec 15 2026: what Instagram's Share sheet hands over (a caption naming
  // the reciter's handle, then a /share/ address) was refused under the
  // field. It must open the sheet like any link; nothing is sent here.
  await page.getByRole("textbox", { name: "Link" }).fill("Watch this by @some.qari https://www.instagram.com/share/reel/BAzzLaylTst?igsh=abc");
  await page.getByRole("button", { name: "Send", exact: true }).tap();
  const opened = await dialog.getByRole("button", { name: "New reciter" }).waitFor({ timeout: 4000 }).then(() => true, () => false);
  const said = opened ? await dialog.textContent() : await page.locator("form").first().textContent();
  check("Add: an Instagram share caption opens the reciter sheet", opened && /instagram\.com\/share\/reel\/BAzzLaylTst/.test(said ?? ""), (said ?? "").slice(0, 160));
  if (opened) {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached", timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
  await page.getByRole("textbox", { name: "Link" }).fill("https://www.tiktok.com/@zzlayltst/video/7700000000000000066");
  await page.getByRole("button", { name: "Send", exact: true }).tap();
  await dialog.getByRole("button", { name: "New reciter" }).waitFor();
  await page.waitForTimeout(700);
  const send = await dialog.getByRole("button", { name: "Send", exact: true }).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { touched: !!hit && el.contains(hit), bottom: Math.round(r.bottom), screen: window.innerHeight };
  });
  check("reciter sheet: Send is in view, under the finger", send.touched, `Send's foot at ${send.bottom}px of ${send.screen}`);
  await dialog.getByRole("button", { name: "New reciter" }).tap();
  await page.waitForTimeout(100);
  const field = await page.evaluate(() => {
    const el = document.querySelector('[role="dialog"] input[aria-label="Reciter"]');
    if (!el) return null;
    return { focused: document.activeElement === el, bottom: Math.round(el.getBoundingClientRect().bottom), keys: Math.round(window.innerHeight * (1 - 0.42)) };
  });
  check(
    "reciter sheet: New reciter focuses its field above where the keys will stand",
    !!field && field.focused && field.bottom <= field.keys,
    field ? `focused ${field.focused}, field's foot ${field.bottom}px, keys from ${field.keys}px` : "no field",
  );
  await context.close();
}

/**
 * A reciter's photo runs up behind the clock while their page is at its top.
 * The layout's status-bar fade sat over it in the Home Screen app: the
 * owner's screenshot (Nov 30 2026) had the picture starting under a dark
 * strip, the reciter's forehead cut off. WebKit here has no top inset, so
 * the strip is 0 tall; what this holds is that it is switched off at the top
 * of the page, back on once the page moves, and back on for the next page.
 * How it looks is checked in the Simulator's Home Screen app.
 */
async function checkBand(browser: Browser) {
  const page = await signedInPage(browser);
  const fade = () => page.evaluate(() => getComputedStyle(document.querySelector("div[data-top-fade]")!).opacity);
  await page.goto(`${BASE}/reciters`);
  const before = await fade();
  await page.locator('a[href^="/reciter/"]').first().tap();
  await page.waitForURL(/\/reciter\//);
  await page.waitForFunction(() => document.documentElement.dataset.topFade === "off", null, { timeout: 5000 }).catch(() => null);
  await page.waitForTimeout(300);
  const atTop = await fade();
  check("at the top of a reciter's page nothing covers the photo", atTop === "0", `status-bar fade opacity ${atTop} (other pages ${before})`);
  // The photo is a square in the page, wholly below the status bar; only a
  // blur of it is behind the island and clock, so they never sit on the
  // reciter's head (Nov 30 2026). This WebKit has no inset; the probe makes
  // the check exact on a phone too.
  const photo = await page.evaluate(() => {
    const img = document.querySelector<HTMLImageElement>("img[data-band-photo]");
    if (!img) return null;
    const probe = document.createElement("div");
    probe.style.height = "env(safe-area-inset-top, 0px)";
    document.body.append(probe);
    const inset = probe.getBoundingClientRect().height;
    probe.remove();
    const box = img.getBoundingClientRect();
    return { top: box.top, inset, width: box.width, height: box.height };
  });
  check(
    "the reciter's photo is a whole square below the status bar",
    !!photo && photo.top >= photo.inset && photo.width > 150 && Math.abs(photo.width - photo.height) < 1,
    photo ? `photo ${photo.width}x${photo.height} at ${photo.top}pt, inset ${photo.inset}` : "no photo on the first reciter",
  );
  await page.evaluate(() => window.scrollTo(0, 200));
  await page.waitForTimeout(400);
  const scrolled = await fade();
  check("scrolled, the status-bar fade is back", scrolled === "1", `opacity ${scrolled}`);
  await page.goto(`${BASE}/reciters`);
  const after = await fade();
  check("and it is back on the next page", after === "1", `opacity ${after}`);
  await page.context().close();
}

/**
 * Every row of a sheet opened from the reciter page's header is on top and
 * takes the tap. The camera and ⋮ sit in `relative z-10` layers, and a sheet
 * drawn inside one came up under the tab bar (z-40): Replace photo half
 * covered and Remove photo off the screen, so the photo couldn't be edited
 * (the owner, Nov 30 2026). BottomSheet draws into document.body since.
 */
async function checkHeaderSheets(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/reciters`);
  const hrefs = await page.locator('a[href^="/reciter/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  // A reciter with a photo, so the camera opens its sheet (with none it goes
  // straight to the file picker).
  let found = false;
  for (const href of [...new Set(hrefs)].slice(0, 15)) {
    await page.goto(`${BASE}${href}`);
    if (await page.locator('button[aria-label="Replace photo"]').count()) { found = true; break; }
  }
  check("a reciter with a photo to open the sheets on", found, found ? page.url().replace(BASE, "") : "none in the first 15");
  const opener = [
    ['button[aria-label="Replace photo"]', "the photo's sheet"],
    ['button[aria-label^="More options for"]', "the reciter's ⋮ sheet"],
  ] as const;
  for (const [selector, label] of opener) {
    if (!(await page.locator(selector).count())) continue;
    await page.locator(selector).first().tap();
    await page.waitForSelector('[role="dialog"]');
    await page.waitForTimeout(600);
    const rows = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')!;
      return [...dialog.querySelectorAll("button")]
        .filter((b) => b.getAttribute("aria-label") !== "Close")
        .map((b) => {
          const r = b.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { text: b.textContent?.trim() ?? "", ok: !!hit && b.contains(hit) };
        });
    });
    const covered = rows.filter((r) => !r.ok).map((r) => r.text);
    check(`every row of ${label} takes a tap`, rows.length > 0 && covered.length === 0, covered.length ? `covered: ${covered.join(", ")}` : `${rows.length} rows`);
    await page.keyboard.press("Escape");
    await page.waitForSelector('[role="dialog"]', { state: "detached" });
  }

  // The photo itself opens the same sheet (Nov 30 2026, "as intuitive as
  // possible").
  if (found) {
    await page.locator('button[aria-label="Edit photo"]').tap();
    const sheet = await page.waitForSelector('[role="dialog"]', { timeout: 3000 }).catch(() => null);
    const title = sheet ? await sheet.getAttribute("aria-label") : null;
    check("a tap on the photo opens Replace and Remove", !!title?.endsWith("photo"), title ?? "nothing opened");
    await page.keyboard.press("Escape");
    await page.waitForSelector('[role="dialog"]', { state: "detached" });

    // The cropper: a square, as the page draws the photo, with Cancel and
    // Save on top and taking taps. The save is answered with a failure here
    // (nothing is written): the cropper must stay, say why, and keep the
    // crop to try again — it used to close on Save and lose it.
    await page.route("**/api/reciters/*/photo", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Test failure" }) })
        : route.continue(),
    );
    await page.locator('input[type="file"]').first().setInputFiles("public/icons/icon-512.png");
    await page.waitForSelector('[role="dialog"][aria-label="Crop photo"]');
    await page.waitForTimeout(800);
    const frame = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>("[data-crop-frame]")!;
      const r = el.getBoundingClientRect();
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius);
      const onTop = (label: string) => {
        const b = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Crop photo"] button')].find((x) => x.textContent?.trim() === label);
        if (!b) return false;
        const br = b.getBoundingClientRect();
        const hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
        return !!hit && b.contains(hit);
      };
      return { w: r.width, h: r.height, radius, save: onTop("Save"), cancel: onTop("Cancel") };
    });
    check(
      "the crop frame is a square with the page's corners",
      Math.abs(frame.w - frame.h) < 1 && frame.radius > 0 && frame.radius < frame.w / 4,
      `${frame.w}x${frame.h}, corner ${frame.radius}px`,
    );
    check("the cropper's Save and Cancel take taps", frame.save && frame.cancel, `save ${frame.save}, cancel ${frame.cancel}`);
    await page.locator('[aria-label="Crop photo"] button', { hasText: "Save" }).tap();
    const said = await page
      .waitForFunction(() => document.querySelector('[aria-label="Crop photo"] [role="status"]')?.textContent?.includes("Test failure"), null, { timeout: 5000 })
      .then(() => true, () => false);
    const stillOpen = await page.locator('[role="dialog"][aria-label="Crop photo"]').count();
    check("a failed save keeps the cropper open and says why", said && stillOpen === 1, `message ${said}, open ${stillOpen === 1}`);
    await page.locator('[aria-label="Crop photo"] button', { hasText: "Cancel" }).tap();
    await page.waitForSelector('[role="dialog"][aria-label="Crop photo"]', { state: "detached" });
  }

  // With no photo, the faint initials take the tap that picks one, and the
  // tap area covers neither the title's pencil nor the ⋮ (Nov 30 2026).
  let bare = false;
  for (const href of [...new Set(hrefs)].slice(0, 60)) {
    await page.goto(`${BASE}${href}`);
    if (await page.locator("[data-band-initials]").count()) { bare = true; break; }
  }
  if (!bare) {
    console.log("      (every reciter has a photo: the initials check had nothing to open)");
  } else {
    const where = await page.evaluate(() => {
      const button = document.querySelector<HTMLElement>("button[data-initials-photo]");
      if (!button) return null;
      const b = button.getBoundingClientRect();
      const initials = document.querySelector("[data-band-initials]")!.getBoundingClientRect();
      const takes = (el: Element | null) => {
        if (!el) return true;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && el.contains(hit);
      };
      const mid = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return {
        over: b.top < initials.bottom && b.bottom > initials.top,
        own: !!mid && button.contains(mid),
        pencil: takes(document.querySelector('button[aria-label^="Honorific:"]')),
        menu: takes(document.querySelector('button[aria-label^="More options for"]')),
      };
    });
    check(
      "with no photo, a tap on the initials picks one",
      !!where && where.over && where.own && where.pencil && where.menu,
      where
        ? `over the initials ${where.over}, takes the tap ${where.own}, pencil free ${where.pencil}, ⋮ free ${where.menu}`
        : "nothing to tap over the initials",
    );
  }
  await page.context().close();
}

/**
 * Search's surah flip (components/surah-order.tsx, Nov 30 2026): one tap turns
 * the grid to 114 first and back, the heading never moves while it does, and
 * the phone keeps the order — on a reload it is in place before React runs
 * (the root layout's first-paint script), so 114-first never paints 1 first.
 */
async function checkSurahOrder(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/search`);
  await page.evaluate(() => localStorage.removeItem("layl.surahOrder"));
  await page.reload();
  const flip = page.locator("button.surah-flip");
  await flip.waitFor();
  const firstTile = () =>
    page.evaluate(() => {
      const tiles = [...document.querySelectorAll<HTMLElement>(".surah-grid > li")];
      const top = tiles.reduce((a, b) => {
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        return rb.top < ra.top - 1 || (Math.abs(rb.top - ra.top) <= 1 && rb.left < ra.left) ? b : a;
      });
      return top.querySelector("a")!.getAttribute("href");
    });
  check("surahs open 1 first", (await firstTile()) === "/surah/1", (await firstTile()) ?? "");
  await flip.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  // Every frame of the flip: where the heading is, and where the page is.
  const watch = page.evaluate(
    () =>
      new Promise<{ moved: number; scrolled: number; frames: number; boxes: number; blankMs: number }>((resolve) => {
        const h = document.querySelector(".surah-flip")!.closest("div")!;
        const y0 = h.getBoundingClientRect().top, s0 = scrollY;
        let moved = 0, scrolled = 0, frames = 0, boxes = 1, blankMs = 0, blankFrom: number | null = null;
        const onScreen = (sel: string) =>
          [...document.querySelectorAll<HTMLElement>(sel)].filter((el) => {
            const r = el.getBoundingClientRect();
            return r.bottom > 0 && r.top < innerHeight;
          });
        // A surah name as seen: its opacity times its ancestors'.
        const seen = (el: Element | null): number =>
          el ? Number(getComputedStyle(el).opacity) * seen(el.parentElement) : 1;
        const t0 = performance.now();
        const tick = () => {
          const now = performance.now();
          frames++;
          moved = Math.max(moved, Math.abs(h.getBoundingClientRect().top - y0));
          scrolled = Math.max(scrolled, Math.abs(scrollY - s0));
          // The tiles' boxes never fade; only the words roll.
          boxes = Math.min(boxes, ...onScreen(".surah-grid > li").map((el) => seen(el)));
          // How long no surah's words, old or new, can be read.
          const strongest = Math.max(0, ...onScreen(".surah-grid > li a > span, body > li a > span").map(seen));
          if (strongest < 0.25) blankFrom ??= now;
          else if (blankFrom !== null) { blankMs = Math.max(blankMs, now - blankFrom); blankFrom = null; }
          if (now - t0 < 900) requestAnimationFrame(tick);
          else resolve({ moved, scrolled, frames, boxes, blankMs });
        };
        requestAnimationFrame(tick);
      }),
  );
  await flip.tap();
  const w = await watch;
  check("one tap puts 114 first", (await firstTile()) === "/surah/114", (await firstTile()) ?? "");
  check("the heading holds still through the flip", w.moved < 1 && w.scrolled < 1, `heading ${w.moved.toFixed(1)}px, page ${w.scrolled}px over ${w.frames} frames`);
  check("the tiles' boxes never fade in the flip", w.boxes > 0.99, `faintest box ${w.boxes.toFixed(2)}`);
  check("the words are never gone for more than a blink", w.blankMs <= 70, `${Math.round(w.blankMs)}ms without a readable name`);
  const label = await flip.getAttribute("aria-label");
  check("the flip says 114 to 1", label === "Surahs from 114 to 1", label ?? "");
  // Reloaded: in place at DOMContentLoaded, before hydration can have run.
  await page.reload({ waitUntil: "commit" });
  const early = await page.evaluate(
    () =>
      new Promise<string | undefined>((resolve) => {
        const read = () => resolve(document.documentElement.dataset.surahOrder);
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", read, { once: true });
        else read();
      }),
  );
  check("a reload is 114-first before any script but the first", early === "desc", String(early));
  await page.waitForLoadState("load");
  check("…and stays so once the page runs", (await firstTile()) === "/surah/114", (await firstTile()) ?? "");
  await page.locator("button.surah-flip").tap();
  await page.waitForTimeout(700);
  check("a second tap puts 1 back first", (await firstTile()) === "/surah/1", (await firstTile()) ?? "");
  await page.context().close();
}

/**
 * The sleep timer stops in the measured quiet after a section's last ayah
 * (lib/sleep-stops.ts measures it, lib/sleep-stop.ts stops there; the
 * owner, Nov 30 2026: only "at an ayah that's permissible to finish at").
 * Set from the full player, its time is made to run out a few seconds
 * before a stored stop by moving the page's clock on: the recitation must
 * play on, then pause inside that stop's quiet and stay there. Before the
 * revamp it paused the moment the clock passed. Needs a recording with
 * stops measured (`pnpm sleep:stops`).
 */
async function checkSleepTimer(browser: Browser) {
  const page = await signedInPage(browser);
  // The dev server's own badge stands on the Timer button; no build has it.
  const noBadge = { content: "nextjs-portal{display:none!important}" };
  await page.goto(`${BASE}/surah/${SURAH}`);
  await page.addStyleTag(noBadge);
  // A recitation with a measured stop: tried in turn, as openFollowAlong does.
  const buttons = page.locator('button[aria-label^="Play "]');
  let stops: { fromSeconds: number; toSeconds: number }[] = [];
  for (let i = 0; i < (await buttons.count()) && stops.length === 0; i++) {
    const res = page
      .waitForResponse((r) => /\/api\/tracks\/[^/]+\/ayat/.test(r.url()), { timeout: 15_000 })
      .catch(() => null);
    await buttons.nth(i).tap();
    const r = await res;
    stops = (r?.ok() ? (await r.json().catch(() => null))?.sleepStops : null) ?? [];
  }
  if (stops.length === 0) {
    check("sleep: a recording with a measured stop", false, `none in surah ${SURAH}; run pnpm sleep:stops or set PHONE_SURAH`);
    await page.context().close();
    return;
  }
  await page.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return a && !a.paused && a.currentTime > 0.2;
  }, null, { timeout: 30_000 });
  await page.evaluate(() => {
    document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.muted = true;
  });

  await page.locator('button[aria-label="Open now playing"]').tap();
  const timer = page.getByRole("button", { name: "Timer" });
  check("sleep: the button reads Timer at rest", (await timer.innerText()).trim() === "Timer", `"${(await timer.innerText()).trim()}"`);
  await timer.tap();
  const sheet = page.getByRole("dialog", { name: "Stop after" });
  await sheet.waitFor({ timeout: 5000 });
  const rows = await sheet.locator("button").allInnerTexts();
  const flat = rows.map((r) => r.replace(/\s+/g, " ").trim()).filter(Boolean);
  check(
    "sleep: the sheet lists what's playing with the time it ends, then the minutes",
    /Now playing \d{1,2}:\d\d\s?(AM|PM)/i.test(flat[0] ?? "") && ["15 min", "30 min", "1 hour"].every((m) => flat.includes(m)),
    flat.slice(0, 5).join(" | "),
  );
  check("sleep: no Turn off while nothing is set", !flat.includes("Turn off"), "");

  // The timer fetches the stops itself once it is set; let that land.
  const own = page
    .waitForResponse((r) => /\/api\/tracks\/[^/]+\/ayat/.test(r.url()), { timeout: 15_000 })
    .catch(() => null);
  await sheet.getByRole("button", { name: "15 min" }).tap();
  const ownRes = await own;
  check("sleep: setting it fetches the stops", ownRes?.ok() === true, ownRes ? `${ownRes.status()}` : "no request");
  const stop = stops[0];
  await page.waitForTimeout(500);

  // Five seconds before the stop, then the clock past the timer's end.
  await page.evaluate((t) => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
    a.currentTime = t;
    const real = Date.now.bind(Date);
    Date.now = () => real() + 16 * 60_000;
  }, stop.fromSeconds - 5);
  await page.waitForTimeout(2000);
  const before = await page.evaluate(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
    return { paused: a.paused, at: a.currentTime };
  });
  const finishing = (await timer.innerText()).trim();
  check("sleep: time up, it says Last section", finishing === "Last section", `"${finishing}"`);
  check(
    "sleep: time up before a stop plays on",
    !before.paused,
    `${before.paused ? "paused" : "playing"} at ${before.at.toFixed(1)}s; stop ${stop.fromSeconds.toFixed(2)}–${stop.toSeconds.toFixed(2)}s`,
  );

  // Where it stops, read a moment after the pause: what happens to a stopped
  // player matters too (Skip breaks once moved it on to the next ayah).
  const stoppedAt = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
        if (a.paused) return resolve(a.currentTime);
        a.addEventListener("pause", () => setTimeout(() => resolve(a.currentTime), 1500), { once: true });
        setTimeout(() => resolve(-1), 10_000);
      }),
  );
  check(
    "sleep: stops inside the measured quiet",
    stoppedAt >= stop.fromSeconds && stoppedAt <= stop.toSeconds,
    `paused at ${stoppedAt.toFixed(2)}s; stop ${stop.fromSeconds.toFixed(2)}–${stop.toSeconds.toFixed(2)}s`,
  );
  const after = (await timer.innerText()).trim();
  check("sleep: stopped, the button reads Timer again", after === "Timer", `"${after}"`);

  await page.context().close();

  // "Stop after" this recitation: its end stops the queue, and the next one,
  // which is there (the surah's first recitation, with the rest after it),
  // doesn't start. Without the pick it would (`pnpm test:phone next`).
  const page2 = await signedInPage(browser);
  await page2.goto(`${BASE}/surah/${SURAH}`);
  await page2.addStyleTag(noBadge);
  await page2.locator('button[aria-label^="Play "]').first().tap();
  await page2.waitForFunction(() => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
    return a && !a.paused && Number.isFinite(a.duration) && a.duration > 0;
  }, null, { timeout: 30_000 });
  await page2.evaluate(() => {
    document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.muted = true;
  });
  await page2.locator('button[aria-label="Open now playing"]').tap();
  const timer2 = page2.getByRole("button", { name: "Timer" });
  await timer2.tap();
  const sheet2 = page2.getByRole("dialog", { name: "Stop after" });
  await sheet2.waitFor({ timeout: 5000 });
  const listed = (await sheet2.locator("button").allInnerTexts()).filter((t) => /Next/.test(t)).length;
  check("sleep: the sheet lists the next recitation too", listed === 1, `${listed}`);
  await sheet2.locator("button", { hasText: "Now playing" }).tap();
  await page2.waitForTimeout(400);
  const picked = (await timer2.innerText()).trim();
  check("sleep: a recitation picked, it says After and its name", /^After \S/.test(picked), `"${picked}"`);
  const ended = await page2.evaluate(
    () =>
      new Promise<{ before: string; after: string; playing: boolean }>((resolve) => {
        const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
        const before = a.src;
        a.addEventListener("ended", () => setTimeout(() => resolve({ before, after: a.src, playing: !a.paused }), 1500), { once: true });
        a.currentTime = Math.max(0, a.duration - 0.6);
        void a.play();
        setTimeout(() => resolve({ before, after: "timeout", playing: !a.paused }), 10_000);
      }),
  );
  check(
    "sleep: it stops at that recitation's end, and the next doesn't start",
    ended.after === ended.before && !ended.playing,
    ended.after === "timeout" ? "never ended" : ended.after === ended.before ? (ended.playing ? "still playing" : "stopped") : "the next one loaded",
  );
  const reset = (await timer2.innerText()).trim();
  check("sleep: and the button reads Timer again", reset === "Timer", `"${reset}"`);
  await page2.context().close();
}

/**
 * The Follow along card on the full player (components/follow-card.tsx): one
 * ayah at a time, the owner's pick 2 (Nov 30 2026) over a rolling card whose
 * ayat sat "so close" they read as overlapping. Across the change to the next
 * ayah, every frame: the two are never both readable at once (the overlap
 * again, for a moment), the gap between them is short, the card's height
 * eases to the new ayah's rather than jumping, and the leaving ayah is gone
 * after. A tap opens follow-along.
 */
async function checkFollowCard(browser: Browser) {
  const page = await signedInPage(browser);
  const { ayat } = await playWithTimeline(page);
  console.log(`      card: ${ayat.length} ayat`);
  // Two ayat that follow on, past the first few, the first short; of
  // different lengths, so the card's height has somewhere to go.
  const fits = (a: Ayah, i: number) =>
    i > 3 && ayat[i + 1]?.ayah === a.ayah + 1 && a.endSeconds - a.startSeconds <= 12;
  const textOf = (a: Ayah) => ((a as Ayah & { text?: string }).text ?? "").trim();
  const at = Math.max(
    ayat.findIndex((a, i) => fits(a, i) && Math.abs(textOf(ayat[i + 1]).length - textOf(a).length) > 25),
    ayat.findIndex(fits),
  );
  const first = ayat[at];
  const next = ayat[at + 1];
  const audio = 'audio:not([data-clip-audio])';
  await page.evaluate(([sel, t]) => { document.querySelector<HTMLAudioElement>(sel as string)!.currentTime = t as number; }, [audio, (first.startSeconds + first.endSeconds) / 2]);
  await page.locator("[data-card-window]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);

  const shown = () =>
    page.evaluate(() => {
      const row = document.querySelector<HTMLElement>("[data-card-focus]")!;
      return { lit: row.hasAttribute("data-card-lit"), text: row.innerText.split("\n")[0].trim(), layers: document.querySelector("[data-card-window]")!.children.length };
    });
  const before = await shown();
  check("card: the ayah heard is shown, lit", before.lit && (!textOf(first) || before.text === textOf(first)), `${before.lit ? "lit" : "unlit"}: ${before.text.slice(0, 30)}`);
  check("card: and only that ayah", before.layers === 1, `${before.layers} in the card`);

  // Every frame across the change: how visible the leaving and the arriving
  // ayah are, and the card's height.
  await page.evaluate(() => {
    const w = window as unknown as { __card: { t: number; out: number; in: number; h: number }[]; __stop: boolean; __leftAs: string | null };
    const box = document.querySelector<HTMLElement>("[data-card-window]")!;
    const first = box.querySelector("[data-card-focus]");
    w.__card = [];
    w.__leftAs = null;
    w.__stop = false;
    const tick = () => {
      let out = 0;
      let inn = 0;
      for (const el of Array.from(box.children) as HTMLElement[]) {
        const o = Number(getComputedStyle(el).opacity);
        if (el === first || !el.hasAttribute("data-card-focus")) {
          out = Math.max(out, o);
          // The leaving ayah's Arabic, the first frame it is the leaving one.
          if (el !== first && w.__leftAs === null) w.__leftAs = getComputedStyle(el.querySelector('[lang="ar"]')!).color;
        } else inn = o;
      }
      w.__card.push({ t: performance.now(), out, in: inn, h: box.getBoundingClientRect().height });
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.evaluate(([sel, t]) => { document.querySelector<HTMLAudioElement>(sel as string)!.currentTime = t as number; }, [audio, next.startSeconds + 0.3]);
  await page.waitForTimeout(1800);
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __card: { t: number; out: number; in: number; h: number }[]; __stop: boolean };
    w.__stop = true;
    return w.__card;
  });
  const begin = frames.findIndex((f) => f.in > 0 || f.out < 1);
  const change = frames.slice(Math.max(0, begin));
  const both = change.filter((f) => f.out > 0.2 && f.in > 0.2).length;
  // The stretch with neither readable, from the first frame the old one is
  // below 0.2 to the first the new one is above it.
  const gone = change.find((f) => f.out <= 0.2);
  const come = change.find((f) => f.in > 0.2);
  const blank = gone && come ? Math.max(0, come.t - gone.t) : NaN;
  // From the first frame recorded, before the change: a height that jumps
  // lands in the very frame the change begins.
  const h0 = frames[0]?.h ?? 0;
  const h1 = frames.at(-1)?.h ?? 0;
  let worst = 0;
  for (let k = 1; k < frames.length; k++) {
    const per60 = Math.max(1, (frames[k].t - frames[k - 1].t) / (1000 / 60));
    worst = Math.max(worst, Math.abs(frames[k].h - frames[k - 1].h) / per60);
  }
  const after = await shown();
  const leftAs = await page.evaluate(() => (window as unknown as { __leftAs: string | null }).__leftAs);
  console.log(`      ayah ${first.ayah} to ${next.ayah}: height ${h0.toFixed(0)} to ${h1.toFixed(0)}px over ${change.length} frames`);
  check("card: the next ayah is shown, lit", after.lit && (!textOf(next) || after.text === textOf(next)), `${after.lit ? "lit" : "unlit"}: ${after.text.slice(0, 30)}`);
  // Lit, it leaves white (rgb, no alpha): drawn unlit it dropped to dim in
  // one frame before it began to fade.
  check("card: the ayah leaving keeps its light", leftAs !== null && /^rgb\(/.test(leftAs), leftAs ?? "never seen leaving");
  check("card: the two are never both readable", begin >= 0 && both === 0, `${both} frames with both over 0.2`);
  check("card: and the gap between them is short", blank <= 160, `${Math.round(blank)}ms with neither readable`);
  check(
    "card: its height eases to the new ayah's",
    Math.abs(h1 - h0) < 4 || worst <= Math.abs(h1 - h0) * 0.25,
    `largest ${worst.toFixed(1)}px per 60Hz frame of ${Math.abs(h1 - h0).toFixed(0)}`,
  );
  check("card: and the old ayah is gone after", after.layers === 1, `${after.layers} in the card`);

  await page.locator("[data-card-window]").tap();
  const opened = await page.locator("[data-ayah]").first().waitFor({ timeout: 3000 }).then(() => true, () => false);
  check("card: a tap opens follow-along", opened, opened ? "open" : "nothing opened");
  await page.context().close();
}

/**
 * Follow-along opens at the size that fits the recitation (lib/arabic-fit.ts,
 * the owner's pick 2, Nov 30 2026): the largest of 36/32/28/24/22 at which
 * its tallest ayah's Arabic fits the reading room (60% of the list), or 24
 * when none does. Measured off the page for a surah of short ayat and one of
 * long ones; the next size up must not have fitted, or it was not the largest.
 */
async function checkFitSize(browser: Browser) {
  for (const surah of [PLAIN_SURAH, Number(process.env.PHONE_LONG_SURAH ?? 33)]) {
    const page = await signedInPage(browser);
    try {
      await playWithTimeline(page, surah);
    } catch {
      check(`fit: a recitation of surah ${surah} with a timeline`, false, "none here; set PHONE_LONG_SURAH");
      await page.context().close();
      continue;
    }
    await page.getByText("Follow along", { exact: true }).tap();
    await page.locator("[data-ayah]").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const m = await page.evaluate(() => {
      const list = document.querySelector("[data-ayah]")!.closest<HTMLElement>(".overflow-y-auto")!;
      const sheet = list.closest<HTMLElement>("[style*='--ar']")!;
      const px = parseFloat(sheet.style.getPropertyValue("--ar"));
      const room = list.clientHeight * 0.6;
      const tallestAt = (size: number) => {
        sheet.style.setProperty("--ar", `${size}px`);
        const h = Math.max(...[...list.querySelectorAll<HTMLElement>('[data-ayah] [lang="ar"]')].map((e) => e.offsetHeight));
        return h;
      };
      const ups: Record<number, number> = { 22: 24, 24: 28, 28: 32, 32: 36 };
      const at = tallestAt(px);
      const up = ups[px] ? tallestAt(ups[px]) : null;
      const at22 = tallestAt(22);
      sheet.style.setProperty("--ar", `${px}px`);
      return { px, room: Math.round(room), at, up, at22 };
    });
    const fits = m.at <= m.room;
    const ok =
      (fits && (m.px === 36 || (m.up !== null && m.up > m.room))) ||
      (m.px === 24 && m.at22 > m.room);
    check(
      `fit: surah ${surah} opens at the largest size that fits`,
      ok,
      `${m.px}px: tallest ${m.at}px of ${m.room}px room${m.up !== null ? `; one up ${m.up}px` : ""}${m.px === 24 ? `; at 22 ${m.at22}px` : ""}`,
    );
    await page.context().close();
  }
}

/**
 * A reciter page's Popular shows each surah's number, as All recitations under
 * it does, in the same column. It showed its place, 1 to 5, until Dec 1 2026,
 * and "1 · Ash-Shu'ara" over "1 · Al-Fatihah" read as surah 1 (the owner).
 * Each Popular row must carry the number its recitation has in the full list.
 */
async function checkPopularNumbers(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/reciters`);
  const ids = await page.locator('a[href^="/reciter/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  let checked = 0;
  for (const href of ids) {
    await page.goto(`${BASE}${href}`);
    const rows = await page.evaluate(() => {
      const heads = [...document.querySelectorAll("h2")];
      const pop = heads.find((h) => h.textContent?.trim() === "Popular");
      if (!pop) return null;
      const read = (from: Element) => {
        const out: { n: string; title: string }[] = [];
        for (let el = from.nextElementSibling; el && el.tagName !== "H2"; el = el.nextElementSibling) {
          for (const b of el.querySelectorAll<HTMLButtonElement>('button[aria-label^="Play "]')) {
            const n = b.previousElementSibling?.getAttribute("aria-hidden") ? b.previousElementSibling.textContent!.trim() : "";
            out.push({ n, title: b.getAttribute("aria-label")! });
          }
        }
        return out;
      };
      const allHead = heads.find((h) => h.textContent?.trim() === "All recitations");
      return { popular: read(pop), all: allHead ? read(allHead) : [] };
    });
    if (!rows || rows.popular.length === 0) continue;
    const inAll = new Map(rows.all.map((r) => [r.title, r.n]));
    const wrong = rows.popular.filter((r) => inAll.has(r.title) && inAll.get(r.title) !== r.n);
    const asPlaces = rows.popular.every((r, i) => r.n === String(i + 1));
    check(`Popular shows surah numbers on ${href}`, wrong.length === 0 && !asPlaces,
      `${rows.popular.map((r) => r.n || "–").join(", ")}${wrong.length ? `; differs from the full list: ${wrong.map((r) => r.title).join(", ")}` : ""}`);
    if (++checked === 3) break;
  }
  if (checked === 0) check("a reciter with a Popular list to check", false, "none found");
  await page.context().close();
}

/**
 * A screen opened from another starts at its top. Next.js scrolls only when
 * the new page's top edge is off screen, and in the Home Screen app every
 * page starts ~62pt down, under the clock: a list scrolled less than that
 * opened the next page by the same offset (the owner's phone, Nov 30 2026,
 * Reciters to a reciter; the Simulator's Home Screen app, 25pt in, 25pt
 * down). This WebKit has no top inset, so the page is given one the size of
 * the phone's. components/scroll-top-on-push.tsx. Back keeps the list's place.
 */
async function checkPushStartsAtTop(browser: Browser) {
  const page = await signedInPage(browser);
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style");
      s.textContent = "main { padding-top: 62px !important; }";
      document.head.append(s);
    });
  });
  await page.goto(`${BASE}/reciters`);
  const row = page.locator('a[href^="/reciter/"]').first();
  await row.waitFor();
  await page.evaluate(() => window.scrollTo({ top: 25, behavior: "instant" }));
  await page.waitForTimeout(200);
  const listY = await page.evaluate(() => window.scrollY);
  await row.tap();
  await page.waitForURL(/\/reciter\//);
  await page.locator("h1").first().waitFor();
  await page.waitForTimeout(400);
  const y = await page.evaluate(() => window.scrollY);
  check("a reciter opened from a scrolled list starts at its top", y === 0, `list at ${listY}px, reciter page at ${y}px`);
  // Back is the browser's own restore, which this WebKit does unreliably
  // (0-5px of 25 in half the runs with or without the fix; the Simulator's
  // Home Screen app came back at 25pt). What is held here is that nothing of
  // ours moves the page on the way back. It can't show the popstate guard in
  // scroll-top-on-push.tsx failing: this WebKit restores after the guard's
  // moment, at 0 either way, so removing the guard still passes.
  await page.evaluate(() => {
    const w = window as unknown as { __pushTops: number };
    w.__pushTops = 0;
    const scrollTo = window.scrollTo.bind(window);
    window.scrollTo = ((...a: unknown[]) => {
      w.__pushTops++;
      return (scrollTo as (...x: unknown[]) => void)(...a);
    }) as typeof window.scrollTo;
  });
  await page.goBack();
  await page.waitForURL(/\/reciters$/);
  await page.waitForTimeout(400);
  const moved = await page.evaluate(() => (window as unknown as { __pushTops: number }).__pushTops);
  check("back to the list is left to the browser's restore", moved === 0, `${moved} scroll${moved === 1 ? "" : "s"} of ours on the way back`);
  await page.context().close();
}

/**
 * The screen stays on while the full player is open and playing, and only
 * then. A tester wrote "my phone keeps going to sleep on it" (Dec 1 2026):
 * the lock was held only inside follow-along, but the player's card shows the
 * ayah and its meaning and is read too. WebKit here can't lock a screen, so a
 * stand-in `navigator.wakeLock` counts what is held. Fails with the lock back
 * in follow-along only (lib/screen-awake.ts).
 */
async function checkScreenAwake(browser: Browser) {
  const page = await signedInPage(browser);
  await page.addInitScript({
    content: `(() => {
      const w = { held: 0, asked: 0 };
      window.__wake = w;
      Object.defineProperty(navigator, "wakeLock", { configurable: true, value: {
        request() {
          w.asked++; w.held++;
          let done = false;
          return Promise.resolve({ release() { if (!done) { done = true; w.held--; } return Promise.resolve(); } });
        },
      } });
    })();`,
  });
  const held = () => page.evaluate(() => (window as unknown as { __wake: { held: number } }).__wake.held);
  const audio = "audio:not([data-clip-audio])";
  await page.goto(`${BASE}/surah/${SURAH}`);
  await page.locator("button", { hasText: /^Play$/ }).first().tap();
  await page.waitForFunction((sel) => {
    const a = document.querySelector<HTMLAudioElement>(sel);
    return a && !a.paused;
  }, audio, { timeout: 30_000 });
  await page.evaluate((sel) => { document.querySelector<HTMLAudioElement>(sel)!.muted = true; }, audio);
  await page.waitForTimeout(400);
  check("mini player playing: the phone may sleep", (await held()) === 0, `held ${await held()}`);
  await page.locator('button[aria-label="Open now playing"]').tap();
  await page.waitForTimeout(600);
  check("full player playing: the screen is kept on", (await held()) === 1, `held ${await held()}`);
  await page.locator('button[aria-label="Pause"]').last().tap();
  await page.waitForTimeout(600);
  check("paused: let go", (await held()) === 0, `held ${await held()}`);
  await page.locator('button[aria-label="Play"]').last().tap();
  await page.waitForTimeout(600);
  check("playing again: kept on again", (await held()) === 1, `held ${await held()}`);
  await page.locator('button[aria-label="Close now playing"]').tap();
  await page.waitForTimeout(800);
  check("player closed: let go", (await held()) === 0, `held ${await held()}`);
  await page.context().close();
}

/**
 * An open invite tapped inside Instagram (Dec 9 2026): walled off with the
 * arrow to ••• (`InAppGate`) and nothing under it takes a tap; the same link
 * in Safari has no wall. A throwaway group, deleted after.
 */
async function checkInAppGate(browser: Browser) {
  await import("dotenv/config");
  const { formatInviteCode, newInviteCode } = await import("../lib/invite-code");
  const { prisma } = await import("../lib/prisma");
  const group = await prisma.inviteGroup.create({ data: { name: "test-phone ingate", code: newInviteCode(), spots: 100000 } });
  const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0.0 (iPhone17,1; iOS 26_1; en_US; en; scale=3.00; 1206x2622; 0)";
  try {
    for (const inApp of [true, false]) {
      // Its own address each run: the join page allows ten opens per address
      // in ten minutes, and a rerun would land on sign-in instead.
      const from = `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
      const context = await browser.newContext({ ...DEVICE, ...(inApp ? { userAgent: IG } : {}), extraHTTPHeaders: { "x-forwarded-for": from } });
      const page = await context.newPage();
      await page.goto(`${BASE}/g/${formatInviteCode(group.code)}`, { waitUntil: "networkidle" });
      const walled = await page.locator('[role="dialog"][aria-label="Open in your browser"]').count();
      const underFinger = await page.evaluate(() => {
        const box = document.querySelector('input[name="f"]')!.getBoundingClientRect();
        return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('[role="dialog"]') ? "gate" : "page";
      });
      if (inApp) check("ingate: Instagram is walled off, form untouchable", walled === 1 && underFinger === "gate", `${walled} gate, finger on ${underFinger}`);
      else check("ingate: Safari sees no wall", walled === 0 && underFinger === "page", `${walled} gate, finger on ${underFinger}`);
      await context.close();
    }
  } finally {
    await prisma.inviteGroup.delete({ where: { id: group.id } });
  }
}

/**
 * A friend's circle link on a phone that has never signed in (the owner, Dec
 * 14 2026: anyone a friend sends it to can join). Opening it changes nothing;
 * two boxes and Join make the account, put it in the circle and go on to
 * first-open's welcome. The button has to be reachable on the smallest
 * iPhone, someone already on Layl needs a way that makes no second account,
 * and Instagram's browser is walled off as other invites are.
 */
async function checkCircleJoin(browser: Browser) {
  await import("dotenv/config");
  const { formatInviteCode, newInviteCode } = await import("../lib/invite-code");
  const { prisma } = await import("../lib/prisma");
  const createTester = (name: string) => prisma.account.create({ data: { name, role: "listener", inviteCode: newInviteCode() } });
  const host = await createTester("Phonecircle Host");
  const circle = await prisma.circle.create({ data: { name: "test-phone circle", code: newInviteCode(), createdById: host.id, members: { create: { accountId: host.id } } } });
  const url = `${BASE}/c/${formatInviteCode(circle.code)}`;
  const members = () => prisma.circleMember.count({ where: { circleId: circle.id } });
  const fresh = async (opts: Parameters<Browser["newContext"]>[0] = {}) => {
    const from = `10.78.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    const context = await browser.newContext({ ...DEVICE, ...opts, extraHTTPHeaders: { "x-forwarded-for": from } });
    return { context, page: await context.newPage() };
  };
  try {
    {
      const { context, page } = await fresh({ viewport: { width: 375, height: 667 } });
      await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
      await page.goto(url, { waitUntil: "networkidle" });
      check("circlejoin: opening the link joins no one", (await members()) === 1, "");
      const join = await page.getByRole("button", { name: "Join circle" }).boundingBox();
      check("circlejoin: Join is on the first screen of a small iPhone", !!join && join.y + join.height <= 667 && join.height >= 48, JSON.stringify(join));
      const copy = page.getByRole("button", { name: "Copy for the app" });
      const signIn = page.getByRole("link", { name: "Sign in" });
      check("circlejoin: someone already on Layl is offered Sign in and Copy", (await copy.count()) === 1 && (await signIn.getAttribute("href")) === `/login?next=${encodeURIComponent(`/c/${formatInviteCode(circle.code)}`)}`, "");
      await page.fill('input[name="f"]', "phonecircle");
      await page.fill('input[name="l"]', "n");
      await page.getByRole("button", { name: "Join circle" }).click();
      await page.getByText("Welcome", { exact: false }).first().waitFor({ timeout: 30_000 });
      check("circlejoin: a newcomer is in the circle and welcomed", (await members()) === 2, "");
      await page.goto(url, { waitUntil: "networkidle" });
      check("circlejoin: the same link again opens the board", new URL(page.url()).pathname === `/circles/${circle.id}`, page.url());
      await context.close();
    }
    {
      // Someone signed out who is on Layl already: sign in, one tap, no second account.
      const friend = await createTester("Phonecircle Friend");
      const { context, page } = await fresh();
      await page.goto(url, { waitUntil: "networkidle" });
      await page.getByRole("link", { name: "Sign in" }).click();
      await page.locator("input:not([type=hidden])").first().pressSequentially(friend.inviteCode!);
      await page.getByRole("button", { name: "Join circle" }).waitFor({ timeout: 30_000 });
      await page.getByRole("button", { name: "Join circle" }).click();
      await page.waitForURL(`**/circles/${circle.id}`, { timeout: 30_000 });
      check("circlejoin: signing in comes back to the circle and joins as them", (await members()) === 3 && (await page.locator('input[name="f"]').count()) === 0, "");
      await context.close();
    }
    {
      // The whole message pasted into the sign-in boxes.
      const { context, page } = await fresh();
      await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
      await page.locator("input:not([type=hidden])").first().pressSequentially(circle.code);
      await page.waitForURL("**/c/**", { timeout: 30_000 });
      check("circlejoin: a circle code at sign-in leads to the circle", (await page.getByRole("button", { name: "Join circle" }).count()) === 1, "");
      await context.close();
    }
    {
      const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0.0 (iPhone17,1; iOS 26_1; en_US; en; scale=3.00; 1206x2622; 0)";
      const { context, page } = await fresh({ userAgent: IG });
      await page.goto(url, { waitUntil: "networkidle" });
      check("circlejoin: Instagram is walled off", (await page.locator('[role="dialog"][aria-label="Open in your browser"]').count()) === 1, "");
      await context.close();
    }
  } finally {
    await prisma.circle.deleteMany({ where: { name: "test-phone circle" } });
    await prisma.account.deleteMany({ where: { name: { startsWith: "Phonecircle" } } });
  }
}

/**
 * Sideways by finger: synthetic touches on `selector`, from x0 to x1 at y,
 * through the pointer events use-sideways-pager.ts listens to.
 */
async function sideSwipe(page: Page, selector: string, x0: number, x1: number, dy = 0) {
  await page.evaluate(
    ([sel, a, b, dy]) => {
      const el = document.querySelector(sel as string) as HTMLElement;
      const r = el.getBoundingClientRect();
      const y = r.top + Math.min(r.height / 2, 120);
      const at = (type: string, x: number, yy: number) =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: yy, bubbles: true }));
      at("pointerdown", a as number, y);
      for (let i = 1; i <= 8; i++) at("pointermove", (a as number) + (((b as number) - (a as number)) * i) / 8, y + ((dy as number) * i) / 8);
      at("pointerup", b as number, y + (dy as number));
    },
    [selector, x0, x1, dy] as const,
  );
  await page.waitForTimeout(700);
}

/**
 * The account calendar turns back a month at a time to the month joined,
 * and no further (the owner's pick 2, Dec 11 2026): swiped right it shows the
 * month before, the left arrow greys out on the first month, which says
 * "Joined" and rings that day gold; a vertical drag turns nothing.
 */
async function checkMonthSwipe(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/account`);
  const title = page.locator('section[aria-label*="day"] h2');
  await title.waitFor({ timeout: 15_000 });
  const now = await title.textContent();
  const grid = 'section[aria-label*="day"] div.grid';
  await sideSwipe(page, grid, 120, 130, 160);
  check("a vertical drag doesn't turn the month", (await title.textContent()) === now, `${now} → ${await title.textContent()}`);
  const earlier = page.getByRole("button", { name: "Month before" });
  if (await earlier.isDisabled()) {
    check("the calendar swipes back a month", false, "only one month on record for the owner");
    await page.context().close();
    return;
  }
  const height = async () => page.evaluate((g) => Math.round(document.querySelector(g)!.getBoundingClientRect().height), grid);
  const h0 = await height();
  await sideSwipe(page, grid, 60, 330);
  const before = await title.textContent();
  check("swiped right, the month before", before !== now, `${now} → ${before}`);
  check("…at the same height", (await height()) === h0, `${h0} → ${await height()}px`);
  let turns = 0;
  while (!(await earlier.isDisabled()) && turns++ < 36) {
    await earlier.tap();
    await page.waitForTimeout(600);
  }
  const sub = await page.locator('section[aria-label*="day"] h2 + p').textContent();
  const ring = await page.locator('section[aria-label*="day"] span[class*="e8c26a"]').count();
  check("the first month says Joined and rings the day", /Joined \d+/.test(sub ?? "") && ring === 1, `${await title.textContent()}: "${sub}", ${ring} ringed`);
  const first = await title.textContent();
  await sideSwipe(page, grid, 60, 330);
  check("…and goes no further back", (await title.textContent()) === first, `${await title.textContent()}`);
  await sideSwipe(page, grid, 330, 40);
  check("swiped left, forward again", (await title.textContent()) !== first, `${first} → ${await title.textContent()}`);
  await page.context().close();
}

/**
 * A circle's day is Central's on any phone (the owner, Dec 13 2026): a phone
 * set far ahead (Kiritimati, a day on from Central for most of the day) is
 * given Central's today by the board, and Past days opens on that date.
 */
async function checkCircleZone(browser: Browser) {
  const zone = "Pacific/Kiritimati";
  const context = await browser.newContext({ ...DEVICE, timezoneId: zone });
  await context.addCookies([{ name: "tz", value: encodeURIComponent(zone), url: BASE }]);
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  await page.goto(`${BASE}/`);
  const row = page.locator('a[href^="/circles/"]').first();
  if (!(await row.waitFor({ timeout: 15_000 }).then(() => true, () => false))) {
    check("a circle's day is Central's on a phone abroad", false, "no circle row: the owner needs a circle locally");
    await context.close();
    return;
  }
  const href = (await row.getAttribute("href"))!;
  const central = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const phone = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const board = (await (await page.request.get(`${BASE}/api${href}/board?date=${phone}`)).json()) as { today?: string };
  check("a circle's day is Central's on a phone abroad", board.today === central, `board ${board.today}, Central ${central}, phone ${phone}`);
  await page.goto(`${BASE}${href}`, { waitUntil: "networkidle" });
  await page.getByText("This week", { exact: true }).first().tap();
  const past = page.getByRole("button", { name: "Past days", exact: true });
  if (await past.waitFor({ timeout: 6000 }).then(() => true, () => false)) {
    await past.tap();
    const sheet = page.locator('[role="dialog"]').last();
    await sheet.getByText("This week").waitFor();
    const label = (await sheet.locator('button[aria-pressed="true"]').getAttribute("aria-label")) ?? "";
    const want = new Date(`${central}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    check("…and Past days opens on Central's today", label.startsWith(want), `${label} / ${want}`);
  }
  await context.close();
}

/**
 * A circle's Day by day (the owner's pick 3 with a crown, Dec 11 2026): day
 * chips, a picked day's list most first, the day's most crowned; the list
 * swiped right is the day before (across Sunday into last week), the
 * arrows a week, landing on that week's Saturday, back to the circle's first day and no further.
 */
async function checkWeekSwipe(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/`);
  const row = page.locator('a[href^="/circles/"]').first();
  if (!(await row.waitFor({ timeout: 15_000 }).then(() => true, () => false))) {
    check("Day by day swipes back a week", false, "no circle row: the owner needs a circle locally");
    await page.context().close();
    return;
  }
  // The first circle with someone else in it: Day by day shows only then.
  // Home folds all but one circle behind See all, so read their links there.
  const seeAll = page.getByText(/more circles?/).first();
  if (await seeAll.isVisible().catch(() => false)) await seeAll.tap();
  await page.waitForTimeout(600);
  const hrefs = await page.locator('a[href^="/circles/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")!))]);
  let found = false;
  for (const href of hrefs) {
    await page.goto(`${BASE}${href}`, { waitUntil: "networkidle" });
    await page.getByText("This week", { exact: true }).first().tap();
    if (await page.getByRole("button", { name: "Past days", exact: true }).waitFor({ timeout: 6000 }).then(() => true, () => false)) {
      found = true;
      break;
    }
  }
  if (!found) {
    check("Day by day swipes back a week", false, `no circle with anyone else in it locally (${hrefs.join(" ")})`);
    await page.context().close();
    return;
  }
  await page.getByRole("button", { name: "Past days", exact: true }).tap();
  const sheet = page.locator('[role="dialog"]').last();
  const titleOf = () => sheet.locator("p.text-\\[15px\\]").first().textContent();
  await sheet.getByText("This week").waitFor();
  await page.waitForTimeout(800);
  const chips = await sheet.locator("button[aria-pressed]").count();
  check("seven day chips, today picked", chips === 7 && (await sheet.locator('button[aria-pressed="true"]').count()) === 1, `${chips} chips`);
  // Sunday, the week's first day: today may have no listening yet.
  await sheet.locator("button[aria-pressed]").first().tap();
  await page.waitForTimeout(300);
  const crowns = await sheet.locator('[aria-label="Most this day"]').count();
  const times = await sheet.locator("li span.w-\\[74px\\]").allTextContents();
  const lit = times.filter((t) => t !== "–").length;
  check("the day's most wears the crown, no one at nothing", lit ? crowns >= 1 : crowns === 0, `${crowns} crowned, ${lit} listened: ${times.join(" | ")}`);
  check("times read as hours past an hour", times.every((t) => t === "–" || /^\d+m$|^\d+h( \d+m)?$/.test(t)), times.join(" | "));
  // Your #1 days (the owner's pick 2, Dec 11 2026): a crown over the date
  // exactly where, picked, the day's crown is on "You".
  const chipsAll = sheet.locator("button[aria-pressed]");
  const marks: string[] = [];
  for (let i = 0; i < 7; i++) {
    const chip = chipsAll.nth(i);
    if (await chip.isDisabled()) continue;
    await chip.tap();
    await page.waitForTimeout(250);
    const youTop = (await sheet.locator("li").filter({ has: page.getByText("You", { exact: true }) }).locator('[aria-label="Most this day"]').count()) > 0;
    const marked = (await chip.locator("[data-my-day]").count()) > 0;
    if (youTop !== marked) marks.push(`day ${i}: you top ${youTop}, marked ${marked}`);
  }
  check("a crown over the date on your #1 days, nowhere else", marks.length === 0, marks.join("; ") || "all agree");
  await chipsAll.first().tap();
  await page.waitForTimeout(250);
  const list = '[role="dialog"] [data-day-list]';
  const pressed = () => sheet.locator("button[aria-pressed]").evaluateAll((bs) => bs.findIndex((b) => b.getAttribute("aria-pressed") === "true"));
  const earlier = sheet.getByRole("button", { name: "Week before" });
  if (await earlier.isDisabled()) {
    check("Day by day swipes back a day", true, "circle made this week: left arrow off, as it should be");
    await page.context().close();
    return;
  }
  // The owner, Dec 11 2026: a swipe "goes to the previous day, not week".
  // From Sunday, a swipe on the list is last week's Saturday, not last Sunday.
  await sideSwipe(page, list, 60, 330);
  check("swiped right from Sunday, last week's Saturday", (await titleOf()) === "Last week" && (await pressed()) === 6, `${await titleOf()}, chip ${await pressed()}`);
  await sideSwipe(page, list, 330, 60);
  check("swiped left, Sunday again", (await titleOf()) === "This week" && (await pressed()) === 0, `${await titleOf()}, chip ${await pressed()}`);
  check("the first chip is a Sunday", /^Sunday/.test((await chipsAll.first().getAttribute("aria-label")) ?? ""), (await chipsAll.first().getAttribute("aria-label")) ?? "");
  // The owner, Dec 13 2026: a week back from Sunday "shouldn't go to the
  // other Sunday", it lands on that week's Saturday; forward, on Sunday.
  const strip = '[role="dialog"] [data-day-strip]';
  await sideSwipe(page, strip, 60, 330);
  check("the chips swiped back: last week's Saturday", (await titleOf()) === "Last week" && (await pressed()) === 6, `${await titleOf()}, chip ${await pressed()}`);
  await chipsAll.nth(3).tap();
  await page.waitForTimeout(250);
  await sideSwipe(page, strip, 330, 60);
  check("the chips swiped forward from midweek: this week's Sunday", (await titleOf()) === "This week" && (await pressed()) === 0, `${await titleOf()}, chip ${await pressed()}`);
  await earlier.tap();
  await page.waitForTimeout(500);
  check("the arrow goes a week, onto its Saturday", (await titleOf()) === "Last week" && (await pressed()) === 6, `${await titleOf()}, chip ${await pressed()}`);
  let turns = 0;
  while (!(await earlier.isDisabled()) && turns++ < 60) {
    await earlier.tap();
    await page.waitForTimeout(500);
  }
  // The first week: step back by days to the circle's first day, then once more.
  for (let i = 0; i < 7; i++) await sideSwipe(page, list, 60, 330);
  const first = `${await titleOf()} ${await pressed()}`;
  await sideSwipe(page, list, 60, 330);
  check("…back to the circle's first day and no further", `${await titleOf()} ${await pressed()}` === first, first);
  await page.context().close();
}

/**
 * Follow, on a reciter's page and on a Discover slide: nothing beside it
 * moves when it is tapped, and two quick taps are one follow. Until Dec 14
 * 2026 the pill was as wide as its word, so Shuffle slid right as "Follow"
 * became "Following" and a slide's reciter was cut shorter; Discover's own
 * copy of the button sent a second write on a fast second tap
 * (components/follow-button.tsx is now the one button). The answer is held
 * back here so the second tap lands while the first is still on its way.
 * Leaves each reciter as it found them.
 */
async function checkFollow(browser: Browser) {
  const page = await signedInPage(browser);
  let posts = 0;
  await page.route("**/api/follows", async (route) => {
    posts++;
    await new Promise((r) => setTimeout(r, 700));
    await route.continue();
  });
  const box = async (sel: string) => {
    const b = await page.locator(sel).first().boundingBox();
    return b ? `${b.x.toFixed(1)} ${b.width.toFixed(1)}` : "none";
  };
  const run = async (where: string, scope: string, beside: string, besideName: string) => {
    const pill = `${scope} button[aria-pressed]:has-text("Follow")`;
    const follow = page.locator(pill).first();
    await follow.waitFor({ timeout: 15000 });
    const word = async () => (await follow.textContent())?.trim();
    const was = await word();
    const before = { pill: await box(pill), beside: await box(beside) };
    await follow.tap();
    await page.waitForTimeout(1200);
    const flipped = (await word()) !== was;
    const after = { pill: await box(pill), beside: await box(beside) };
    check(`${where}: Follow answers the tap`, flipped, `${was} → ${await word()}`);
    check(`${where}: the pill keeps its place and width`, before.pill === after.pill, `${before.pill} → ${after.pill}`);
    check(`${where}: ${besideName} doesn't move`, before.beside === after.beside && before.beside !== "none", `${before.beside} → ${after.beside}`);
    const name = await follow.getAttribute("aria-label");
    check(`${where}: it says whom`, /^Follow \S/.test(name ?? ""), name ?? "no label");
    // Two taps inside the 700ms the answer is held for.
    posts = 0;
    await follow.tap();
    await page.waitForTimeout(120);
    await follow.tap();
    await page.waitForTimeout(1800);
    check(`${where}: two quick taps are one write`, posts === 1 && (await word()) === was, `${posts} sent, reads ${await word()}, was ${was}`);
  };
  await page.goto(`${BASE}/reciters`);
  const href = await page.locator('a[href^="/reciter/"]').first().getAttribute("href");
  await page.goto(`${BASE}${href}`);
  await run("reciter page", "main", 'main button:has-text("Shuffle")', "Shuffle");
  await page.goto(`${BASE}/discover`);
  await page.waitForSelector("section[data-index='0'] a[href^='/reciter/']", { timeout: 15000 });
  await run("Discover", "section[data-index='0']", "section[data-index='0'] a[href^='/reciter/'] span.truncate", "the reciter's name");
  await page.context().close();
}

/**
 * A reciter's picture that can't be fetched is drawn as their initials, not
 * left as a hole (lib/picture-fallback.ts, Dec 14 2026). Every reciter
 * picture is refused here, as a phone that can't reach them would have it.
 */
async function checkBrokenPictures(browser: Browser) {
  const page = await signedInPage(browser);
  await page.route("**/api/files/reciters/**", (route) => route.abort());
  await page.goto(`${BASE}/reciters`);
  await page.waitForTimeout(2500);
  // The <img> is left as the server drew it (a changed src is a hydration
  // mismatch); the initials are its CSS `content`.
  const seen = await page.evaluate(() => {
    const failed = [...document.querySelectorAll<HTMLImageElement>("main img")].filter((i) => i.complete && i.naturalWidth === 0);
    const drawn = failed.filter((i) => getComputedStyle(i).content.startsWith("url(\"data:image/svg"));
    return { holes: failed.length - drawn.length, initials: drawn.length, dialogs: document.querySelectorAll('[role="dialog"]').length };
  });
  check("a picture that fails is drawn as initials", seen.holes === 0 && seen.initials > 0, `${seen.holes} holes, ${seen.initials} drawn as initials`);
  check("…with no complaint that the page changed under React", seen.dialogs === 0, `${seen.dialogs} dialog`);
  // A reciter's own page: the cover and the blur behind it (an empty square until Dec 21 2026).
  await import("dotenv/config");
  const { prisma } = await import("../lib/prisma");
  const withPhoto = await prisma.reciter.findFirst({ where: { photoUrl: { startsWith: "/api/files/reciters/" }, tracks: { some: {} } }, select: { id: true } });
  if (withPhoto) {
    await page.goto(`${BASE}/reciter/${withPhoto.id}`);
    await page.waitForTimeout(2500);
    const band = await page.evaluate(() => {
      const cover = document.querySelector<HTMLImageElement>("img[data-band-photo]");
      return cover ? { failed: cover.naturalWidth === 0, drawn: getComputedStyle(cover).content.startsWith("url(\"data:image/svg") } : null;
    });
    check("a reciter's page draws the cover as initials too", Boolean(band?.failed && band.drawn), JSON.stringify(band));
  }
  await page.screenshot({ path: process.env.PHONE_SHOT ?? "/dev/null" }).catch(() => {});
  await page.context().close();
}

/**
 * "Keep listening" on the streak's moment: the moon goes into the streak
 * card's own moon on Home, and goes down with the water where that can't be
 * seen; nothing is opened (the owner, Dec 29 2026). Followed frame by frame.
 */
async function checkStreakEnding(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(2000);
  await page.locator('section button[aria-label^="Play "]').first().click();
  await page.waitForSelector("[data-player-bar]");
  await page.waitForTimeout(1200);
  // Playing one lower down scrolled Home, and the card has to be on screen.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);

  const ending = async (where: string, lands: string | null, pauseFirst = false) => {
    if (pauseFirst) await page.evaluate(() => document.querySelectorAll("audio").forEach((a) => a.pause()));
    const path = new URL(page.url()).pathname;
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith("layl:streak-shown")) localStorage.removeItem(k);
      window.dispatchEvent(new CustomEvent("recitations:streak-earned", { detail: { streakDays: 5 } }));
    });
    const scene = page.locator(".streak-moment");
    await scene.waitFor({ timeout: 4000 });
    await page.waitForTimeout(5800);
    const seen = await page.evaluate(async (sel) => {
      const root = document.querySelector<HTMLElement>(".streak-moment")!;
      const button = [...root.querySelectorAll("button")].find((b) => b.textContent === "Keep listening")!;
      const target = sel ? document.querySelector<HTMLElement>(sel) : null;
      const moon = [...root.children].find((c) => (c as HTMLElement).style.width === "0px")!.querySelector("svg")!;
      const at = () => {
        const m = moon.getBoundingClientRect();
        return { x: m.left + m.width / 2, y: m.top + m.height / 2, d: m.width };
      };
      button.click();
      const t0 = performance.now();
      let biggest = 0, both = 0, frames = 0, last = at(), gone = 0;
      while (performance.now() - t0 < 2500) {
        await new Promise((r) => requestAnimationFrame(r));
        if (!root.isConnected) { gone = performance.now() - t0; break; }
        const n = at();
        frames++;
        biggest = Math.max(biggest, Math.hypot(n.x - last.x, n.y - last.y));
        const t = target?.getBoundingClientRect();
        const off = t ? Math.hypot(n.x - t.left - t.width / 2, n.y - t.top - t.height / 2) : 0;
        if (target && off > 6 && getComputedStyle(target).opacity !== "0" && frames > 2) both++;
        last = n;
      }
      const t = target?.getBoundingClientRect();
      return {
        gone: Math.round(gone), frames, biggest: Math.round(biggest), both,
        off: t ? Math.round(Math.hypot(last.x - t.left - t.width / 2, last.y - t.top - t.height / 2)) : null,
        size: t ? Math.round(Math.abs(last.d - t.width)) : null,
        below: last.y > innerHeight,
        shown: target ? getComputedStyle(target).opacity : null,
        left: document.querySelectorAll("[data-moon-coming]").length,
      };
    }, lands);
    const said = JSON.stringify(seen);
    check(`streakending: ${where}, the moment leaves`, seen.gone > 0 && seen.left === 0, said);
    if (lands) {
      check(`streakending: ${where}, the moon lands on the streak's own`, seen.off! <= 1 && seen.size! <= 1, said);
      check(`streakending: ${where}, never two moons, and it is there after`, seen.both === 0 && seen.shown === "1", said);
    } else check(`streakending: ${where}, the moon goes down with the water`, seen.below, said);
    check(`streakending: ${where}, nothing is opened`, new URL(page.url()).pathname === path, page.url());
    if (pauseFirst) {
      await page.waitForTimeout(600);
      const on = await page.evaluate(() => [...document.querySelectorAll("audio")].some((a) => !a.paused));
      check(`streakending: ${where}, a paused recitation goes on`, on, String(on));
    }
  };

  const card = "[data-moon-lands]";
  await ending("Home", card);
  check("streakending: Home, the full player stays shut", (await page.locator('[aria-label="Close now playing"]').count()) === 0, "");
  await ending("Home paused", card, true);
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(400);
  await ending("Home scrolled down", null);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('[aria-label="Open now playing"]').click();
  await page.waitForTimeout(1500);
  await ending("full player", null);
  await page.locator('[aria-label="Close now playing"]').click();
  await page.waitForTimeout(800);
  await page.locator('nav a[href="/discover"]').first().click();
  await page.waitForTimeout(3500);
  await ending("Discover", null);
  await page.context().close();
}

/**
 * The streak reminder opens Home at /#streak (lib/push.ts), and the
 * streak's own night stands over it until Play (components/streak-waiting.tsx,
 * the owner's pick 3, Dec 14 2026).
 *
 * Writes nothing, so what it can prove turns on the account's day: with
 * today's goal unmet the scene opens, on load and as a jump within an open
 * Home, and Play sounds and closes it; with it met, it never opens. The
 * address is clean afterwards either way.
 */
async function checkStreakReminder(browser: Browser) {
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/#streak`);
  await page.waitForTimeout(2500);
  const card = (await page.locator('button[aria-label$="Open streak."]').first().getAttribute("aria-label")) ?? "";
  const met = card.includes("goal met");
  const scene = page.locator('[role="dialog"][aria-label*="min to go today"]');
  const opened = (await scene.count()) > 0;
  check("streakreminder: #streak is off the address", !page.url().includes("#"), page.url());
  if (met) {
    check("streakreminder: goal met, the scene stays shut", !opened, card);
  } else {
    check("streakreminder: goal unmet, the scene opens on load", opened, card);
    if (opened) {
      await scene.locator('button[aria-label^="Resume"], button[aria-label^="Play"]').first().click();
      await page.waitForTimeout(1500);
      const sounding = await page.evaluate(() => [...document.querySelectorAll("audio")].some((a) => !a.paused));
      check("streakreminder: Play sounds", sounding, sounding ? "playing" : "silent");
      check("streakreminder: …and the scene steps aside", (await scene.count()) === 0, "");
      await page.evaluate(() => document.querySelectorAll("audio").forEach((a) => a.pause()));
      await page.waitForTimeout(800);
    }
    // Layl already open on Home: the worker's navigate is a jump in the page.
    await page.evaluate(() => (window.location.hash = "streak"));
    await page.waitForTimeout(1200);
    check("streakreminder: a tap with Home open opens it too", (await scene.count()) > 0, "");
    await page.locator('[role="dialog"] button[aria-label="Close"]').click();
    await page.waitForTimeout(600);
    check("streakreminder: Close goes back to Home", (await scene.count()) === 0, "");
  }
  await page.context().close();
}

/**
 * The time zone a streak's day goes by (lib/day-zone.ts; the owner's picks,
 * Dec 29 2026): a phone on another zone asks once, waits for an answer and
 * moves nothing before it; Settings holds the choice, any city, from tomorrow.
 */
async function checkTravel(browser: Browser) {
  await import("dotenv/config");
  const { prisma } = await import("../lib/prisma");
  const { SESSION_COOKIE, createSessionToken } = await import("../lib/auth");
  const { newInviteCode } = await import("../lib/invite-code");
  const NAME = "Phonetravel Tester";
  await prisma.account.deleteMany({ where: { name: NAME } });
  const me = await prisma.account.create({ data: { name: NAME, role: "listener", avatar: "emblem:crescent:gold", inviteCode: newInviteCode(), profileNoticeAt: new Date(), dayZone: "America/Chicago" } });
  await prisma.listenDay.create({ data: { accountId: me.id, date: "2026-12-01", secondsListened: 400, goalSeconds: 300 } });
  const row = () => prisma.account.findUniqueOrThrow({ where: { id: me.id }, select: { dayZone: true, dayZoneCity: true, nextDayZone: true } });
  const shot = async (page: Page, name: string) => {
    if (process.env.PHONE_SHOTS) await page.screenshot({ path: `${process.env.PHONE_SHOTS}/${name}.png` });
  };
  try {
    const context = await browser.newContext({ ...DEVICE, timezoneId: "Europe/London" });
    await context.addCookies([
      { name: "tz", value: encodeURIComponent("Europe/London"), url: BASE },
      { name: SESSION_COOKIE, value: await createSessionToken("listener", me.id), url: BASE },
    ]);
    await context.addInitScript({ content: "window.__name = (f) => f;" });
    const page = await context.newPage();
    const alert = page.locator('[role="alertdialog"]');
    await page.goto(`${BASE}/`);
    await alert.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
    const said = (await alert.innerText()).replace(/\s+/g, " ").trim();
    check("travel: landing in another zone asks", said === "Keep Chicago time? Your phone is on London time. Switching starts tomorrow. Use London Keep Chicago", said);
    await shot(page, "travel-alert");
    await page.mouse.click(20, 200);
    await page.waitForTimeout(300);
    check("travel: a tap outside doesn't answer it", (await alert.count()) === 1, "");
    await alert.getByRole("button", { name: "Keep Chicago" }).click();
    await alert.waitFor({ state: "detached", timeout: 15_000 });
    check("travel: Keep holds Chicago", JSON.stringify(await row()) === JSON.stringify({ dayZone: "America/Chicago", dayZoneCity: "Chicago", nextDayZone: null }), JSON.stringify(await row()));
    const answered = page.waitForResponse((r) => r.url().includes("/api/account/time-zone"));
    await page.goto(`${BASE}/account/settings`);
    await answered;
    await page.waitForTimeout(2000);
    check("travel: asked once a trip", (await alert.count()) === 0, "");

    const setting = page.locator("button", { hasText: "Time zone" });
    const box = await setting.boundingBox();
    check("time zone: Settings says the city, a full target", (await setting.innerText()).replace(/\s+/g, " ").trim() === "Time zone Chicago" && !!box && box.height >= 48, `${await setting.innerText()} ${box?.height}`);
    await shot(page, "zone-settings");
    await setting.tap();
    const sheet = page.locator('[role="dialog"]');
    await sheet.waitFor();
    await page.waitForTimeout(700);
    const names = await sheet.locator("li button span.block.text-base").allInnerTexts();
    check("time zone: Automatic first, then the one chosen", names[0] === "Automatic" && names[1] === "Chicago" && names.filter((n) => n === "Chicago").length === 1, names.join(", "));
    await shot(page, "zone-sheet");
    const field = sheet.locator("input");
    const y = async () => Math.round((await field.boundingBox())!.y);
    // From the tap: the sheet rises for the keyboard then, once.
    await field.tap();
    await page.waitForTimeout(900);
    const y0 = await y();
    await field.fill("mecca");
    await page.waitForTimeout(900);
    check("time zone: the field stays put as the list shortens", (await y()) === y0, `${y0} then ${await y()}`);
    await shot(page, "zone-search");
    await sheet.locator("li button", { hasText: "Makkah" }).tap();
    await sheet.waitFor({ state: "detached", timeout: 15_000 });
    check("time zone: a city picked waits for tomorrow", JSON.stringify(await row()) === JSON.stringify({ dayZone: "America/Chicago", dayZoneCity: "Makkah", nextDayZone: "Asia/Riyadh" }), JSON.stringify(await row()));
    check("time zone: …and says so", (await page.getByText("Makkah time starting tomorrow").count()) === 1, "");
    check("time zone: the row has it", (await setting.innerText()).includes("Makkah"), await setting.innerText());
    await setting.tap();
    await sheet.waitFor();
    await page.waitForTimeout(700);
    await shot(page, "zone-pending");
    check("time zone: the sheet marks it as starting tomorrow", (await sheet.innerText()).includes("Starting tomorrow"), "");
    await context.close();
  } finally {
    await prisma.account.deleteMany({ where: { name: NAME } });
  }
}

/**
 * The streak sheet's Daily goal asks before it changes (the owner's pick,
 * Dec 14 2026): moving the moon to another stop brings an iPhone alert, the
 * goal is untouched until Change, Cancel puts the moon back, and the alert
 * says "today" or "tomorrow" by whether today's goal is met. Before it, four
 * pills changed the goal on the tap. Puts the goal back as it found it.
 */
async function checkGoalChange(browser: Browser) {
  const page = await signedInPage(browser);
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/streak/goal")) posts.push(r.postData() ?? "");
  });
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(2500);
  const card = page.locator('button[aria-label$="Open streak."]').first();
  const met = ((await card.getAttribute("aria-label")) ?? "").includes("goal met");
  await card.click();
  await page.waitForTimeout(900);
  const slider = page.locator('[role="dialog"] input[type="range"]');
  check("goal: the sheet has a slider, not pills", (await slider.count()) === 1 && (await page.locator('[role="radiogroup"]').count()) === 0, "");
  if ((await slider.count()) !== 1) return void (await page.context().close());
  const alert = page.locator('[role="alertdialog"]');
  const value = () => slider.evaluate((el) => Number((el as HTMLInputElement).value));
  const moveTo = async (stop: number) => {
    const box = (await slider.boundingBox())!;
    await page.mouse.click(box.x + 24 + ((box.width - 48) * stop) / 3, box.y + box.height / 2);
    await page.waitForTimeout(500);
  };
  const before = await value();
  const other = before === 1 ? 2 : 1;
  const minutes = [5, 10, 15, 30];

  await moveTo(before);
  check("goal: letting go where it was asks nothing", (await alert.count()) === 0, "");

  // The moon is under the finger between stops, not waiting at one (the owner,
  // Dec 31 2026: "not like smooth"), and no frame of it is a hop.
  {
    const b = (await slider.boundingBox())!;
    const xOf = (stop: number) => b.x + 24 + ((b.width - 48) * stop) / 3;
    const moonX = () => page.locator("[data-goal-moon]").evaluate((e) => { const r = e.getBoundingClientRect(); return r.x + r.width / 2; });
    await page.evaluate(() => {
      const w = window as unknown as { goalXs: number[] };
      w.goalXs = [];
      const moon = document.querySelector("[data-goal-moon]")!;
      const read = () => { w.goalXs.push(moon.getBoundingClientRect().x); if (w.goalXs.length < 600) requestAnimationFrame(read); };
      read();
    });
    const y = b.y + b.height / 2;
    const to = before === 0 ? 1 : before - 1;
    await page.mouse.move(xOf(before), y);
    await page.mouse.down();
    const offs: number[] = [];
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(xOf(before + ((to - before) * i) / 24), y);
      await page.waitForTimeout(16);
      if (i % 6 === 0 && i < 24) {
        await page.waitForTimeout(150);
        offs.push(Math.round(Math.abs((await moonX()) - xOf(before + ((to - before) * i) / 24))));
      }
    }
    check("goal: the moon stays under the finger between stops", offs.every((o) => o <= 2), `px off at 1/4, 1/2, 3/4: ${offs.join(", ")}`);
    await page.mouse.move(xOf(before + (to - before) * 0.3), y, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(700);
    const hop = await page.evaluate(() => { const xs = (window as unknown as { goalXs: number[] }).goalXs; return Math.max(...xs.slice(1).map((v, i) => Math.abs(v - xs[i]))); });
    const rest = Math.abs((await moonX()) - xOf(before));
    check("goal: let go between stops, it settles on the nearest", rest <= 1 && (await alert.count()) === 0, `${rest.toFixed(1)}px off`);
    check("goal: …and never hops", hop < (b.width - 48) / 6, `${hop.toFixed(1)}px the most in one frame, stops ${Math.round((b.width - 48) / 3)}px apart`);

    // Every other way a finger goes: each ends with the moon on the stop the
    // finger left it at, asking for exactly that one.
    const ends = async (where: string, stop: number) => {
      await page.waitForTimeout(700);
      const off = Math.abs((await moonX()) - xOf(stop));
      const said = ((await alert.textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
      const right = stop === before ? (await alert.count()) === 0 : said.includes(`${minutes[stop]} min starting`);
      check(`goal: ${where}`, off <= 1 && right && (await value()) === stop, `${off.toFixed(1)}px off, value ${await value()}, "${said}"`);
      if (await alert.count()) await alert.getByRole("button", { name: "Cancel" }).click();
      await page.waitForTimeout(700);
      const back = Math.abs((await moonX()) - xOf(before));
      if (back > 1) check(`goal: ${where}, then Cancel puts the moon back`, false, `${back.toFixed(1)}px off`);
    };
    const drag = async (path: number[], steps: number) => {
      await page.mouse.move(xOf(path[0]), y);
      await page.mouse.down();
      for (const p of path.slice(1)) await page.mouse.move(xOf(p), y, { steps });
      await page.mouse.up();
    };
    const far = before < 2 ? 3 : 0;
    await drag([before, far], 2);
    await ends("a fast flick to the far end", far);
    await drag([before, 3, 0, 3, 0, far], 6);
    await ends("end to end and back, over and over", far);
    await drag([before, far, before], 10);
    await ends("out and back asks nothing", before);
    await drag([before, far === 3 ? 4 : -1], 10);
    await ends("dragged off the end", far);
    for (const stop of [0, 1, 2, 3]) {
      await page.mouse.click(xOf(stop), y);
      await ends(`a tap on ${minutes[stop]}`, stop);
    }
    // Taken 15px off its centre it stays put: it is held, not fetched.
    const inward = before === 0 ? 1 : -1;
    await page.mouse.move(xOf(before) + inward * 15, y);
    await page.mouse.down();
    await page.waitForTimeout(200);
    const fetched = Math.abs((await moonX()) - xOf(before));
    await page.mouse.up();
    check("goal: taken off its centre, the moon doesn't jump", fetched <= 1, `${fetched.toFixed(1)}px`);
    // A tap while the last question is still fading out is not lost.
    await page.mouse.click(xOf(far), y);
    await page.waitForTimeout(500);
    await alert.getByRole("button", { name: "Cancel" }).click();
    await page.mouse.click(xOf(to), y);
    await ends("a tap right after Cancel", to);
    // Caught again while it is still gliding back.
    await drag([before, before + (to - before) * 0.45], 6);
    await page.waitForTimeout(60);
    await drag([before, to], 8);
    await ends("caught mid-glide and dragged on", to);
    await slider.focus();
    await page.keyboard.press(to < before ? "ArrowLeft" : "ArrowRight");
    await ends("an arrow key moves one stop", to);
  }

  await moveTo(other);
  const asked = ((await alert.textContent().catch(() => "")) ?? "").replace(/\s+/g, " ");
  check("goal: another stop asks first", /Change daily goal\?/.test(asked) && asked.includes(`${minutes[other]} min starting ${met ? "tomorrow" : "today"}.`), asked);
  check("goal: …and nothing is saved yet", posts.length === 0, posts.join(" | "));
  const box = await alert.locator("div.goal-alert-box").boundingBox();
  check("goal: the alert is above the sheet, mid-screen", !!box && Math.abs(box.y + box.height / 2 - DEVICE.viewport.height / 2) < 40, JSON.stringify(box));

  await alert.getByRole("button", { name: "Cancel" }).click();
  await page.waitForTimeout(700);
  check("goal: Cancel closes it, saves nothing and puts the moon back", (await alert.count()) === 0 && posts.length === 0 && (await value()) === before, `value ${await value()}, posts ${posts.length}`);

  await moveTo(other);
  await alert.getByRole("button", { name: "Change" }).click();
  // The save's own time, not a guess at it: dev compiles the route on first use.
  await alert.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  const says = (await page.locator("[data-goal-says]").textContent()) ?? "";
  check("goal: Change saves once and the moon stays", posts.length === 1 && posts[0].includes(`"minutes":${minutes[other]}`) && (await alert.count()) === 0 && (await value()) === other, `${posts.join(" | ")}; value ${await value()}`);
  check("goal: the line says when it starts", says === (met ? `${minutes[other]} min starting tomorrow` : `${minutes[other]} min`), says);

  // As it was found.
  await moveTo(before);
  await alert.getByRole("button", { name: "Change" }).click();
  await alert.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  check("goal: put back", posts.length === 2 && (await value()) === before, `${posts.length} posts, value ${await value()}`);
  await page.context().close();
}

/**
 * The ⋮ menu offers nowhere you already are: no "Go to reciter" on that
 * reciter's page, no "Go to surah" on that surah's, and no row that does
 * nothing (Share sat greyed out, "Coming soon", until Dec 14 2026).
 */
async function checkMenuRows(browser: Browser) {
  const page = await signedInPage(browser);
  // On a reciter's page the first ⋮ is the reciter's own.
  const rows = async (nth = 0) => {
    await page.locator('main button[aria-label^="More options for"]').nth(nth).tap();
    await page.waitForTimeout(900);
    const labels = await page.locator(".sheet-rise button").evaluateAll((bs) => bs.map((b) => b.textContent?.trim() ?? ""));
    return labels.join(" | ");
  };
  await page.goto(`${BASE}/reciters`);
  const href = await page.locator('a[href^="/reciter/"]').first().getAttribute("href");
  await page.goto(`${BASE}${href}`);
  const onReciter = await rows(1);
  check("a reciter's page: no Go to reciter, Go to surah stays", !onReciter.includes("Go to reciter") && onReciter.includes("Go to surah"), onReciter);
  check("no row that does nothing", !/Coming soon/.test(onReciter), onReciter);
  await page.goto(`${BASE}/surah/${SURAH}`);
  const onSurah = await rows();
  check("a surah's page: no Go to surah, Go to reciter stays", !onSurah.includes("Go to surah") && onSurah.includes("Go to reciter"), onSurah);
  await page.context().close();
}

/**
 * Feedback answered back (the owner's picks 4, 6 and 7 of
 * mockups/feedback-flow, Dec 15 2026). A reciter's link goes to Add's queue
 * only for a name that is exactly a reciter here, by id; a partial name with
 * a link stays a note, or it would make a second profile. A tester with an
 * answer waiting has a dot on Home's pill, and opening Your feedback then
 * going Back leaves Home without it; the owner opening a note and going Back
 * leaves Settings' count one lower. Sends are answered here: no row, no job.
 */
async function checkFeedback(browser: Browser) {
  await import("dotenv/config");
  const { prisma } = await import("../lib/prisma");
  const { SESSION_COOKIE, createSessionToken } = await import("../lib/auth");
  const reciter = await prisma.reciter.findFirst({ where: { hiddenAt: null, tracks: { some: { publishedAt: { not: null } } } }, select: { id: true, name: true } });
  const me = await prisma.account.create({ data: { name: "Phonefeedback Tester", role: "listener", avatar: "emblem:crescent:gold" } });
  const signIn = async (role: "listener" | "admin") => {
    // No worker: a production build's worker sends the POSTs itself, past
    // page.route, and the sends below would reach the database for real.
    const context = await browser.newContext({ ...DEVICE, serviceWorkers: "block" });
    await context.addCookies([{ name: SESSION_COOKIE, value: await createSessionToken(role, role === "admin" ? undefined : me.id), url: BASE }]);
    await context.addInitScript({ content: "window.__name = (f) => f;" });
    return context;
  };
  try {
    // 1. The hand-off.
    if (!reciter) {
      check("feedback: a reciter to ask for", false, "needs a published reciter in the local library");
    } else {
      const context = await signIn("listener");
      const page = await context.newPage();
      const sent: { url: string; body: string }[] = [];
      await page.route(/\/api\/(feedback|link-requests)$/, (r) => {
        sent.push({ url: r.request().url(), body: r.request().postData() ?? "" });
        return r.fulfill({ status: 200, json: { ok: true, links: [] } });
      });
      const ask = async (who: string) => {
        await page.goto(`${BASE}/`);
        await page.waitForTimeout(2000);
        await page.getByRole("button", { name: /^Feedback/ }).click();
        await page.getByRole("tab", { name: "Reciter" }).click();
        await page.locator("#feedback-who").fill(who);
        await page.locator("#feedback-link").fill("https://www.youtube.com/watch?v=phonecheck1");
        await page.waitForTimeout(1500);
        await page.getByRole("button", { name: "Send" }).click();
        await page.waitForTimeout(700);
        return sent.pop();
      };
      const exact = await ask(reciter.name);
      check("feedback: an exact reciter with a link goes to Add's queue, by id", !!exact?.url.endsWith("/api/link-requests") && exact.body.includes(`"reciterId":"${reciter.id}"`), JSON.stringify(exact));
      const partial = await ask(reciter.name.slice(0, Math.max(3, reciter.name.length - 3)));
      check("feedback: a partial name with a link stays a note", !!partial?.url.endsWith("/api/feedback") && !partial.body.includes("reciterName"), JSON.stringify(partial));
      await context.close();
    }

    // 2. The tester's dot.
    const note = await prisma.feedback.create({
      data: { accountId: me.id, fromName: me.name, kind: "feature", message: "test-phone: loop an ayah", status: "done", readAt: new Date(), changedAt: new Date() },
    });
    {
      const context = await signIn("listener");
      const page = await context.newPage();
      await page.goto(`${BASE}/`);
      await page.waitForTimeout(2000);
      const pill = page.getByRole("button", { name: /^Feedback/ });
      check("feedback: an answer waiting puts a dot on Home's pill", (await pill.getAttribute("aria-label")) === "Feedback, an answer is waiting", String(await pill.getAttribute("aria-label")));
      await pill.click();
      await page.getByRole("link", { name: /Yours/ }).click();
      await page.waitForURL(/\/account\/feedback/);
      await page.waitForTimeout(2000);
      check("feedback: Your feedback shows it done", (await page.getByText("Done", { exact: true }).count()) >= 1, "");
      await page.goBack();
      await page.waitForTimeout(2000);
      check("feedback: Back on Home, the dot is gone", (await pill.getAttribute("aria-label")) === null, String(await pill.getAttribute("aria-label")));
      await context.close();
    }

    // 3. The owner's count.
    await prisma.feedback.update({ where: { id: note.id }, data: { readAt: null } });
    {
      const context = await signIn("admin");
      const page = await context.newPage();
      await page.goto(`${BASE}/account/settings`);
      await page.waitForTimeout(2000);
      const count = async () => Number((await page.locator('a[href="/account/feedback"]').innerText()).match(/(\d+) new/)?.[1] ?? 0);
      const before = await count();
      check("feedback: Settings counts the unopened note", before >= 1, String(before));
      await page.locator('a[href="/account/feedback"]').click();
      await page.waitForURL(/\/account\/feedback/);
      await page.waitForTimeout(1500);
      await page.getByText("test-phone: loop an ayah").click();
      await page.waitForTimeout(1500);
      await page.getByRole("button", { name: "Close" }).first().click().catch(() => {});
      await page.waitForTimeout(800);
      await page.goBack();
      await page.waitForTimeout(2000);
      check("feedback: Back in Settings, one fewer", (await count()) === before - 1, `${before} → ${await count()}`);
      await context.close();
    }
  } finally {
    // Nothing should have been sent; if a send got through anyway, no job is left queued for it.
    await prisma.importJob.deleteMany({ where: { sourceUrl: { contains: "phonecheck1" }, status: "queued" } });
    await prisma.feedback.deleteMany({ where: { accountId: me.id } });
    await prisma.account.delete({ where: { id: me.id } });
  }
}

/**
 * Friends (the owner's picks, Dec 21 2026; lib/friends.ts). Three throwaway
 * accounts: me, in a circle and never told what friends see; one circle-mate
 * whose profile is open and full; one who was never told, so shut. Home owes
 * me the one-time sheet and my own profile stays shut until it has been up;
 * the account screen's friends line is a full target and leads to the list;
 * a friend's profile is in *their* colour, counts its streak up to the real
 * number and names no minute or play; a shut one is name and picture; a
 * stranger's is the 404 a wrong id gets; and a friend link changes nothing
 * until its button is pressed.
 */
async function checkFriends(browser: Browser) {
  await import("dotenv/config");
  const { prisma } = await import("../lib/prisma");
  const { SESSION_COOKIE, createSessionToken } = await import("../lib/auth");
  const { addDays } = await import("../lib/streak");
  const { formatInviteCode, newInviteCode } = await import("../lib/invite-code");
  const zone = "America/Chicago";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const reciters = await prisma.reciter.findMany({ where: { hiddenAt: null, tracks: { some: { publishedAt: { not: null } } } }, select: { id: true, name: true }, take: 5 });
  const track = await prisma.track.findFirst({ where: { publishedAt: { not: null }, reciter: { hiddenAt: null } }, select: { id: true } });
  if (reciters.length < 5 || !track) {
    check("friends: a friend's profile opens", false, "needs five reciters and a published track in the local library");
    return;
  }
  const NAME = "Phonefriend";
  await prisma.circle.deleteMany({ where: { name: "test-phone friends" } });
  await prisma.account.deleteMany({ where: { name: { startsWith: NAME } } });
  const make = (name: string, avatar: string, told: boolean) =>
    prisma.account.create({ data: { name: `${NAME} ${name}`, role: "listener", avatar, inviteCode: newInviteCode(), profileNoticeAt: told ? new Date() : null } });
  const me = await make("Me", "initial::sky", false);
  const open = await make("Open", "initial::gold", true);
  const shut = await make("Shut", "initial::sand", false);
  const stranger = await make("Stranger", "initial::indigo", true);
  const linked = await prisma.account.update({ where: { id: (await make("Linked", "initial::indigo", true)).id }, data: { friendCode: newInviteCode() } });
  await prisma.circle.create({
    data: { name: "test-phone friends", code: newInviteCode(), createdById: me.id, members: { create: [me, open, shut].map((a) => ({ accountId: a.id })) } },
  });
  await prisma.listenDay.createMany({
    data: [open, shut, me].flatMap((a) => [0, 1, 2].map((n) => ({ accountId: a.id, date: addDays(today, -n), secondsListened: 900, goalSeconds: 300, playCount: 2 }))),
  });
  await prisma.reciterListenDay.createMany({ data: reciters.map((r, i) => ({ accountId: open.id, date: today, reciterId: r.id, secondsListened: 6000 - i * 900 })) });
  await prisma.trackListenMonth.create({ data: { accountId: open.id, month: today.slice(0, 7), trackId: track.id, plays: 7 } });
  await prisma.trackState.create({ data: { accountId: open.id, trackId: track.id, playCount: 7, lastPlayedAt: new Date() } });
  const signIn = async (accountId: string) => {
    const context = await browser.newContext({ ...DEVICE, timezoneId: zone });
    await context.addCookies([
      { name: "tz", value: encodeURIComponent(zone), url: BASE },
      { name: SESSION_COOKIE, value: await createSessionToken("listener", accountId), url: BASE },
    ]);
    await context.addInitScript({ content: "window.__name = (f) => f;" });
    return context;
  };
  const told = async (id: string) => (await prisma.account.findUnique({ where: { id }, select: { profileNoticeAt: true } }))?.profileNoticeAt !== null;
  try {
    // Before I have been told: my circle-mate sees my name and nothing else.
    const theirs = await signIn(open.id);
    const before = await theirs.newPage();
    await before.goto(`${BASE}/friend/${me.id}`, { waitUntil: "networkidle" });
    const shutText = (await before.locator("[data-page]").innerText()).replace(/\s+/g, " ");
    check("friends: not yet told, a circle-mate sees name and picture only", /Phonefriend Me/.test(shutText) && /Profile off/.test(shutText) && !/Streak|Most listened|On repeat/.test(shutText), shutText.slice(0, 80));
    await theirs.close();

    const context = await signIn(me.id);
    const page = await context.newPage();
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    const sheet = page.locator('[role="dialog"][aria-label="Friends can open your profile"]');
    await sheet.waitFor({ timeout: 20_000 });
    const said = (await sheet.innerText()).replace(/\s+/g, " ");
    check("friends: Home owes the one-time sheet, and it says what is seen", /Streak and best streak/.test(said) && /Most listened reciters/.test(said) && /On repeat/.test(said) && /Show my profile/.test(said), said.slice(0, 90));
    check("friends: up, it has not yet opened my profile", !(await told(me.id)), "");
    const sw = sheet.getByRole("switch", { name: "Show my profile" });
    check("friends: the switch starts on", (await sw.getAttribute("aria-checked")) === "true", "");
    await sheet.getByRole("button", { name: "Done" }).click();
    await sheet.waitFor({ state: "detached", timeout: 5000 });
    await page.waitForTimeout(400);
    check("friends: Done is having been told", await told(me.id), "");
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1600);
    check("friends: the sheet comes once", (await sheet.count()) === 0, "");

    // The line under my name.
    await page.goto(`${BASE}/account`, { waitUntil: "networkidle" });
    const line = page.locator('a[href="/account/friends"]');
    const lineBox = await line.boundingBox();
    check("friends: the account screen says how many, a full target", (await line.innerText()).replace(/\s+/g, " ").trim() === "2 friends" && !!lineBox && lineBox.height >= 44, `${await line.innerText()} ${JSON.stringify(lineBox)}`);
    await line.click();
    await page.waitForURL(/\/account\/friends$/);
    const rows = page.locator('a[href^="/friend/"]');
    await rows.first().waitFor();
    const rowText = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
    const heights = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    check("friends: the list has both, a streak only for the open one", rowText.length === 2 && /Open test-phone friends 3 days/.test(rowText[0]) && /Shut test-phone friends$/.test(rowText[1]), rowText.join(" | "));
    check("friends: each row a full target", heights.every((h) => h >= 44), heights.join());

    // A friend's profile.
    await rows.first().click();
    await page.waitForURL(new RegExp(`/friend/${open.id}$`));
    const wrap = page.locator("[data-profile-colour]");
    await wrap.waitFor();
    check("friends: the profile is in the friend's colour, not mine", (await wrap.getAttribute("data-profile-colour")) === "gold", String(await wrap.getAttribute("data-profile-colour")));
    await page.waitForTimeout(2600);
    const counts = await page.locator(".count-up").evaluateAll((els) => els.map((e) => getComputedStyle(e).getPropertyValue("--count").trim()));
    check("friends: the streak counts up to the real numbers", counts.join() === "3,3", counts.join());
    const body = (await wrap.innerText()).replace(/\s+/g, " ");
    const ranked = (await page.locator("section", { hasText: "Most listened this month" }).innerText()).replace(/\s+/g, " ");
    check("friends: five reciters in order, first three on the pedestal", reciters.every((r) => ranked.includes(r.name)) && /4 .* 5 /.test(ranked), ranked.slice(0, 120));
    check("friends: no minutes, hours or plays anywhere on it", !/\d\s*(min|h|plays?)\b/.test(ranked) && !/\bplays?\b|\bmin\b/i.test(body.replace(/On repeat.*/, "")), ranked.slice(0, 80));
    check("friends: On repeat is there", /On repeat/.test(body), "");
    check("friends: a circle-mate has no Remove", (await page.getByRole("button", { name: "More", exact: true }).count()) === 0, "");
    const still = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && !(a.effect as KeyframeEffect | null)?.getTiming().iterations?.toString().includes("Infinity")).length);
    check("friends: after the opening it is still", still === 0, `${still} running`);
    await page.screenshot({ path: process.env.FRIENDS_SHOT ?? "/dev/null" }).catch(() => {});

    // Shut, and a stranger.
    await page.goto(`${BASE}/friend/${shut.id}`, { waitUntil: "networkidle" });
    const off = (await page.locator("[data-page]").innerText()).replace(/\s+/g, " ");
    check("friends: a friend never told is name and picture only", /Phonefriend Shut/.test(off) && /Profile off/.test(off) && !/Streak/.test(off), off.slice(0, 60));
    // Compared as drawn: under a loading boundary Next has already sent
    // 200 by the time the page says not found.
    const drawn = async (id: string) => {
      await page.goto(`${BASE}/friend/${id}`, { waitUntil: "networkidle" });
      return (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
    };
    const no = await drawn(stranger.id);
    const wrong = await drawn("no-such-account");
    check("friends: a stranger is drawn as a wrong id is, with no name", no === wrong && !/Phonefriend|Streak/.test(no) && /not found|404|couldn.t/i.test(no), `${no.slice(0, 60)} | ${wrong.slice(0, 40)}`);

    // A friend link: opening it changes nothing; the button makes it.
    const pairs = () => prisma.friendship.count({ where: { OR: [{ aId: me.id }, { bId: me.id }] } });
    const url = `${BASE}/f/${formatInviteCode(linked.friendCode!)}`;
    await page.goto(url, { waitUntil: "networkidle" });
    const add = page.getByRole("button", { name: "Add friend" });
    const pageSays = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    check("friends: the link's page names them and says what friends see", /Phonefriend Linked/.test(pageSays) && /streak, most listened reciters and On repeat/.test(pageSays) && (await pairs()) === 0, pageSays.slice(0, 90));
    await add.click();
    await page.waitForURL(new RegExp(`/friend/${linked.id}$`), { timeout: 15_000 });
    check("friends: Add friend makes it and opens their profile", (await pairs()) === 1, "");
    const more = page.getByRole("button", { name: "More", exact: true });
    // Once the screen has slid in.
    await page.waitForTimeout(700);
    const moreBox = await more.boundingBox();
    check("friends: a link friend has Remove, a full target", !!moreBox && moreBox.width >= 44 && moreBox.height >= 44, JSON.stringify(moreBox));
    await more.click();
    await page.getByRole("button", { name: "Remove friend" }).click();
    await page.waitForURL(/\/account\/friends$/, { timeout: 15_000 });
    check("friends: removed", (await pairs()) === 0, "");
    await context.close();

    // Signed out: a name, two boxes, and no friendship from looking.
    const from = `10.79.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    const out = await browser.newContext({ ...DEVICE, viewport: { width: 375, height: 667 }, extraHTTPHeaders: { "x-forwarded-for": from } });
    const visitor = await out.newPage();
    // The removal swapped nobody's link but mine; theirs still stands.
    await visitor.goto(url, { waitUntil: "networkidle" });
    const join = await visitor.getByRole("button", { name: "Join Layl" }).boundingBox();
    const outSays = (await visitor.locator("main").innerText()).replace(/\s+/g, " ");
    check("friends: signed out, Join is on a small iPhone's first screen", !!join && join.y + join.height <= 667 && join.height >= 48, JSON.stringify(join));
    check("friends: and it says what friends see before the tap", /Phonefriend Linked/.test(outSays) && /Friends see each other/.test(outSays), outSays.slice(0, 90));
    {
      // Already on Layl, the link opened in Safari where they aren't signed
      // in (the usual iPhone case: the sign-in lives in the Home Screen
      // app). Signing in comes back to the link; one tap, no second account.
      const known = await make("Known", "initial::green", true);
      const fromB = `10.80.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
      const ctx = await browser.newContext({ ...DEVICE, extraHTTPHeaders: { "x-forwarded-for": fromB } });
      const p2 = await ctx.newPage();
      await p2.goto(url, { waitUntil: "networkidle" });
      await p2.getByRole("link", { name: /Sign in/ }).click();
      await p2.locator("input:not([type=hidden])").first().pressSequentially(known.inviteCode!);
      await p2.getByRole("button", { name: "Add friend" }).waitFor({ timeout: 30_000 });
      const accountsBefore = await prisma.account.count({ where: { name: { startsWith: NAME } } });
      await p2.getByRole("button", { name: "Add friend" }).click();
      await p2.waitForURL(new RegExp(`/friend/${linked.id}$`), { timeout: 30_000 });
      const theirPairs = await prisma.friendship.count({ where: { OR: [{ aId: known.id }, { bId: known.id }] } });
      check("friends: signing in comes back to the link and adds as them", theirPairs === 1 && (await prisma.account.count({ where: { name: { startsWith: NAME } } })) === accountsBefore, `${theirPairs} pair`);
      await ctx.close();
    }
    await visitor.locator('input[name="f"]').fill("Phonefriend");
    await visitor.locator('input[name="l"]').fill("N");
    await visitor.getByRole("button", { name: "Join Layl" }).click();
    await visitor.waitForURL(/\/(joined|$)|\/\?/, { timeout: 20_000 }).catch(() => {});
    const newcomer = await prisma.account.findFirst({ where: { name: { startsWith: "Phonefriend N" } }, select: { id: true, profileNoticeAt: true } });
    const made = newcomer ? await prisma.friendship.count({ where: { OR: [{ aId: newcomer.id }, { bId: newcomer.id }] } }) : 0;
    check("friends: a newcomer joins as their friend, already told", !!newcomer && newcomer.profileNoticeAt !== null && made === 1, `${newcomer?.id ?? "no account"} ${made}`);
    await out.close();
  } finally {
    await prisma.circle.deleteMany({ where: { name: "test-phone friends" } });
    await prisma.account.deleteMany({ where: { name: { startsWith: NAME } } });
  }
}

/**
 * A day on the account calendar opens that day's own figures (the owner,
 * Dec 14 2026). A throwaway account with one of every kind of day: met with
 * two reciters, listened but short, an old row with no goal, plays or
 * reciters kept, a forgiven day with nothing, over an hour, a reciter skipped
 * past in seconds, today part way, and two days with nothing at all. Only days
 * with something to say are buttons, each a full touch target; the sheet is
 * its full height before the reciters' names land; a sideways drag that
 * ends on a day opens nothing; and another account asking for the same
 * date is given none of it.
 */
async function checkDayTap(browser: Browser) {
  await import("dotenv/config");
  const { prisma } = await import("../lib/prisma");
  const { SESSION_COOKIE, createSessionToken } = await import("../lib/auth");
  const { addDays } = await import("../lib/streak");
  const zone = "America/Chicago";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const day = (n: number) => addDays(today, -n);
  const two = await prisma.reciter.findMany({ where: { hiddenAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 2 });
  if (two.length < 2) {
    check("daytap: a day opens its figures", false, "needs two reciters in the local library");
    return;
  }
  const make = (name: string) =>
    prisma.account.create({ data: { name, role: "listener", dailyGoalSeconds: 600, createdAt: new Date(Date.now() - 8 * 86_400_000) } });
  const me = await make("Phoneday Tester");
  const other = await make("Phoneday Other");
  const signIn = async (accountId: string) => {
    const context = await browser.newContext({ ...DEVICE, timezoneId: zone });
    await context.addCookies([
      { name: "tz", value: encodeURIComponent(zone), url: BASE },
      { name: SESSION_COOKIE, value: await createSessionToken("listener", accountId), url: BASE },
    ]);
    await context.addInitScript({ content: "window.__name = (f) => f;" });
    return context;
  };
  try {
    const row = (n: number, secondsListened: number, playCount: number, goalSeconds: number | null) => ({ accountId: me.id, date: day(n), secondsListened, playCount, goalSeconds });
    await prisma.listenDay.createMany({
      data: [row(6, 1500, 3, 600), row(5, 240, 1, 600), row(4, 1200, 0, null), { ...row(3, 0, 0, 600), forgiven: true }, row(2, 3900, 4, 600), row(1, 600, 2, 600), row(0, 150, 1, 600)],
    });
    const heard = (n: number, reciterId: string, secondsListened: number) => ({ accountId: me.id, date: day(n), reciterId, secondsListened });
    await prisma.reciterListenDay.createMany({
      data: [heard(6, two[0].id, 600), heard(6, two[1].id, 900), heard(5, two[0].id, 240), heard(2, two[0].id, 3900), heard(1, two[1].id, 30), heard(0, two[0].id, 150)],
    });

    const context = await signIn(me.id);
    const page = await context.newPage();
    await page.goto(`${BASE}/account`);
    const cal = 'section[aria-label*="day"]';
    await page.locator(`${cal} h2`).waitFor({ timeout: 20_000 });
    await page.locator(`${cal} [data-day]`).first().waitFor({ timeout: 20_000 });
    // Early in a month the fixture reaches into the one before.
    const show = async (date: string) => {
      const title = page.locator(`${cal} h2`);
      const want = new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { month: "long" });
      for (let i = 0; i < 3 && !(await title.textContent())?.startsWith(want); i++) {
        const before = date < today && (await page.getByRole("button", { name: "Month before" }).isEnabled());
        await page.getByRole("button", { name: before ? "Month before" : "Month after" }).tap();
        await page.waitForTimeout(600);
      }
    };
    const isButton = async (n: number) => {
      await show(day(n));
      return (await page.locator(`${cal} button[data-day="${day(n)}"]`).count()) === 1;
    };
    const buttons: number[] = [];
    for (let n = 8; n >= 0; n--) if (await isButton(n)) buttons.push(n);
    check("daytap: only days with something to say are buttons", buttons.join() === "6,5,4,3,2,1,0", `days ago: ${buttons.join()}`);
    await show(today);
    const sizes = await page.locator(`${cal} button[data-day]`).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.width), Math.round(r.height)]));
    check("daytap: each is a full touch target", sizes.length > 0 && sizes.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes[0]));

    const sheet = page.locator("[data-day-sheet]");
    const open = async (n: number) => {
      await show(day(n));
      await page.locator(`${cal} button[data-day="${day(n)}"]`).tap();
      await sheet.waitFor({ timeout: 5_000 });
      await page.waitForTimeout(700);
    };
    const close = async () => {
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "detached", timeout: 5_000 });
    };
    const read = async () => ({
      title: (await page.locator("h2", { hasText: /day \d/ }).last().textContent()) ?? "",
      listened: (await sheet.locator("[data-day-listened]").textContent()) ?? "",
      goalLabel: (await sheet.locator("[data-day-goal]").locator("xpath=preceding-sibling::p").textContent()) ?? "",
      goal: ((await sheet.locator("[data-day-goal]").textContent()) ?? "").trim(),
      plays: (await sheet.locator("[data-day-plays]").count()) ? ((await sheet.locator("[data-day-plays]").textContent()) ?? "").trim() : null,
      reciters: await sheet.locator("[data-day-reciters] a").evaluateAll((els) => els.map((e) => `${e.querySelector(".truncate")?.textContent} | ${e.lastElementChild?.textContent}`)),
    });
    const said = (r: Awaited<ReturnType<typeof read>>) => `${r.title}: ${r.listened}, ${r.goalLabel} ${r.goal}, ${r.plays}, [${r.reciters.join("; ")}]`;

    // The reciters' names held back: the sheet must already be its full height.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/plays/day?*", async (route) => {
      await held;
      await route.continue();
    });
    await show(day(6));
    await page.locator(`${cal} button[data-day="${day(6)}"]`).tap();
    await sheet.waitFor({ timeout: 5_000 });
    await page.waitForTimeout(700);
    const height = () => sheet.evaluate((e) => Math.round(e.getBoundingClientRect().height));
    const top = () => sheet.evaluate((e) => Math.round(e.getBoundingClientRect().top));
    const [h0, t0, waiting] = [await height(), await top(), await sheet.locator("[data-day-reciters] a").count()];
    release();
    await sheet.locator("[data-day-reciters] a").first().waitFor({ timeout: 10_000 });
    await page.unroute("**/api/plays/day?*");
    check("daytap: nothing moves when the reciters land", waiting === 0 && (await height()) === h0 && (await top()) === t0, `${h0}px at ${t0} → ${await height()}px at ${await top()}`);

    let r = await read();
    const weekday = new Date(`${day(6)}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    check(
      "daytap: a met day, its time, plays and reciters",
      r.title === weekday && r.listened === "25 min" && r.goalLabel === "Goal · 10 min" && r.goal === "Met" && r.plays === "3 plays" &&
        r.reciters.join(";") === `${two[1].name} | 15 min;${two[0].name} | 10 min`,
      said(r),
    );
    const bar = await page.evaluate(() => {
      const s = document.querySelector("[data-day-sheet]")!.getBoundingClientRect();
      const nav = document.querySelector("[data-bottom-stack] nav")?.getBoundingClientRect();
      const hit = document.elementFromPoint(s.left + s.width / 2, s.bottom - 4);
      return { over: !!hit?.closest("[data-day-sheet]") || !!hit?.closest(".sheet-rise"), nav: nav ? Math.round(nav.top) : null, bottom: Math.round(s.bottom) };
    });
    check("daytap: the sheet is over the tab bar, not under it", bar.over, JSON.stringify(bar));
    if (process.env.PHONE_SHOTS) await page.screenshot({ path: `${process.env.PHONE_SHOTS}/day-met.png` });
    await close();
    if (process.env.PHONE_SHOTS) {
      await page.locator(cal).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.PHONE_SHOTS}/calendar.png` });
    }

    await open(5);
    r = await read();
    check("daytap: listened but short reads Not met", r.listened === "4 min" && r.goal === "Not met" && r.plays === "1 play" && r.reciters.length === 1, said(r));
    await close();

    await open(4);
    r = await read();
    check(
      "daytap: an old day shows no goal length, plays or reciters it never kept",
      r.listened === "20 min" && r.goalLabel === "Goal" && r.goal === "Met" && r.plays === null && (await sheet.locator("[data-day-reciters]").count()) === 0,
      said(r),
    );
    await close();

    await open(3);
    r = await read();
    check("daytap: a forgiven day says the streak was kept", r.listened === "0 min" && r.goal === "Streak kept" && r.plays === null, said(r));
    await close();

    await open(2);
    r = await read();
    check("daytap: past an hour reads as hours", r.listened === "1 h 5 min" && r.goal === "Met", said(r));
    await close();

    await open(1);
    r = await read();
    check("daytap: met on the second, and a reciter skipped past in seconds gets no row", r.listened === "10 min" && r.goal === "Met" && r.plays === "2 plays" && (await sheet.locator("[data-day-reciters]").count()) === 0 && !/reciter/.test((await sheet.textContent()) ?? ""), said(r));
    await close();

    await open(0);
    r = await read();
    const tag = await page.locator("h2", { hasText: /day \d/ }).last().locator("xpath=following-sibling::p").textContent();
    if (process.env.PHONE_SHOTS) await page.screenshot({ path: `${process.env.PHONE_SHOTS}/day-today.png` });
    check("daytap: today says Today and what is left", tag === "Today" && r.listened === "2 min" && r.goal === "8 min to go", `${tag}; ${said(r)}`);
    await close();

    // A sideways drag that starts and ends on a day turns (or gives), and opens nothing.
    await show(today);
    await page.evaluate((sel) => {
      const el = document.querySelector(sel) as HTMLElement;
      const b = el.getBoundingClientRect();
      const y = b.top + b.height / 2;
      const at = (type: string, x: number) =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, bubbles: true }));
      at("pointerdown", b.left + 10);
      for (let i = 1; i <= 6; i++) at("pointermove", b.left + 10 + i * 10);
      at("pointerup", b.left + 70);
      el.click();
    }, `${cal} button[data-day="${today}"]`);
    await page.waitForTimeout(900);
    check("daytap: a sideways drag on a day opens nothing", (await sheet.count()) === 0, `${await sheet.count()} sheets`);
    await context.close();

    // Someone else, the same date: none of it.
    const theirs = await signIn(other.id);
    const res = await theirs.request.get(`${BASE}/api/plays/day?date=${day(6)}`);
    const body = (await res.json()) as { reciters?: unknown[] };
    check("daytap: another account asking for that date gets none of it", res.ok() && Array.isArray(body.reciters) && body.reciters.length === 0, JSON.stringify(body).slice(0, 80));
    const bad = await theirs.request.get(`${BASE}/api/plays/day?date=yesterday`);
    check("daytap: a date that isn't one is refused", bad.status() === 400, String(bad.status()));
    await theirs.close();
  } finally {
    await prisma.account.deleteMany({ where: { id: { in: [me.id, other.id] } } });
  }
}

/**
 * A letter picture's ink sits in the middle of its circle, both ways. The
 * picker's preview is the real `AccountPicture`, and a tap there keeps
 * nothing until Save, so every letter is drawn and nothing is written.
 * Found Dec 14 2026 on a tester's ح: letters were raised to the middle by
 * `lift` but centred sideways by their advance, and ح's ink sat 0.092em
 * right of it (ع 0.135em, ر 0.060em left). 0.03em is under a pixel at row
 * size and well under every one of those.
 */
async function checkLetters(browser: Browser) {
  const { default: sharp } = await import("sharp");
  const { ARABIC_LETTERS } = await import("../lib/account-identity");
  const page = await signedInPage(browser);
  await page.goto(`${BASE}/account`);
  await page.getByRole("button", { name: "Change profile picture" }).click();
  await page.getByRole("tab", { name: "Letter" }).click();
  const picture = page.locator(
    'xpath=//div[@role="tablist" and @aria-label="Picture"]/preceding-sibling::div//span[contains(@class,"font-arabic")]',
  ).first();
  const off: string[] = [];
  let worst = 0;
  for (const { letter } of ARABIC_LETTERS) {
    await page.locator(`button[aria-label="${letter}"]`).click();
    await page.waitForTimeout(350); // the preview's colour and letter settle
    const { ink, em } = await picture.evaluate((el) => {
      const c = getComputedStyle(el);
      return { ink: (c.color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number), em: parseFloat(c.fontSize) };
    });
    const { data, info } = await sharp(await picture.screenshot()).raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h, channels } = info;
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Inside the ring only: it is drawn at the rim, in a colour of its own.
        if (Math.hypot(x - w / 2, y - h / 2) > w * 0.44) continue;
        const i = (y * w + x) * channels;
        if (Math.abs(data[i] - ink[0]) + Math.abs(data[i + 1] - ink[1]) + Math.abs(data[i + 2] - ink[2]) > 90) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) {
      off.push(`${letter} not drawn`);
      continue;
    }
    const px = (em * w) / (await picture.evaluate((el) => el.getBoundingClientRect().width));
    const right = ((x0 + x1 + 1) / 2 - w / 2) / px;
    const down = ((y0 + y1 + 1) / 2 - h / 2) / px;
    worst = Math.max(worst, Math.abs(right), Math.abs(down));
    if (Math.abs(right) > 0.03 || Math.abs(down) > 0.03) off.push(`${letter} ${right.toFixed(3)}em right, ${down.toFixed(3)}em down`);
  }
  check("letters: each one's ink is in the middle of its circle", off.length === 0, off.length ? off.join("; ") : `${ARABIC_LETTERS.length} letters, worst ${worst.toFixed(3)}em`);
  await page.context().close();
}

/**
 * The picture sheet's Emblem / Letter switch moves nothing but itself. Found
 * Dec 14 2026 (the owner: "transition is bad"): the letters stand 136px
 * taller than the emblems and the two were swapped in one frame, so the
 * sheet, the colours and the tabs under the thumb all jumped up, the
 * selected pill teleported, and the preview cut from emblem to letter.
 * Now both stand in one cell (the sheet keeps the taller one's height), the
 * pill slides, the panels and the preview fade across.
 */
async function checkPictureTabs(browser: Browser) {
  const page = await signedInPage(browser);
  // A phone tall enough to hold the whole sheet: on a short one it is as
  // tall as it may be either way, and scrolls instead of jumping.
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto(`${BASE}/account`);
  await page.getByRole("button", { name: "Change profile picture" }).click();
  const tabs = page.locator('div[role="tablist"][aria-label="Picture"]');
  await tabs.waitFor();
  await page.waitForTimeout(700); // the sheet's own rise
  await page.getByRole("tab", { name: "Emblem" }).click();
  await page.getByRole("button", { name: "Crescent" }).click();
  await page.waitForTimeout(500);

  // Every frame from the tap until things are still.
  const watch = (what: string) =>
    page.evaluate((what) => {
      const w = window as unknown as { __frames: number[][]; __stop?: boolean };
      w.__frames = [];
      w.__stop = false;
      const tabs = document.querySelector('div[role="tablist"][aria-label="Picture"]')!;
      const read = () => {
        const thumb = tabs.querySelector("[data-thumb]");
        const panel = document.querySelector('[role="tabpanel"][data-tab="letter"]');
        const picture = tabs.previousElementSibling?.previousElementSibling?.querySelector(".picture-in");
        w.__frames.push([
          tabs.getBoundingClientRect().top,
          thumb ? thumb.getBoundingClientRect().left : NaN,
          panel ? parseFloat(getComputedStyle(panel).opacity) : NaN,
          picture ? parseFloat(getComputedStyle(picture).opacity) : NaN,
        ]);
        if (!w.__stop) requestAnimationFrame(read);
      };
      void what;
      read();
    }, what);
  const frames = async () => {
    await page.waitForTimeout(700);
    return page.evaluate(() => {
      const w = window as unknown as { __frames: number[][]; __stop?: boolean };
      w.__stop = true;
      return w.__frames;
    });
  };
  const between = (values: number[], a: number, b: number) => values.filter((v) => v > Math.min(a, b) + 0.02 * Math.abs(b - a) && v < Math.max(a, b) - 0.02 * Math.abs(b - a)).length;

  await watch("tab");
  await page.getByRole("tab", { name: "Letter" }).click();
  const f = await frames();
  const tops = f.map((r) => r[0]);
  const moved = Math.max(...tops.map((t) => Math.abs(t - tops[0])));
  check("picturetabs: the tabs stay under the thumb when Letter is tapped", moved < 0.5, `moved ${moved.toFixed(1)}px over ${f.length} frames`);
  const lefts = f.map((r) => r[1]);
  check(
    "picturetabs: the selected pill slides across",
    Number.isFinite(lefts[0]) && lefts[lefts.length - 1] - lefts[0] > 50 && between(lefts, lefts[0], lefts[lefts.length - 1]) >= 3,
    Number.isFinite(lefts[0]) ? `${lefts[0].toFixed(0)} → ${lefts[lefts.length - 1].toFixed(0)}, ${between(lefts, lefts[0], lefts[lefts.length - 1])} frames between` : "no pill of its own",
  );
  const fades = f.map((r) => r[2]);
  check(
    "picturetabs: the letters fade in",
    fades[fades.length - 1] === 1 && between(fades, 0, 1) >= 3,
    Number.isFinite(fades[0]) ? `${between(fades, 0, 1)} frames between, ends at ${fades[fades.length - 1]}` : "no panel of its own",
  );
  const hidden = await page.getByRole("button", { name: "Crescent" }).count();
  check("picturetabs: the emblems are out of reach under the letters", hidden === 0, `${hidden} still a button`);

  await watch("picture");
  await page.locator('button[aria-label="ح"]').click();
  const g = (await frames()).map((r) => r[3]);
  check(
    "picturetabs: the picture fades from emblem to letter",
    g[g.length - 1] === 1 && between(g, 0, 1) >= 3,
    `${between(g, 0, 1)} frames between, ends at ${g[g.length - 1]}`,
  );

  await watch("back");
  await page.getByRole("tab", { name: "Emblem" }).click();
  const b = (await frames()).map((r) => r[0]);
  const back = Math.max(...b.map((t) => Math.abs(t - b[0])));
  check("picturetabs: nor going back to Emblem", back < 0.5, `moved ${back.toFixed(1)}px`);
  const reach = await page.getByRole("button", { name: "Crescent" }).count();
  check("picturetabs: and the emblems can be tapped again", reach === 1, String(reach));
  await page.context().close();
}

/**
 * Minutes past ten hours (the owner, Dec 31 2026), and every long time on one
 * line: "479 h 20 min" broke in two on Profile at 375px and "23 h 58 min" in
 * the day sheet at 320px. A throwaway account with long days, on both widths.
 */
async function checkLongTimes(browser: Browser) {
  await import("dotenv/config");
  const { newInviteCode } = await import("../lib/invite-code");
  const { prisma } = await import("../lib/prisma");
  const { createSessionToken, SESSION_COOKIE } = await import("../lib/auth");
  const { circleToday } = await import("../lib/circle-day");
  if (!/@(localhost|127\.0\.0\.1)/.test(process.env.DATABASE_URL ?? "")) throw new Error("longtimes writes rows: local database only");
  const made: string[] = [];
  try {
    for (const name of ["Longtimes Me", "Longtimes Friend"]) {
      const a = await prisma.account.create({
        data: { name, role: "listener", inviteCode: newInviteCode(), avatar: "initial::green", profileNoticeAt: new Date(), createdAt: new Date(Date.now() - 40 * 864e5) },
      });
      made.push(a.id);
    }
    const [me] = made;
    const today = circleToday();
    const circle = await prisma.circle.create({
      data: { name: "test-phone longtimes", code: newInviteCode(), createdById: me, members: { create: made.map((accountId) => ({ accountId })) } },
    });
    await prisma.circleListenDay.createMany({ data: made.map((accountId) => ({ accountId, date: today, secondsListened: 23 * 3600 + 58 * 60 })) });
    const days = Array.from({ length: 20 }, (_, d) => new Date(Date.parse(today) - d * 864e5).toISOString().slice(0, 10));
    await prisma.listenDay.createMany({ data: days.map((date) => ({ accountId: me, date, playCount: 5, secondsListened: 23 * 3600 + 58 * 60 })) });
    const reciters = await prisma.reciter.findMany({ where: { tracks: { some: { publishedAt: { not: null } } } }, take: 8, select: { id: true } });
    await prisma.reciterListenDay.createMany({
      data: reciters.map((r, i) => ({ accountId: me, date: today, reciterId: r.id, secondsListened: (400 - i) * 3600 + 57 * 60 })),
    });
    const tracks = await prisma.track.findMany({ where: { publishedAt: { not: null } }, orderBy: { durationSeconds: "desc" }, take: 20, select: { id: true } });
    await prisma.favorite.createMany({ data: tracks.map((t) => ({ accountId: me, trackId: t.id })) });
    await prisma.trackState.createMany({ data: tracks.map((t) => ({ accountId: me, trackId: t.id, playCount: 5, lastPlayedAt: new Date() })) });
    await prisma.trackListenMonth.createMany({ data: tracks.map((t) => ({ accountId: me, month: today.slice(0, 7), trackId: t.id, plays: 5 })) });
    const token = await createSessionToken("listener", me);

    await Promise.all(
      [375, 320].map(async (width) => {
        const context = await browser.newContext({ ...DEVICE, viewport: { width, height: 812 } });
        await context.addInitScript({ content: "window.__name = (f) => f;" });
        await context.addCookies([{ name: SESSION_COOKIE, value: token, url: BASE }]);
        const page = await context.newPage();
        page.setDefaultTimeout(15_000);
        // Times as drawn: how many hold hours and minutes, and any broken or off the edge.
        const look = async (where: string, within = "body") => {
          const time = page.locator(within).getByText(/\d{2,} ?h \d+ ?m/).filter({ visible: true }).first();
          const there = await time.waitFor().then(() => true, () => false);
          await page.waitForTimeout(900);
          const bad = await page.locator(within).evaluate((root) => {
            const out: string[] = [];
            for (const e of root.querySelectorAll<HTMLElement>("p, span, dd")) {
              const t = (e.textContent ?? "").trim();
              if (!/^\d{2,} ?h \d+ ?m(in)?$/.test(t) || !e.offsetWidth) continue;
              const range = document.createRange();
              range.selectNodeContents(e);
              const r = range.getBoundingClientRect();
              if (r.height > parseFloat(getComputedStyle(e).fontSize) * 2 || r.right > innerWidth || r.left < 0) out.push(`${t} ${Math.round(r.width)}x${Math.round(r.height)}`);
            }
            return out;
          });
          if (process.env.PHONE_SHOT) await page.screenshot({ path: `${process.env.PHONE_SHOT}-${where.replace(/\W+/g, "-")}-${width}.png` });
          check(`longtimes: ${where} at ${width}px shows minutes on one line`, there && bad.length === 0, there ? bad.join(" | ") : "no hours and minutes on it");
        };
        await page.goto(`${BASE}/account`);
        await look("profile", "main");
        // Small h and min, and the two labels level (the owner's pick 2, Dec 31 2026).
        const card = await page.locator("[data-listened]").evaluate((p) => {
          const px = (e: Element) => parseFloat(getComputedStyle(e).fontSize);
          const labels = [...p.closest("section")!.querySelectorAll("p")].filter((e) => /^(Listened|Streak)$/.test(e.textContent ?? ""));
          return { number: px(p), unit: px(p.querySelector("span") ?? p), tops: labels.map((e) => Math.round(e.getBoundingClientRect().top)) };
        });
        check(
          `longtimes: profile at ${width}px has small units, labels level`,
          card.number <= 34 && card.unit < card.number * 0.6 && card.tops.length === 2 && card.tops[0] === card.tops[1],
          JSON.stringify(card),
        );
        await page.locator("button", { hasText: new RegExp(`^${Number(today.slice(8))}$`) }).last().tap();
        await look("day sheet", "[data-day-sheet]");
        await page.goto(`${BASE}/reciter/${reciters[0].id}`);
        await look("reciter", "main");
        await page.goto(`${BASE}/library/favorites`);
        await look("favorites", "main");
        for (const [i, where] of ["on repeat sheet", "most listened sheet"].entries()) {
          await page.goto(`${BASE}/`);
          if (i === 0) await look("home", "main");
          await page.getByRole("button", { name: "See all", exact: true }).nth(i).tap();
          await look(where, '[role="dialog"]');
        }
        await page.goto(`${BASE}/circles/${circle.id}`);
        await look("circle", "main");
        await page.getByText("This week", { exact: true }).first().tap();
        await page.getByRole("button", { name: "Past days", exact: true }).tap();
        await look("past days", '[role="dialog"]');
        await context.close();
      }),
    );
  } finally {
    await prisma.circle.deleteMany({ where: { name: "test-phone longtimes" } });
    await prisma.account.deleteMany({ where: { id: { in: made } } });
  }
}

/**
 * The streak sheet's Full moons row stays where it was slid to (the owner, Dec
 * 31 2026: "the full moon thing still tweaking", on 3 moons and a 4th to
 * come, the first count too wide for the screen). Every redraw of the sheet
 * sent it back to the newest, and it redraws each second a recitation plays.
 */
async function checkMoonRow(browser: Browser) {
  await import("dotenv/config");
  const { newInviteCode } = await import("../lib/invite-code");
  const { prisma } = await import("../lib/prisma");
  const { createSessionToken, SESSION_COOKIE } = await import("../lib/auth");
  if (!/@(localhost|127\.0\.0\.1)/.test(process.env.DATABASE_URL ?? "")) throw new Error("moonrow writes rows: local database only");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
  const a = await prisma.account.create({
    data: { name: "Moonrow Me", role: "listener", inviteCode: newInviteCode(), avatar: "initial::green", profileNoticeAt: new Date(), createdAt: new Date(Date.now() - 60 * 864e5) },
  });
  try {
    // 44 days: three full moons, and two days into the fourth.
    await prisma.listenDay.createMany({
      data: Array.from({ length: 44 }, (_, d) => ({ accountId: a.id, date: new Date(Date.parse(today) - d * 864e5).toISOString().slice(0, 10), playCount: 3, secondsListened: 1200 })),
    });
    const context = await browser.newContext({ ...DEVICE });
    await context.addInitScript({ content: "window.__name = (f) => f;" });
    await context.addCookies([
      { name: SESSION_COOKIE, value: await createSessionToken("listener", a.id), url: BASE },
      { name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE },
    ]);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(1500);
    await page.locator('button[aria-label$="Open streak."]').first().tap();
    await page.waitForTimeout(900);
    const row = page.locator('[role="dialog"] ol').last();
    const at = () => row.evaluate((e) => ({ left: Math.round(e.scrollLeft), end: e.scrollWidth - e.clientWidth }));
    const says = (await row.innerText()).replace(/\s+/g, " ");
    check("moonrow: three earned and the 4th in 12 days", /1st .*2nd .*3rd .*In 12 days 4th/.test(says), says);
    const opened = await at();
    check("moonrow: it opens on the newest", opened.end > 20 && Math.abs(opened.left - opened.end) <= 2, JSON.stringify(opened));
    if (process.env.PHONE_SHOT) await page.screenshot({ path: `${process.env.PHONE_SHOT}-moonrow.png` });
    await row.evaluate((e) => { e.scrollLeft = 0; });
    // What a return to the app does, and each second of a recitation: redraw.
    const redrawn = page.waitForResponse((r) => r.url().includes("/api/plays/stats"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await redrawn;
    await page.waitForTimeout(500);
    const after = await at();
    check("moonrow: slid back to the first, it stays there", after.left === 0, JSON.stringify(after));
    if (process.env.PHONE_SHOT) await page.screenshot({ path: `${process.env.PHONE_SHOT}-moonrow-back.png` });
    await context.close();
  } finally {
    await prisma.account.delete({ where: { id: a.id } });
  }
}

async function main() {
  const browser = await launchWebKit({ headless: !headed });
  const want = (name: string) => only.length === 0 || only.includes(name);
  try {
    console.log(`WebKit ${browser.version()} as ${DEVICE.viewport.width}x${DEVICE.viewport.height}, ${BASE}, surah ${SURAH}\n`);
    if (want("ingate")) await checkInAppGate(browser);
    if (want("longtimes")) await checkLongTimes(browser);
    if (want("moonrow")) await checkMoonRow(browser);
    if (want("circlejoin")) await checkCircleJoin(browser);
    if (want("friends")) await checkFriends(browser);
    if (want("feedback")) await checkFeedback(browser);
    if (want("streak")) await checkStreakFirstPaint(browser);
    if (want("seeall")) await checkSeeAllLands(browser);
    if (want("fullheight")) await checkFullHeight(browser);
    if (want("keyboard")) await checkKeyboardLift(browser);
    if (want("keyboard") || want("reciter")) await checkReciterSheet(browser);
    if (want("band")) await checkBand(browser);
    if (want("pushtop")) await checkPushStartsAtTop(browser);
    if (want("popularnum")) await checkPopularNumbers(browser);
    if (want("follow")) await checkFollow(browser);
    if (want("letters")) await checkLetters(browser);
    if (want("picturetabs")) await checkPictureTabs(browser);
    if (want("brokenpic")) await checkBrokenPictures(browser);
    if (want("menurows")) await checkMenuRows(browser);
    if (want("sheets")) await checkHeaderSheets(browser);
    if (want("monthswipe")) await checkMonthSwipe(browser);
    if (want("daytap")) await checkDayTap(browser);
    if (want("weekswipe")) await checkWeekSwipe(browser);
    if (want("circlezone")) await checkCircleZone(browser);
    if (want("surahs")) await checkSurahOrder(browser);
    if (want("breaks")) await checkBreaks(browser);
    if (want("from")) await checkPlayingFrom(browser);
    if (want("credit")) await checkCreditLine(browser);
    if (want("next")) await checkNextOnEnd(browser);
    if (want("sleep")) await checkSleepTimer(browser);
    if (want("streakreminder")) await checkStreakReminder(browser);
    if (want("streakending")) await checkStreakEnding(browser);
    if (want("travel")) await checkTravel(browser);
    if (want("goal")) await checkGoalChange(browser);
    if (want("wake")) await checkHeldOverPlay(browser);
    if (want("awake")) await checkScreenAwake(browser);
    if (want("reload")) await checkHoldReload(browser);
    if (want("build")) await checkNewBuild(browser);
    if (want("lock")) await checkLockResume(browser);
    if (want("discover") || want("gap")) await checkFeedMeetsBar(browser);
    if (want("discover")) await checkDiscover(browser);
    if (want("discover") || want("slow")) await checkDiscoverSlow(browser);
    if (want("card")) await checkFollowCard(browser);
    if (want("fit")) await checkFitSize(browser);
    if (want("english") || want("repeat") || want("passage") || want("focus")) {
      const page = await signedInPage(browser);
      const { trackId, ayat } = await openFollowAlong(page);
      console.log(`      track ${trackId}, ${ayat.length} ayat`);
      if (want("english")) await checkEnglishKeepsPlace(page, ayat);
      if (want("repeat")) await checkRepeat(page, ayat);
      if (want("passage")) await checkPassage(page, ayat, trackId);
      if (want("focus")) await checkFocus(page, ayat);
      if (want("focus")) await checkChipsStay(page);
    }
  } finally {
    await browser.close();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
