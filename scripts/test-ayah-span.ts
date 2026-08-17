/**
 * Covers `ayahSpan` — the ayah range the Add form shows for a recording.
 *
 *   pnpm test:ayah-span
 *
 * Two kinds of case. Most are built from the vendored corpus, so a "perfect
 * transcript" case is objective rather than transcribed: reciting ayat 1–30 of
 * Adh-Dhariyat must report 1–30 and not 1–46. One is a real whisper transcript,
 * embedded verbatim, of the recording that produced MIN_PRESENT_RUN.
 *
 * The bound is **swept** rather than asserted: the table shows what every case
 * answers at each candidate value, so the margin either side of the chosen one
 * is visible instead of taken on trust. Exits non-zero if any case is wrong at
 * the value the app actually uses.
 *
 * The near misses are the point. Two guards pull in opposite directions and a
 * change that helps one usually breaks the other:
 *   - a long ayah whose transcript is fragmentary must still count as recited
 *     (that's the Al-Hashr case, and why an absolute run bound exists at all);
 *   - a phrase shared between neighbouring ayat must not extend the range onto
 *     an ayah that was never recited (that's the "22 alone" case — Al-Hashr 22
 *     and 23 open on the same seven words).
 */
import { arabicWords } from "@/lib/arabic";
import { ayahSpan } from "@/lib/detect-boundaries";
import { loadBySurah } from "@/lib/quran-corpus";

/** What the app uses. Kept here so the sweep can show its neighbours. */
const CHOSEN = 4;
const SWEEP = [2, 3, 4, 5, 6, 8];

type Span = { ayahStart: number | null; ayahEnd: number | null };

/** Perfect recitation of a span, as the corpus writes it. */
function verbatim(surah: number, from: number, to: number): string {
  const ayat = loadBySurah().get(surah)!;
  return ayat
    .filter((a) => a.ayah >= from && a.ayah <= to)
    .map((a) => a.words.join(" "))
    .join(" ");
}

/** Verbatim recitation with every nth word missing, as a lossy transcript. */
function degraded(surah: number, from: number, to: number, dropEvery: number): string {
  return verbatim(surah, from, to)
    .split(" ")
    .filter((_, i) => (i + 1) % dropEvery !== 0)
    .join(" ");
}

/**
 * Al-Hashr 21–24 as whisper actually heard it — base model, mujawwad, 1:48 of
 * TikTok audio. The recitation is unambiguous to a listener and this is what
 * the matcher gets: "الله ايتوا خشعا" for "لله متصدعا", ayah 23's opening run
 * broken across two lines, "الحكين" for "الحكيم". Every ayah of 21–24 is in
 * here; under a fraction-only bar only 22 registered, which is the whole reason
 * this file exists.
 */
const AL_HASHR_WHISPER = [
  "لو أنزلنا هذا القرآن على جبل الله يتوخش عن متصدع من خشية الله",
  "وطلك الهنثان نبنه هان الناس لعنهم يتفكره",
  "هو الله الذي لا إله إلا هو عام الضيب وشهده",
  "هو الرحمن الرحيم",
  "هو الله الذي لا إله إلا هو",
  "المني كل قدو السلام والمؤمن والمهين والعزيز والجباء والمتاكبر",
  "سبحان الله عن ما يشيكون",
  "هو الله الخالب الباريه المصميه للمؤسماء والحسنة",
  "يسبح لمنا في السماوات والام و هو العزيز الحكين",
].join(" ");

type Case = {
  name: string;
  why: string;
  surah: number;
  text: string;
  expect: Span;
};

const cases: Case[] = [
  {
    name: "Al-Hashr, real whisper transcript",
    why: "the reported bug: 21–24 recited, only ayah 22 cleared a fraction-only bar",
    surah: 59,
    text: AL_HASHR_WHISPER,
    expect: { ayahStart: 21, ayahEnd: 24 },
  },
  {
    name: "Al-Hashr 22 alone",
    why: "22 and 23 open on the same seven words — a shared phrase must not extend the range",
    surah: 59,
    text: verbatim(59, 22, 22),
    expect: { ayahStart: 22, ayahEnd: 22 },
  },
  {
    name: "Adh-Dhariyat 1–30",
    why: "the blow-out a looser fraction caused: this came back as 1–46",
    surah: 51,
    text: verbatim(51, 1, 30),
    expect: { ayahStart: 1, ayahEnd: 30 },
  },
  {
    name: "Al-Isra 1–22",
    why: "the other blow-out: this came back as 1–108",
    surah: 17,
    text: verbatim(17, 1, 22),
    expect: { ayahStart: 1, ayahEnd: 22 },
  },
  {
    name: "Qaf, whole surah",
    why: "end to end is a blank range, not 1 to the last ayah",
    surah: 50,
    text: verbatim(50, 1, 45),
    expect: { ayahStart: null, ayahEnd: null },
  },
  {
    name: "Al-Hashr 21–24, every 5th word lost",
    why: "a lossy transcript of a known span must not shrink it (19% of words gone)",
    surah: 59,
    text: degraded(59, 21, 24, 5),
    expect: { ayahStart: 21, ayahEnd: 24 },
  },
  {
    name: "Al-Hashr 21–24, every 3rd word lost",
    why: "the floor, recorded not endorsed: no ayah can show more than 2 consecutive words, so the span isn't knowable and a blank (whole-surah) range comes back — what keeps a recording like this out of the library is the section confidence bar upstream, not this function",
    surah: 59,
    text: degraded(59, 21, 24, 3),
    expect: { ayahStart: null, ayahEnd: null },
  },
  {
    name: "Al-Baqarah 255 alone",
    why: "a single long ayah in isolation stays a single ayah",
    surah: 2,
    text: verbatim(2, 255, 255),
    expect: { ayahStart: 255, ayahEnd: 255 },
  },
  {
    name: "Ar-Rahman 1–13",
    why: "short repetitive ayat, where chance matching is easiest",
    surah: 55,
    text: verbatim(55, 1, 13),
    expect: { ayahStart: 1, ayahEnd: 13 },
  },
];

function show(span: Span): string {
  return span.ayahStart === null ? "whole" : `${span.ayahStart}-${span.ayahEnd}`;
}

function main() {
  console.log(`ayahSpan — MIN_PRESENT_RUN in use: ${CHOSEN}\n`);
  console.log(
    ["case", ...SWEEP.map((n) => `run>=${n}`), "want"]
      .map((h, i) => (i === 0 ? h.padEnd(38) : h.padEnd(9)))
      .join(""),
  );

  let failures = 0;

  for (const c of cases) {
    const words = arabicWords(c.text);
    const results = SWEEP.map((n) => ayahSpan(words, c.surah, n));
    const want = show(c.expect);
    const got = show(results[SWEEP.indexOf(CHOSEN)]);
    const ok = got === want;
    if (!ok) failures++;

    console.log(
      [
        c.name.slice(0, 36).padEnd(38),
        ...results.map((r, i) => {
          const cell = show(r);
          return (SWEEP[i] === CHOSEN ? (cell === want ? `[${cell}]` : `!${cell}!`) : cell).padEnd(9);
        }),
        want,
        ok ? "" : "  <-- WRONG",
      ].join(""),
    );
    console.log(`  ${c.why}`);
  }

  console.log(
    failures === 0
      ? `\nall ${cases.length} cases correct at MIN_PRESENT_RUN=${CHOSEN}`
      : `\n${failures} of ${cases.length} wrong at MIN_PRESENT_RUN=${CHOSEN}`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main();
