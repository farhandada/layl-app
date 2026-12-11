/**
 * Discover's page fills even where most recordings hold no passage
 * (lib/clip-feed.ts, `noPassage`, `MAX_DRAWS`). Since a passage is whole
 * sections of the Qur'an, a recording whose every section runs past two
 * minutes holds none, and a reciter can have forty recordings and two
 * passages. Drawn once and blind, the Following page of such a reciter came
 * back short, and with those two seen it came back empty.
 *
 *   pnpm test:clip-feed-fill      (dev server running, local database only)
 *
 * Makes a throwaway reciter with forty recordings (sourceUrl
 * https://example.test/…), follows them as the dev tester, and deletes all
 * of it after.
 */
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { AYAH_TIMELINE_VERSION } from "../lib/ayah-timeline";
import { ayahOwnText, loadBySurah } from "../lib/quran-corpus";
import { WORDS_VERSION } from "../lib/word-light";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const NAME = "Zz Clip Feed Fill Test";
let failed = 0;
const check = (label: string, ok: boolean, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(58)} ${detail}`);
};

/**
 * Discover offers only passages lit word by word all the way (Dec 11 2026),
 * so each ayah gets as many evenly spaced word starts as the slide shows
 * words, for the first `lit` ayat (all by default; 0 = none measured).
 */
const wordsOf = (surahNumber: number, ayah: number) => {
  const a = loadBySurah().get(surahNumber)!.find((x) => x.ayah === ayah)!;
  return ayahOwnText(surahNumber, ayah, a.text).split(/\s+/).filter(Boolean).length;
};
const timeline = (surahNumber: number, ayat: number, seconds: number, lit = ayat) => ({
  ...(lit > 0
    ? {
        wordsCheck: WORDS_VERSION,
        words: Array.from({ length: lit }, (_, i) => {
          const at = i * (seconds + 0.5);
          const n = wordsOf(surahNumber, i + 1);
          return { ayah: i + 1, at, starts: Array.from({ length: n }, (_, k) => at + (k * seconds) / n) };
        }),
      }
    : {}),
  version: AYAH_TIMELINE_VERSION,
  method: "forced",
  surahNumber,
  firstAyah: 1,
  lastAyah: ayat,
  coverage: 1,
  timings: Array.from({ length: ayat }, (_, i) => ({ ayah: i + 1, startSeconds: i * (seconds + 0.5), endSeconds: i * (seconds + 0.5) + seconds, confidence: 1 })),
});

(async () => {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("Local database only.");
  const res = await fetch(`${BASE}/api/dev/as?role=tester`, { redirect: "manual" });
  const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const tester = await prisma.account.findFirst({ where: { role: "listener", name: "Dev tester" }, select: { id: true } });
  if (!cookie || !tester) throw new Error("No dev tester sign-in; is the dev server running?");

  await prisma.reciter.deleteMany({ where: { name: NAME } });
  const kept = await prisma.reciterFollow.findMany({ where: { accountId: tester.id } });
  const reciter = await prisma.reciter.create({ data: { name: NAME } });
  try {
    await prisma.reciterFollow.deleteMany({ where: { accountId: tester.id } });
    await prisma.reciterFollow.create({ data: { accountId: tester.id, reciterId: reciter.id } });
    const holding: string[] = [];
    const unlitIds: string[] = [];
    for (let i = 0; i < 40; i++) {
      // Two hold a passage (Al-Kawthar whole, one section); thirty-seven
      // hold none (the first five ayat of Al-Mulk, whose section runs to 14);
      // and two are Al-Kawthar whole, never offered: one with no words
      // measured, one with its last ayah not lit.
      const whole = i === 7 || i === 23;
      const unlit = i === 31 || i === 35;
      const t = await prisma.track.create({
        data: {
          reciterId: reciter.id,
          title: whole || unlit ? "Al-Kawthar" : "Al-Mulk",
          audioUrl: `https://example.test/clip-feed-fill/${i}.mp3`,
          sourceUrl: `https://example.test/clip-feed-fill/${i}`,
          durationSeconds: 60,
          surahNumber: whole || unlit ? 108 : 67,
          publishedAt: new Date(Date.now() - 30 * 86_400_000),
          ayahTimings: whole ? timeline(108, 3, 5) : unlit ? timeline(108, 3, 5, i === 31 ? 0 : 2) : timeline(67, 5, 8),
        },
        select: { id: true },
      });
      if (whole) holding.push(t.id);
      if (unlit) unlitIds.push(t.id);
    }
    const page = async (seen: string[] = []) => {
      const r = await fetch(`${BASE}/api/clips?only=following${seen.length ? `&seen=${seen.join(",")}` : ""}`, { headers: { cookie } });
      return ((await r.json()).clips ?? []) as { id: string; ayahFrom: number; ayahTo: number; track: { id: string } }[];
    };
    // With both seen and nothing else to show: they come round again.
    const again = await page(holding);
    check("everything seen: the page starts over, not empty", again.length === 2, `${again.length} passages`);
    let short = 0;
    let unlitShown = 0;
    for (let n = 0; n < 10; n++) {
      const got = await page();
      if (!holding.every((id) => got.some((c) => c.track.id === id))) short++;
      if (got.some((c) => unlitIds.includes(c.track.id))) unlitShown++;
      if (n === 0) check("a passage is the whole section", got.every((c) => c.ayahFrom === 1 && c.ayahTo === 3), got.map((c) => `${c.ayahFrom}-${c.ayahTo}`).join(" "));
    }
    check("2 passages among 40 recordings: both, every time", short === 0, `${short} of 10 pages short`);
    check("a passage not lit word by word all the way is never offered", unlitShown === 0, `on ${unlitShown} of 10 pages`);
  } finally {
    await prisma.reciter.deleteMany({ where: { name: NAME } });
    await prisma.reciterFollow.deleteMany({ where: { accountId: tester.id } });
    if (kept.length) await prisma.reciterFollow.createMany({ data: kept });
    const left = await prisma.track.count({ where: { sourceUrl: { startsWith: "https://example.test/clip-feed-fill/" } } });
    check("the throwaway recordings are gone", left === 0, `${left} left`);
    await prisma.$disconnect();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})();
