/**
 * Word by word in Follow along, in Playwright's WebKit at iPhone size: the
 * patch sits on the word being recited, glides to the next one along a line,
 * the Words switch turns it off and on and is remembered, and the chip row
 * doesn't move when it does (lib/word-patch.ts, components/follow-along.tsx).
 *
 *   pnpm test:words-phone            (dev server running; WORDS_RECITER's
 *                                     WORDS_SURAH with word times stored)
 *
 * Plays muted at a quarter speed so a frame-by-frame look at the glide is
 * possible; times are read off the element, never assumed.
 */
import { devices, type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";
import { wordIndexAt } from "../lib/word-light";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const SURAH = Number(process.env.WORDS_SURAH ?? 55);
/** Whose recitation of it: one with word times stored. */
const RECITER = (process.env.WORDS_RECITER ?? "Maher").toLowerCase();

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(60)} ${detail}`);
}

type Ayah = { ayah: number; startSeconds: number; wordStarts?: number[]; wordOrder?: number[] };

async function open(page: Page): Promise<Ayah[]> {
  await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  await page.goto(`${BASE}/surah/${SURAH}`);
  // By reciter, once each: the page's own Play carries the first row's
  // label, and a row that starts playing is renamed "Pause …".
  const labels = [
    ...new Set(
      await page.locator('button[aria-label^="Play "]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!)),
    ),
  ].filter((l) => l.toLowerCase().includes(RECITER));
  for (const label of labels) {
    const asked: string[] = [];
    const listen = (r: { url(): string }) => {
      const m = r.url().match(/\/api\/tracks\/([^/]+)\/ayat/);
      if (m) asked.push(m[1]);
    };
    page.on("request", listen);
    await page.locator(`button[aria-label="${label}"]`).first().tap();
    const deadline = Date.now() + 15_000;
    while (!asked.length && Date.now() < deadline) await page.waitForTimeout(200);
    page.off("request", listen);
    if (!asked.length) continue;
    const body = await (await page.request.get(`${BASE}/api/tracks/${asked[asked.length - 1]}/ayat`)).json().catch(() => null);
    const ayat: Ayah[] = body?.ayat ?? [];
    if (!ayat.some((a) => a.wordStarts)) continue;
    await page.waitForFunction(() => {
      const a = document.querySelector("audio");
      return a && !a.paused && a.currentTime > 0.2;
    }, null, { timeout: 30_000 });
    await page.evaluate(() => { document.querySelector("audio")!.muted = true; });
    await page.locator('button[aria-label="Open now playing"]').tap();
    await page.locator("[data-card-focus]").waitFor();
    await page.getByText("Follow along", { exact: true }).tap();
    await page.locator("[data-ayah]").first().waitFor();
    return ayat;
  }
  throw new Error(`No recitation of surah ${SURAH} has word times stored here; run pnpm words:measure first.`);
}

/** The lit word and the visible patch, measured in the page. */
const state = (page: Page) =>
  page.evaluate(() => {
    const a = document.querySelector("audio")!;
    const word = document.querySelector<HTMLElement>("li[data-lit] [data-now]");
    const pills = Array.from(document.querySelectorAll<HTMLElement>("li[role=presentation] > div"));
    const shown = pills.filter((p) => Number(getComputedStyle(p).opacity) > 0.5);
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 };
    };
    return {
      t: a.currentTime,
      ayah: Number(document.querySelector<HTMLElement>("li[data-lit]")?.dataset.ayah ?? -1),
      index: word ? Number(word.dataset.word) : -1,
      word: word ? box(word) : null,
      pills: shown.map(box),
      pillIndex: shown.length === 1 ? pills.indexOf(shown[0]) : -1,
    };
  });

async function seekPlaying(page: Page, t: number, rate: number) {
  await page.evaluate(
    async ([to, r]) => {
      const a = document.querySelector("audio")!;
      a.currentTime = to;
      await new Promise((res) => a.addEventListener("seeked", res, { once: true }));
      a.playbackRate = r;
      if (a.paused) await a.play();
    },
    [t, rate] as const,
  );
}

async function main() {
  const browser = await launchWebKit();
  const context = await browser.newContext({ ...devices["iPhone 15"] });
  // The phone's time zone, as components/time-zone-cookie.tsx sets it.
  await context.addCookies([{ name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE }]);
  await context.addInitScript({ content: "window.__name = (f) => f;" });
  const page = await context.newPage();
  const ayat = await open(page);

  // An ayah of four or more words whose second and third share a line.
  // Said straight through: the going-back ones have their own section.
  const lit = ayat.filter((a) => (a.wordStarts?.length ?? 0) >= 4 && !a.wordOrder);
  let target: Ayah | null = null;
  for (const a of lit) {
    await seekPlaying(page, a.wordStarts![1] + 0.05, 0.25);
    await page.waitForTimeout(250);
    const s = await state(page);
    if (s.ayah !== a.ayah || !s.word) continue;
    const next = await page.evaluate((n) => {
      const el = document.querySelector<HTMLElement>(`li[data-ayah="${n}"] [data-word="2"]`)!.getBoundingClientRect();
      return el.top;
    }, a.ayah);
    if (Math.abs(next - s.word.t) < 4) {
      target = a;
      break;
    }
  }
  if (!target) throw new Error("no ayah with words two and three on one line");
  const starts = target.wordStarts!;

  console.log(`=== ${SURAH}:${target.ayah}, ${starts.length} words ===`);
  // 1. The word lit is the one whose start has passed, and the patch is on it.
  let agree = 0;
  let onIt = 0;
  const samples = 8;
  const misses: string[] = [];
  // Inside this ayah only: past its last word the next one may light.
  const next = ayat.find((a) => a.startSeconds > target!.startSeconds);
  const until = Math.min(starts[starts.length - 1] + 0.3, (next?.startSeconds ?? Infinity) - 0.1);
  for (let k = 0; k < samples; k++) {
    const t = starts[0] + ((until - starts[0]) * (k + 0.5)) / samples;
    // Paused there: playing on, a word starting during the wait would be
    // caught mid-glide, which is right but not what this measures.
    await seekPlaying(page, t, 0.25);
    await page.evaluate(() => document.querySelector("audio")!.pause());
    await page.waitForTimeout(400);
    const s = await state(page);
    if (s.index === wordIndexAt(starts, s.t)) agree++;
    const p = s.pills[0];
    if (s.word && s.pills.length === 1 && Math.abs(p.cx - s.word.cx) < 3 && Math.abs(p.cy - s.word.cy) < 3) onIt++;
    else misses.push(`t=${s.t.toFixed(2)} ayah ${s.ayah} word ${s.index} (want ${wordIndexAt(starts, s.t)}) patches ${s.pills.map((x) => Math.round(x.cx)).join("/")} word at ${Math.round(s.word?.cx ?? -1)}`);
  }
  check("the word lit is the one being recited", agree === samples, `${agree}/${samples}`);
  check("one patch, centred on that word", onIt === samples, `${onIt}/${samples} ${misses.join("; ")}`);

  // 2. Second word to third, same line: the same patch travels, through
  // places between the two (a blink would jump straight there).
  await seekPlaying(page, starts[2] - 0.15, 0.25);
  await page.waitForFunction((at) => document.querySelector("audio")!.currentTime >= at - 0.02, starts[2] - 0.08, { polling: 5 });
  const before = await state(page);
  // Every frame for a second, in the page: a round trip per sample is too
  // slow to see a 200ms glide on a busy Mac.
  const frames = await page.evaluate(
    () =>
      new Promise<{ cx: number; pill: number }[]>((done) => {
        const out: { cx: number; pill: number }[] = [];
        const pills = Array.from(document.querySelectorAll<HTMLElement>("li[role=presentation] > div"));
        const t0 = performance.now();
        const tick = () => {
          const shown = pills.filter((p) => Number(getComputedStyle(p).opacity) > 0.5);
          if (shown.length === 1) {
            const r = shown[0].getBoundingClientRect();
            out.push({ cx: Math.round((r.left + r.right) / 2), pill: pills.indexOf(shown[0]) });
          }
          if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
          else done(out);
        };
        requestAnimationFrame(tick);
      }),
  );
  const path = frames.map((f) => f.cx);
  const pills = frames.map((f) => f.pill);
  const after = await state(page);
  const from = before.word?.cx ?? 0;
  const to = after.word?.cx ?? 0;
  const between = path.filter((x) => (x - from) * (x - to) < 0 && Math.abs(x - from) > 2 && Math.abs(x - to) > 2);
  check("the patch glides to the next word along a line", between.length >= 2, `${Math.round(from)} → ${Math.round(to)} through ${between.join(",")}`);
  check("…as the same patch, not a second one", new Set(pills).size === 1, `patches ${[...new Set(pills)].join(",")}`);

  // 2b. Last word of a line to the first of the next, in one ayah: the two
  // patches cross (owner's pick, Dec 3 2026), the new one fading in while
  // the old fades out. Off-then-on, the new one was at full at once.
  const wrap = await page.evaluate((list) => {
    for (const a of list) {
      const words = Array.from(document.querySelectorAll<HTMLElement>(`li[data-ayah="${a.ayah}"] [data-word]`));
      if (words.length !== a.wordStarts.length) continue;
      for (let k = 0; k + 1 < words.length; k++)
        if (words[k + 1].getBoundingClientRect().top - words[k].getBoundingClientRect().top > 10) return { ayah: a.ayah, k };
    }
    return null;
  }, lit.map((a) => ({ ayah: a.ayah, wordStarts: a.wordStarts! })));
  if (!wrap) throw new Error("no ayah with words running onto a second line");
  const wrapStarts = ayat.find((a) => a.ayah === wrap.ayah && a.wordStarts)!.wordStarts!;
  await seekPlaying(page, wrapStarts[wrap.k] + 0.05, 0.25);
  await page.waitForFunction((at) => document.querySelector("audio")!.currentTime >= at, wrapStarts[wrap.k + 1] - 0.08, { polling: 5, timeout: 30_000 });
  const crossing = await page.evaluate(
    (k) =>
      new Promise<number>((done) => {
        let both = 0;
        const pills = Array.from(document.querySelectorAll<HTMLElement>("li[role=presentation] > div"));
        const t0 = performance.now();
        const tick = () => {
          const o = pills.map((p) => Number(getComputedStyle(p).opacity));
          if (o.every((x) => x > 0.05 && x < 0.95)) both++;
          if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
          else done(both);
        };
        requestAnimationFrame(tick);
        void k;
      }),
    wrap.k,
  );
  check("onto the next line, the two patches crossfade", crossing >= 2, `${crossing} frame(s) with both part-lit, ${SURAH}:${wrap.ayah} word ${wrap.k}→${wrap.k + 1}`);

  // 3. The switch: off hides it, on brings it back, and it is remembered.
  const chips = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("footer .grid > button")).map((b) => {
        const r = b.getBoundingClientRect();
        return `${Math.round(r.left)}:${Math.round(r.width)}`;
      }),
    );
  const placed = await chips();
  // Three chips share the row now: each still a thumb's size, and no label
  // cut short ("Repeat ayah" came out "Repeat …" before it was shortened).
  const row = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("footer .grid > button")).map((b) => {
      const label = b.querySelector<HTMLElement>("span") ?? b;
      return { h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width, cut: label.scrollWidth > label.clientWidth + 1, text: b.textContent?.trim() };
    }),
  );
  check("three chips, none under 44pt", row.length === 3 && row.every((c) => c.h >= 44 && c.w >= 44), row.map((c) => `${c.text} ${Math.round(c.w)}×${Math.round(c.h)}`).join(", "));
  check("…and no label cut short", row.every((c) => !c.cut), row.filter((c) => c.cut).map((c) => c.text).join(", "));
  // The narrowest iPhone a tester has (375pt: SE, mini): "Word by word"
  // still whole (owner's name for it, Dec 4 2026; the row shares out by
  // fixed parts so it gets the most).
  const wide = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: wide.height });
  await page.waitForTimeout(300);
  const narrow = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("footer .grid > button")).map((b) => {
      const label = b.querySelector<HTMLElement>("span") ?? b;
      return { cut: label.scrollWidth > label.clientWidth + 1, text: b.textContent?.trim() };
    }),
  );
  await page.setViewportSize(wide);
  await page.waitForTimeout(300);
  check("…nor on a 375pt phone", narrow.every((c) => !c.cut), narrow.filter((c) => c.cut).map((c) => c.text).join(", "));
  await page.locator('button[aria-label="Stop lighting each word"]').tap();
  await page.waitForTimeout(400);
  const off = await state(page);
  check("Words off: no patch", off.pills.length === 0, `${off.pills.length} shown`);
  check("…and the chips don't move", JSON.stringify(await chips()) === JSON.stringify(placed), JSON.stringify(placed));
  const kept = await page.evaluate(() => localStorage.getItem("layl:word-light"));
  check("…remembered on this phone", kept === "0", String(kept));
  // Back inside a word before switching on, so there is a word to light.
  await seekPlaying(page, starts[1] + 0.05, 0.25);
  await page.waitForTimeout(300);
  await page.locator('button[aria-label="Light each word"]').tap();
  await page.waitForTimeout(400);
  const on = await state(page);
  check("Words on: the patch is back on the word", on.pills.length === 1 && on.index >= 0, `t=${on.t.toFixed(2)} ayah ${on.ayah}, ${on.pills.length} shown, word ${on.index}`);

  // 3b. A reciter going back inside the ayah (lib/word-light.ts, `order`):
  // the light goes back to the word said again, placed there (a fade, like
  // a seek), never glided backwards across the line.
  const back = ayat.find((a) => a.wordOrder && a.wordStarts);
  if (!back) {
    check("an ayah where the reciter goes back (55:33 locally: pnpm words:measure)", false, "none served");
  } else {
    const order = back.wordOrder!;
    const bs = back.wordStarts!;
    const j = order.findIndex((k, i) => i > 0 && k <= order[i - 1]);
    console.log(`=== ${SURAH}:${back.ayah}: word ${order[j - 1]} back to word ${order[j]} at ${bs[j].toFixed(2)}s ===`);
    await seekPlaying(page, bs[j] - 0.25, 0.25);
    await page.evaluate(() => document.querySelector("audio")!.pause());
    await page.waitForTimeout(400);
    const pre = await state(page);
    check("before going back: the word it got to", pre.ayah === back.ayah && pre.index === order[j - 1], `word ${pre.index}, want ${order[j - 1]}`);
    await seekPlaying(page, bs[j] - 0.1, 0.25);
    await page.waitForFunction((at) => document.querySelector("audio")!.currentTime >= at, bs[j] + 0.02, { polling: 5, timeout: 30_000 });
    // Every frame for 600ms: a glide would pass through places between.
    const run = await page.evaluate(
      () =>
        new Promise<{ cx: number; pill: number }[]>((done) => {
          const out: { cx: number; pill: number }[] = [];
          const pills = Array.from(document.querySelectorAll<HTMLElement>("li[role=presentation] > div"));
          const t0 = performance.now();
          const tick = () => {
            for (const p of pills)
              if (Number(getComputedStyle(p).opacity) > 0.5) {
                const r = p.getBoundingClientRect();
                out.push({ cx: Math.round((r.left + r.right) / 2), pill: pills.indexOf(p) });
              }
            if (performance.now() - t0 < 600) requestAnimationFrame(tick);
            else done(out);
          };
          requestAnimationFrame(tick);
        }),
    );
    // Read paused at a time past the jump, as section 1 reads: paused right
    // after playing, WebKit's clock steps back a tenth of a second or so.
    await seekPlaying(page, bs[j] + 0.08, 0.25);
    await page.evaluate(() => document.querySelector("audio")!.pause());
    await page.waitForTimeout(400);
    const post = await state(page);
    check("going back: the word said again is lit", post.ayah === back.ayah && post.index === order[j], `t=${post.t.toFixed(2)} word ${post.index}, want ${order[j]} (starts ${bs.slice(j - 1, j + 2).join(", ")})`);
    const p0 = post.pills[0];
    check("…with the patch on it", post.word !== null && post.pills.length === 1 && Math.abs(p0.cx - post.word.cx) < 3);
    const from = pre.word?.cx ?? 0;
    const to = post.word?.cx ?? 0;
    const mid = run.filter((f) => (f.cx - from) * (f.cx - to) < 0 && Math.abs(f.cx - from) > 2 && Math.abs(f.cx - to) > 2);
    check("…placed there, not glided back across the line", mid.length === 0, `${Math.round(from)} → ${Math.round(to)} through ${mid.map((f) => f.cx).join(",")}`);
  }

  // 4. Nothing lit word by word where the ayah has no words.
  const whole = ayat.find((a) => !a.wordStarts && a.ayah > 0);
  if (whole) {
    await seekPlaying(page, whole.startSeconds + 0.5, 0.25);
    await page.waitForTimeout(400);
    const s = await state(page);
    check("an ayah without word times lights whole", s.ayah === whole.ayah && s.pills.length === 0 && s.index === -1, `ayah ${s.ayah}, ${s.pills.length} patch(es)`);
  }

  // 5. An ayah lit in part (lib/word-light.ts; the owner, Dec 14 2026): the
  // words not proven light together, the light on all of them, then word by
  // word carries on. No such row need be stored here: the ayat are served
  // to a second page with every long ayah's middle words made one group.
  {
    // Its own phone: a second page of the first finds the recitation
    // already begun and its ayat never asked for again.
    await page.close();
    const context2 = await browser.newContext({ ...devices["iPhone 15"] });
    await context2.addCookies([{ name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE }]);
    await context2.addInitScript({ content: "window.__name = (f) => f;" });
    const page2 = await context2.newPage();
    await page2.route("**/api/tracks/*/ayat", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      for (const a of body.ayat ?? []) {
        const n = a.wordStarts?.length ?? 0;
        if (n < 6 || a.wordOrder) continue;
        a.groupStarts = [a.wordStarts[0], a.wordStarts[1], a.wordStarts[n - 2], a.wordStarts[n - 1]];
        a.groupFirst = [0, 1, n - 2, n - 1];
        delete a.wordStarts;
      }
      await route.fulfill({ response: res, json: body });
    });
    const served = await open(page2);
    const look = () =>
      page2.evaluate(() => {
        const now = Array.from(document.querySelectorAll<HTMLElement>("li[data-lit] [data-now]"));
        const pills = Array.from(document.querySelectorAll<HTMLElement>("li[role=presentation] > div")).filter(
          (p) => Number(getComputedStyle(p).opacity) > 0.5,
        );
        const box = (el: Element) => {
          const r = el.getBoundingClientRect();
          return { l: r.left, r: r.right, t: r.top, b: r.bottom };
        };
        return {
          ayah: Number(document.querySelector<HTMLElement>("li[data-lit]")?.dataset.ayah ?? -1),
          words: now.map((w) => ({ i: Number(w.dataset.word), ...box(w) })),
          pills: pills.map(box),
        };
      });
    // Every lit word under a patch, and as many patches as lines of them.
    const covered = (s: Awaited<ReturnType<typeof look>>) => {
      const lines = new Set(s.words.map((w) => Math.round(w.t / 8)));
      const under = s.words.every((w) => s.pills.some((p) => p.l <= w.l + 1 && p.r >= w.r - 1 && p.t <= w.t + 1 && p.b >= w.b - 1));
      return { under, lines: lines.size };
    };
    const long = served.filter((a) => (a.wordStarts?.length ?? 0) >= 6 && !a.wordOrder);
    let oneLine = false;
    let wrapped = false;
    for (const a of long) {
      if (oneLine && wrapped) break;
      const w = a.wordStarts!;
      const n = w.length;
      // In the middle of the group's stretch, and still for long enough to settle.
      if (w[n - 2] - w[1] < 0.8) continue;
      await seekPlaying(page2, (w[1] + w[n - 2]) / 2, 0.25);
      await page2.waitForTimeout(450);
      const s = await look();
      if (s.ayah !== a.ayah) continue;
      const c = covered(s);
      // WORDS_SHOT=<folder>: a picture of each group, to look at.
      if (process.env.WORDS_SHOT) await page2.screenshot({ path: `${process.env.WORDS_SHOT}/group-${a.ayah}-${c.lines}.png` });
      const want = Array.from({ length: n - 3 }, (_, k) => k + 1).join(",");
      const is = s.words.map((x) => x.i).join(",");
      if (c.lines === 1 && !oneLine) {
        oneLine = true;
        check("a group on one line: its words lit together", is === want, `${SURAH}:${a.ayah} words ${is}`);
        check("…under one patch", c.under && s.pills.length === 1, `${s.pills.length} patch(es)`);
      } else if (c.lines > 1 && !wrapped) {
        wrapped = true;
        check("a group over two lines: its words lit together", is === want, `${SURAH}:${a.ayah} words ${is}`);
        check("…a patch on each line", c.under && s.pills.length === c.lines, `${s.pills.length} patch(es), ${c.lines} line(s)`);
        // On to the word after the group: one word, one patch.
        await seekPlaying(page2, w[n - 2] + 0.05, 0.25);
        await page2.waitForTimeout(500);
        const after = await look();
        check("then word by word carries on: one word, one patch", after.words.length === 1 && after.words[0].i === n - 2 && after.pills.length === 1, `words ${after.words.map((x) => x.i).join(",")}, ${after.pills.length} patch(es)`);
      }
    }
    check("a group on one line and one over two were both seen", oneLine && wrapped, `one line ${oneLine}, wrapped ${wrapped}`);
    await page2.close();
  }

  await browser.close();
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
