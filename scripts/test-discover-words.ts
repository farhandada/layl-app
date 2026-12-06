/**
 * Word by word on Discover, in Playwright's WebKit at iPhone size
 * (components/discover-feed.tsx, lib/word-patch.ts): the word lit is the one
 * being recited, the glow sits on it, it stays on it when a long ayah is
 * shrunk to fit (lib/fit-ayah.ts sets CSS `zoom`), and an ayah with no word
 * times is lit whole with no glow.
 *
 *   pnpm test:discover-words         (dev server running; DISCOVER_WORDS_CLIP,
 *                                     "surah:ayah", in a recitation with word
 *                                     times stored — 55:13 by default: a passage is
 *                                     whole sections, and 55:1-25 is one)
 *
 * Plays muted; times are read off the progress line, never assumed.
 */
import { devices, type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";
import { wordIndexAt } from "../lib/word-light";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const CLIP = process.env.DISCOVER_WORDS_CLIP ?? "55:13";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(62)} ${detail}`);
}

type Ayah = { ayah: number; text: string; startSeconds: number; endSeconds: number; wordStarts?: number[]; wordOrder?: number[] };
type Clip = { id: string; startSeconds: number; endSeconds: number; ayat: Ayah[] };

/** What the first slide shows now: where the recitation is, the lit word, the glow. */
const state = (page: Page) =>
  page.evaluate(() => {
    const s = document.querySelector<HTMLElement>('section[data-index="0"]')!;
    const bar = document.querySelector<HTMLElement>("[data-feed-bar]");
    const lit = s.querySelector<HTMLElement>("[data-lit]");
    const now = s.querySelector<HTMLElement>("[data-now]");
    const pills = Array.from(s.querySelectorAll<HTMLElement>("[data-word-patch] > span"));
    const shown = pills.filter((p) => Number(getComputedStyle(p).opacity) > 0.5);
    const w = now?.getBoundingClientRect();
    // Two glows are up while one leaves and the other arrives: the nearer is the word's.
    const p = w
      ? shown.map((x) => x.getBoundingClientRect()).sort((a, b) => Math.abs(a.left - w.left) - Math.abs(b.left - w.left))[0]
      : undefined;
    return {
      done: bar ? parseFloat(bar.style.width) / 100 : NaN,
      start: Number(s.dataset.start),
      end: Number(s.dataset.end),
      ayah: lit ? Number(lit.dataset.lit) : null,
      word: now ? Number(now.dataset.word) : null,
      shown: shown.length,
      hasWords: !!s.querySelector("[data-words]"),
      mark: s.querySelector("[dir=rtl] > span:last-child")?.textContent ?? "",
      meaningStyle: (() => {
        const m = s.querySelector<HTMLElement>("[data-meaning]");
        return m ? getComputedStyle(m).fontStyle : "";
      })(),
      // How far each edge of the glow is from the same edge of the word.
      off: w && p ? [p.left - w.left, p.right - w.right, p.top - w.top, p.bottom - w.bottom] : null,
      wordWidth: w?.width ?? 0,
    };
  });

(async () => {
  const browser = await launchWebKit();
  const context = await browser.newContext({ ...devices["iPhone 15"] });
  const page = await context.newPage();
  await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });

  let clip: Clip | null = null;
  page.on("response", async (r) => {
    if (clip || !r.url().includes("/api/clips") || r.request().method() !== "GET") return;
    const body = await r.json().catch(() => null);
    if (body?.clips?.[0]) clip = body.clips[0];
  });
  await page.goto(`${BASE}/discover?clip=${encodeURIComponent(CLIP)}`);
  await page.locator('section[data-index="0"] [data-word]').first().waitFor({ timeout: 30_000 });
  const deadline = Date.now() + 15_000;
  while (!clip && Date.now() < deadline) await page.waitForTimeout(100);
  if (!clip) throw new Error("The feed's first page was never seen on the wire.");
  const got: Clip = clip;
  if (!got.ayat.some((a) => a.wordStarts)) {
    throw new Error(`The passage at ${CLIP} has no word times stored here; run pnpm words:measure, or set DISCOVER_WORDS_CLIP.`);
  }

  // The look the owner picked (Dec 4 2026): the mark with its number inside, the meaning in italic serif.
  const still = await state(page);
  check("the ayah ends in the mark with Arabic digits", /^۝[٠-٩]+$/.test(still.mark), JSON.stringify(still.mark));
  check("the meaning is italic", still.meaningStyle === "italic", still.meaningStyle);

  await page.evaluate(() => document.querySelectorAll("audio").forEach((a) => (a.muted = true)));
  await page.locator('section[data-index="0"] [data-feed-tap]').tap({ position: { x: 180, y: 120 } });
  await page.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0.2), null, {
    timeout: 30_000,
  });

  // Twelve seconds, four looks a second: the lit word is the one its start
  // times say, give or take the progress line's own grain and a frame.
  const SLACK = 0.3;
  let looks = 0;
  let right = 0;
  let onWord = 0;
  let withGlow = 0;
  let wholeLooks = 0;
  let wholeClean = 0;
  const wrong: string[] = [];
  let worstOff = 0;
  for (let i = 0; i < 48; i++) {
    await page.waitForTimeout(250);
    const s = await state(page);
    if (!Number.isFinite(s.done) || s.ayah === null) continue;
    const t = s.start + s.done * (s.end - s.start);
    const ayah = got.ayat.find((a) => a.ayah === s.ayah && t >= a.startSeconds - 0.5 && t < a.endSeconds + 0.5);
    if (!ayah) continue;
    if (!ayah.wordStarts) {
      wholeLooks++;
      if (!s.hasWords && s.shown === 0 && s.word === null) wholeClean++;
      continue;
    }
    const wordOf = (k: number) => (k < 0 ? null : ayah.wordOrder ? ayah.wordOrder[k] : k);
    const ok = new Set([wordOf(wordIndexAt(ayah.wordStarts, t - SLACK)), wordOf(wordIndexAt(ayah.wordStarts, t)), wordOf(wordIndexAt(ayah.wordStarts, t + SLACK))]);
    looks++;
    if (ok.has(s.word)) right++;
    else wrong.push(`ayah ${s.ayah} t=${t.toFixed(2)} lit ${s.word} wanted ${[...ok].join("/")}`);
    if (s.word !== null && s.off) {
      withGlow++;
      // A glide takes 200ms (GLIDE_MS): a look that lands inside one is
      // taken again once it is over, while the same word is still lit.
      if (Math.max(Math.abs(s.off[0]), Math.abs(s.off[1])) >= Math.max(14, s.wordWidth * 0.6)) {
        await page.waitForTimeout(230);
        const again = await state(page);
        if (again.word !== s.word || again.ayah !== s.ayah || !again.off) {
          withGlow--;
          continue;
        }
        s.off = again.off;
      }
      // Room around the letters is a few pixels a side (PAD_X_EM, PAD_Y_EM);
      // a glow on another word is a whole word away. Mid-glide is allowed for.
      const far = Math.max(Math.abs(s.off[0]), Math.abs(s.off[1]));
      worstOff = Math.max(worstOff, far);
      if (far < Math.max(14, s.wordWidth * 0.6)) onWord++;
    }
  }
  check("word-timed ayat were seen playing", looks >= 12, `${looks} looks`);
  check("the lit word is the one being recited", looks > 0 && right === looks, wrong.slice(0, 3).join("; ") || `${right}/${looks}`);
  check("the glow is on the lit word", withGlow > 0 && onWord === withGlow, `${onWord}/${withGlow}, worst ${worstOff.toFixed(1)}px`);
  if (wholeLooks) check("an ayah with no word times is lit whole, no glow", wholeClean === wholeLooks, `${wholeClean}/${wholeLooks}`);

  // Shrunk to fit: pause on a lit word, zoom the ayah as fitAyah does, and
  // the glow must still be on the word. Its edges sit the padding away, and
  // the padding shrinks with the text.
  let paused = await state(page);
  for (let i = 0; i < 40 && (paused.word === null || !paused.off); i++) {
    await page.waitForTimeout(200);
    paused = await state(page);
  }
  await page.evaluate(() => document.querySelectorAll("audio").forEach((a) => a.pause()));
  await page.waitForTimeout(400);
  const before = await state(page);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('section[data-index="0"] [data-lit]')!.style.zoom = "0.7";
  });
  await page.waitForTimeout(500);
  const after = await state(page);
  const edges = (o: number[] | null) => (o ? o.map((x) => x.toFixed(1)).join(" ") : "none");
  check("paused on a lit word with its glow", before.word !== null && !!before.off, edges(before.off));
  check(
    "shrunk to 70%, the glow is still on the word",
    !!after.off && after.wordWidth < before.wordWidth * 0.8 && Math.max(...after.off.map(Math.abs)) < 8,
    `before ${edges(before.off)} · after ${edges(after.off)} · word ${before.wordWidth.toFixed(0)}→${after.wordWidth.toFixed(0)}px`,
  );

  await browser.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
