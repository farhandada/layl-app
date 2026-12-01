/**
 * Follow-along's "Back to ayah N" pill, in Playwright's WebKit at iPhone
 * size, against the dev server.
 *
 *   PHONE_BACK_SURAH=2 pnpm test:back-to-ayah
 *
 * Where it went wrong (Nov 30 2026), on a forced timeline, which has a pause
 * after most ayat. Between ayat nothing is lit, and the pill went with the
 * light: it vanished the moment the ayah ended, and the page, scrolled away
 * to read ahead, was taken back by itself when the next ayah lit. On an ayah
 * taller than the list, tapping the pill while paused hid it and left the
 * page where it was. Also held: scrolled down and up, playing and paused,
 * the pill names the ayah being recited and brings it to the middle.
 *
 * Scrolled by wheel, which is the same pause a finger's drag is
 * (components/follow-along.tsx); a finger's momentum is the Simulator's job.
 * Needs a recitation of the surah with a pause of 1-15s between two ayat
 * and, at the largest Arabic, an ayah taller than the list: Al-Baqarah.
 */
import { devices, type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const SURAH = Number(process.env.PHONE_BACK_SURAH ?? 2);
type Ayah = { ayah: number; startSeconds: number; endSeconds: number };

let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(52)} ${detail}`);
}

/** The first ayah followed by a pause of 1-15s: long enough to sit in, short of a break Skip breaks jumps. */
const pauseAfter = (ayat: Ayah[]) =>
  ayat.findIndex((a, i) => i > 2 && ayat[i + 1] && ayat[i + 1].startSeconds - a.endSeconds >= 1 && ayat[i + 1].startSeconds - a.endSeconds < 15);

async function open(page: Page): Promise<Ayah[]> {
  await page.goto(`${BASE}/surah/${SURAH}`);
  const labels = await page.locator('button[aria-label^="Play "]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));
  for (const label of labels) {
    const button = page.locator(`button[aria-label="${label}"]`);
    if ((await button.count()) !== 1) continue;
    const answer = page.waitForResponse((r) => /\/api\/tracks\/[^/]+\/ayat/.test(r.url()), { timeout: 15_000 }).catch(() => null);
    await button.tap();
    const res = await answer;
    const ayat: Ayah[] = (res?.ok() ? (await res.json().catch(() => null))?.ayat : null) ?? [];
    if (ayat.length < 10 || pauseAfter(ayat) < 0) continue;
    await page.waitForFunction(() => {
      const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
      return a && !a.paused && a.currentTime > 0.2;
    }, null, { timeout: 30_000 });
    await page.evaluate(() => { document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.muted = true; });
    await page.locator('button[aria-label="Open now playing"]').tap();
    await page.getByText("Follow along", { exact: true }).tap();
    await page.locator("[data-ayah]").first().waitFor();
    await page.waitForTimeout(800);
    return ayat;
  }
  throw new Error(`No recitation of surah ${SURAH} has a 1-15s pause between ayat; set PHONE_BACK_SURAH.`);
}

const audio = (page: Page, fn: "seek" | "play" | "pause", t = 0) =>
  page.evaluate(([fn, t]) => {
    const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
    if (fn === "seek") a.currentTime = t as number;
    if (fn === "play") void a.play();
    if (fn === "pause") a.pause();
  }, [fn, t] as const);

const scrollBy = (page: Page, dy: number) =>
  page.evaluate((dy) => {
    const l = document.querySelector("[data-ayah]")!.closest<HTMLElement>(".overflow-y-auto")!;
    l.dispatchEvent(new WheelEvent("wheel", { deltaY: dy }));
    l.scrollTop += dy;
  }, dy);

const look = (page: Page) =>
  page.evaluate(() => {
    const list = document.querySelector("[data-ayah]")!.closest<HTMLElement>(".overflow-y-auto")!;
    const pill = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.startsWith("Back to"));
    return { scroll: Math.round(list.scrollTop), pill: pill?.textContent ?? "" };
  });

/**
 * How far ayah `n` is from where the view places a lit ayah, in px: its
 * middle on the list's middle, or for one over 74% of the list's height its
 * top 13% down (TALL_AYAH_SHARE, TALL_AYAH_TOP in components/follow-along.tsx).
 */
const offMiddle = (page: Page, n: number) =>
  page.evaluate((n) => {
    const el = document.querySelector<HTMLElement>(`[data-ayah="${n}"]`)!;
    const box = el.closest<HTMLElement>(".overflow-y-auto")!;
    const list = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (el.offsetHeight > box.clientHeight * 0.74) return Math.round(r.top - list.top - box.clientHeight * 0.13);
    return Math.round(r.top + r.height / 2 - (list.top + list.height / 2));
  }, n);

const pill = (page: Page) => page.locator("button", { hasText: /^Back to/ });

/** Scrolled away by `dy` at `t`, playing or not: the pill names the ayah and brings it back. */
async function awayAndBack(page: Page, ayat: Ayah[], index: number, dy: number, playing: boolean) {
  const entry = ayat[index];
  await audio(page, "seek", entry.startSeconds + 0.3);
  await audio(page, playing ? "play" : "pause");
  await page.waitForTimeout(800);
  await scrollBy(page, dy);
  await page.waitForTimeout(400);
  const how = `${dy > 0 ? "down" : "up"}, ${playing ? "playing" : "paused"}`;
  const seen = (await look(page)).pill;
  const lit = await page.evaluate(() => document.querySelector<HTMLElement>("[data-ayah][data-lit]")?.dataset.ayah);
  check(`scrolled ${how}: the pill names the lit ayah`, seen === `Back to ayah ${lit}`, `"${seen}", ayah ${lit} lit`);
  if (!seen) return;
  await pill(page).tap();
  await page.waitForTimeout(1200);
  const now = await page.evaluate(() => Number(document.querySelector<HTMLElement>("[data-ayah][data-lit]")?.dataset.ayah));
  const off = await offMiddle(page, now);
  check(`scrolled ${how}: the pill brings it to its place`, Math.abs(off) <= 12 && (await pill(page).count()) === 0, `${off}px off`);
  await audio(page, "pause");
}

(async () => {
  const browser = await launchWebKit({ headless: !process.argv.includes("--headed") });
  const context = await browser.newContext({ ...devices["iPhone 15"] });
  await context.addCookies([{ name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE }]);
  // See test-phone.ts: tsx's keepNames helper, which the page lacks.
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  const res = await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  if (res.status() >= 400) throw new Error(`Couldn't sign in through /api/dev/as (${res.status()}) — is this the dev server?`);
  try {
    const ayat = await open(page);
    console.log(`surah ${SURAH}, ${ayat.length} ayat`);

    const mid = Math.min(10, ayat.length - 6);
    await awayAndBack(page, ayat, mid, 1500, true);
    await awayAndBack(page, ayat, mid + 4, -1500, true);
    await awayAndBack(page, ayat, mid, 1500, false);

    const i = pauseAfter(ayat);
    const a = ayat[i];
    const b = ayat[i + 1];

    // Paused between ayat, scrolled away: a way back, to the ayah last recited.
    await audio(page, "seek", a.endSeconds + 0.3);
    await audio(page, "pause");
    await page.waitForTimeout(600);
    await scrollBy(page, 1500);
    await page.waitForTimeout(400);
    const between = await look(page);
    check("between ayat, paused: the pill is there", between.pill === `Back to ayah ${a.ayah}`, `"${between.pill}"`);
    if (between.pill) {
      await pill(page).tap();
      await page.waitForTimeout(1200);
      const off = await offMiddle(page, a.ayah);
      check("between ayat: it brings that ayah to its place", Math.abs(off) <= 12, `${off}px off`);
    }

    // Playing on through the pause, scrolled away to read ahead: the page
    // stays where it was put, and the pill stays, naming the next ayah once lit.
    await audio(page, "seek", a.endSeconds - 2);
    await audio(page, "play");
    await page.waitForTimeout(500);
    await scrollBy(page, 1500);
    await page.waitForTimeout(300);
    const reading = await look(page);
    const pills = new Set<string>();
    let moved = 0;
    const until = Date.now() + (b.startSeconds - a.endSeconds + 3.5) * 1000;
    while (Date.now() < until) {
      const now = await look(page);
      pills.add(now.pill);
      moved = Math.max(moved, Math.abs(now.scroll - reading.scroll));
      await page.waitForTimeout(100);
    }
    const last = (await look(page)).pill;
    await audio(page, "pause");
    console.log(`      ayah ${a.ayah} ends ${a.endSeconds.toFixed(1)}s, ${b.ayah} starts ${b.startSeconds.toFixed(1)}s`);
    check("reading ahead: a pause doesn't hide the pill", !pills.has(""), [...pills].map((p) => `"${p}"`).join(", "));
    check("reading ahead: nor take the page back by itself", moved <= 2, `moved ${moved}px`);
    check("reading ahead: the pill moves on to the next ayah", last === `Back to ayah ${b.ayah}`, `"${last}"`);

    // An ayah taller than the list, paused: the pill puts its top under the
    // fade (13% down), as lighting it does. At the largest Arabic.
    await page.locator('button[aria-label="Text size"]').tap();
    for (let k = 0; k < 6; k++) {
      const plus = page.locator('button[aria-label="Larger text"]');
      if (await plus.isDisabled()) break;
      await plus.tap();
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    const tall = await page.evaluate(() => {
      const list = document.querySelector("[data-ayah]")!.closest<HTMLElement>(".overflow-y-auto")!;
      const el = Array.from(document.querySelectorAll<HTMLElement>("[data-ayah]")).find((e) => e.offsetHeight > list.clientHeight * 0.74);
      return el ? Number(el.dataset.ayah) : null;
    });
    const entry = ayat.find((x) => x.ayah === tall);
    if (!entry) {
      check("an ayah taller than the list to try", false, "none at the largest size; set PHONE_BACK_SURAH");
    } else {
      await audio(page, "seek", entry.startSeconds + 2);
      await page.waitForTimeout(1200);
      await scrollBy(page, -2500);
      await page.waitForTimeout(400);
      const shown = (await pill(page).count()) === 1;
      if (shown) await pill(page).tap();
      await page.waitForTimeout(1200);
      const top = await page.evaluate((n) => {
        const el = document.querySelector<HTMLElement>(`[data-ayah="${n}"]`)!;
        const list = el.closest<HTMLElement>(".overflow-y-auto")!;
        return Math.round(el.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight * 0.13);
      }, entry.ayah);
      check(`a tall ayah (${entry.ayah}), paused: the pill brings it back`, shown && Math.abs(top) <= 12, `${shown ? "" : "no pill; "}its top ${top}px from its place`);
      // Back to the size the phone had.
      await page.locator('button[aria-label="Text size"]').tap();
      for (let k = 0; k < 4; k++) await page.locator('button[aria-label="Smaller text"]').tap();
      await page.keyboard.press("Escape");
    }
  } finally {
    await browser.close();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
