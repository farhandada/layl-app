/**
 * Covers `planSurahOnly` — what the "keep only the surah" tick takes out.
 *
 *   pnpm test:surah-only
 *
 * The recordings are synthetic and built from the vendored corpus, which is the
 * point: a real Taraweeh recording can tell you the cuts *look* right, but only
 * a fabricated one lets the answer be stated in advance to the second. Each case
 * lays out a prayer as (start, end, what) and asserts the exact ranges cut.
 *
 * What a change here can quietly break is the same thing the cleanup sheet's
 * defaults can: this applies on a tick with no review step, so a cut in the
 * wrong place deletes recitation nobody agreed to lose. The cases that matter
 * most are therefore the ones where it must *not* cut — an unplaceable join, a
 * second surah, a straight single-surah recording with no prayer around it.
 */
import type { TranscriptSegment } from "@/lib/detect-audio";
import type { SurahSection } from "@/lib/detect-boundaries";
import { planSurahOnly } from "@/lib/surah-only";
import { loadBySurah } from "@/lib/quran-corpus";

const SURAH = 59; // Al-Hashr, 24 ayat
const FATIHAH = 1;

/** One transcript line per ayah, laid end to end across `from`–`to` seconds. */
function ayatSegments(
  surah: number,
  ayahFrom: number,
  ayahTo: number,
  from: number,
  to: number,
): TranscriptSegment[] {
  const ayat = loadBySurah()
    .get(surah)!
    .filter((a) => a.ayah >= ayahFrom && a.ayah <= ayahTo);
  const each = (to - from) / ayat.length;
  return ayat.map((a, i) => ({
    startSeconds: from + i * each,
    endSeconds: from + (i + 1) * each,
    text: a.words.join(" "),
  }));
}

/** A stretch of speech the corpus won't place — takbir, dhikr, someone coughing. */
function noise(from: number, to: number): TranscriptSegment[] {
  return [{ startSeconds: from, endSeconds: to, text: "الله أكبر سمع الله لمن حمده" }];
}

function section(
  surahNumber: number,
  startSeconds: number,
  endSeconds: number | null,
  ayahStart: number | null,
  ayahEnd: number | null,
): SurahSection {
  return {
    surahNumber,
    surahName: surahNumber === FATIHAH ? "Al-Fatihah" : "Al-Hashr",
    startSeconds,
    endSeconds,
    ayahStart,
    ayahEnd,
    confidence: 0.9,
  };
}

const show = (r: { startSeconds: number; endSeconds: number }[]) =>
  r.length === 0 ? "(nothing)" : r.map((x) => `${x.startSeconds.toFixed(1)}-${x.endSeconds.toFixed(1)}`).join(" ");

/** The Fatihah spans a transcript-reading pass would find, for cases whose
 *  Fatihah does show up as its own section. */
function fatihahFrom(sections: SurahSection[]) {
  return sections
    .filter((s) => s.surahNumber === FATIHAH)
    .map((s) => ({ startSeconds: s.startSeconds, endSeconds: s.endSeconds ?? 0 }));
}

type Case = {
  name: string;
  why: string;
  /** Set where the Fatihah is not also a section — see planSurahOnly. */
  fatihahRanges?: { startSeconds: number; endSeconds: number }[];
  segments: TranscriptSegment[];
  sections: SurahSection[];
  durationSeconds: number;
  expectExclude: string;
  expectRepeated?: string;
};

// ---- Case 1: an ordinary two-rakah prayer, no overlap ---------------------
// 0–10 takbir+dua, 10–40 Fatihah, 40–100 ayat 1–6, 100–140 rukuh/sujood,
// 140–170 Fatihah, 170–230 ayat 7–12, 230–240 tashahhud.
const twoRakahs: Case = {
  name: "two rakahs, no repeat",
  why: "the plain case: everything but the two surah portions goes, including the trailing tashahhud",
  segments: [
    ...noise(0, 10),
    ...ayatSegments(FATIHAH, 1, 7, 10, 40),
    ...ayatSegments(SURAH, 1, 6, 40, 100),
    ...noise(100, 140),
    ...ayatSegments(FATIHAH, 1, 7, 140, 170),
    ...ayatSegments(SURAH, 7, 12, 170, 230),
    ...noise(230, 240),
  ],
  sections: [
    section(FATIHAH, 10, 40, null, null),
    section(SURAH, 40, 100, 1, 6),
    section(FATIHAH, 140, 170, null, null),
    section(SURAH, 170, 230, 7, 12),
  ],
  durationSeconds: 240,
  expectExclude: "0.0-40.0 100.0-170.0 230.0-240.0",
};

// ---- Case 2: rakah 2 restarts on an ayah rakah 1 already reached ----------
// Rakah 1 reads 1–6. Rakah 2 reads 5–12, so 5 and 6 are recited twice; the
// repeat is 170–200 and ayah 7 starts at 200.
const overlapping: Case = {
  name: "rakah 2 repeats ayat 5–6",
  why: "the repeat is cut and the continuation kept, so the surah reads once — the answer to 'keep it once'",
  segments: [
    ...noise(0, 10),
    ...ayatSegments(FATIHAH, 1, 7, 10, 40),
    ...ayatSegments(SURAH, 1, 6, 40, 100),
    ...noise(100, 140),
    ...ayatSegments(FATIHAH, 1, 7, 140, 170),
    ...ayatSegments(SURAH, 5, 12, 170, 250),
  ],
  sections: [
    section(FATIHAH, 10, 40, null, null),
    section(SURAH, 40, 100, 1, 6),
    section(FATIHAH, 140, 170, null, null),
    section(SURAH, 170, 250, 5, 12),
  ],
  durationSeconds: 250,
  // Eight ayat over 170–250 is 10s each, so 5 and 6 occupy 170–190 and ayah 7
  // starts at 190; the join keeps 0.3s of slack in front of it.
  expectExclude: "0.0-40.0 100.0-189.7",
  expectRepeated: "5-6",
};

// ---- Case 3: a straight recitation, no prayer around it ------------------
const straight: Case = {
  name: "single-surah recording",
  why: "nothing to take out — the tick must be a no-op rather than trimming the edges of a normal recitation",
  segments: ayatSegments(SURAH, 1, 24, 0, 300),
  sections: [section(SURAH, 0, null, null, null)],
  durationSeconds: 300,
  expectExclude: "(nothing)",
};

// ---- Case 4: another surah in the recording ------------------------------
const withOtherSurah: Case = {
  name: "another surah present",
  why: "a second surah is a reason to split, never to delete: its span must survive the cut",
  segments: [
    ...ayatSegments(FATIHAH, 1, 7, 0, 30),
    ...ayatSegments(SURAH, 1, 6, 30, 90),
    ...noise(90, 100),
    ...ayatSegments(2, 255, 255, 100, 160),
  ],
  sections: [
    section(FATIHAH, 0, 30, null, null),
    section(SURAH, 30, 90, 1, 6),
    { ...section(2, 100, 160, 255, 255), surahName: "Al-Baqarah" },
  ],
  durationSeconds: 160,
  expectExclude: "0.0-30.0 90.0-100.0",
};

// ---- Case 5: the surah was never identified ------------------------------
const noSurahFound: Case = {
  name: "surah not found in the audio",
  why: "refusing beats emptying: with no portion to keep, the complement would be the whole recording",
  segments: [...noise(0, 60)],
  sections: [section(FATIHAH, 0, 30, null, null)],
  durationSeconds: 60,
  expectExclude: "(nothing)",
};

// ---- Case 6: overlap the transcript can't place --------------------------
const unplaceableJoin: Case = {
  name: "repeat with an unreadable transcript",
  why: "no line can be placed, so the join is unknown and the whole portion is kept rather than cut at a guess",
  segments: [
    ...ayatSegments(SURAH, 1, 6, 0, 60),
    ...noise(60, 100),
    ...noise(100, 160),
  ],
  sections: [
    section(SURAH, 0, 60, 1, 6),
    section(SURAH, 100, 160, 5, 12),
  ],
  durationSeconds: 160,
  expectExclude: "60.0-100.0",
};

// ---- Case 7: a clip whose transcript stops before the audio does ---------
// The real shape of the Al-Hashr TikTok: the last placeable line lands at
// 89.8s of a 105.8s transcript, with a whisper hallucination past the end.
const clipWithTail: Case = {
  name: "clip with a silent tail",
  why: "one portion and no Fatihah is not a prayer: cutting the tail here would take 16s off an ordinary clip and mislabel the tick",
  segments: [
    ...ayatSegments(SURAH, 21, 24, 0, 89.8),
    { startSeconds: 104, endSeconds: 105.8, text: "مرحبا" },
  ],
  sections: [section(SURAH, 0, 89.8, 21, 24)],
  durationSeconds: 105.8,
  expectExclude: "(nothing)",
};

// ---- Case 8: one merged portion, Fatihahs only in the transcript ---------
// What a good transcription actually produces: the matcher never loses the
// thread, so the whole prayer is one Al-Baqarah section and there are no
// Fatihah sections at all. The three Fatihahs are still found by reading the
// transcript, and they are the only thing that says this is a prayer.
const mergedPortion: Case = {
  name: "one section, Fatihahs found in the transcript",
  why: "the regression the Qur'an fine-tune caused: better transcription erases the seams, so a plan keyed on Fatihah *sections* cut nothing at all",
  segments: [
    ...ayatSegments(FATIHAH, 1, 7, 0, 30),
    ...ayatSegments(SURAH, 1, 8, 30, 120),
    ...ayatSegments(FATIHAH, 1, 7, 120, 150),
    ...ayatSegments(SURAH, 9, 16, 150, 240),
  ],
  sections: [section(SURAH, 0, 240, 1, 16)],
  fatihahRanges: [
    { startSeconds: 0, endSeconds: 30 },
    { startSeconds: 120, endSeconds: 150 },
  ],
  durationSeconds: 240,
  expectExclude: "0.0-30.0 120.0-150.0",
};

const cases = [
  twoRakahs,
  overlapping,
  straight,
  withOtherSurah,
  noSurahFound,
  unplaceableJoin,
  clipWithTail,
  mergedPortion,
];

function main() {
  let failures = 0;

  for (const c of cases) {
    const plan = planSurahOnly({
      segments: c.segments,
      sections: c.sections,
      // What findFatihahRecitations would return for this recording: it reads
      // the transcript rather than the sections, so the cases state it rather
      // than deriving it from the section list.
      fatihahRanges: c.fatihahRanges ?? fatihahFrom(c.sections),
      surahNumber: SURAH,
      durationSeconds: c.durationSeconds,
    });

    const gotExclude = show(plan.excludeRanges);
    const gotRepeated =
      plan.repeated.map((r) => `${r.ayahStart}-${r.ayahEnd}`).join(",") || "";
    const wantRepeated = c.expectRepeated ?? "";

    const ok = gotExclude === c.expectExclude && gotRepeated === wantRepeated;
    if (!ok) failures++;

    console.log(`${ok ? "ok  " : "FAIL"}  ${c.name}`);
    console.log(`        ${c.why}`);
    console.log(`        cut:  ${gotExclude}`);
    if (!ok) console.log(`        want: ${c.expectExclude}`);
    if (wantRepeated || gotRepeated) {
      console.log(`        repeated ayat: ${gotRepeated || "(none)"}${ok ? "" : ` — want ${wantRepeated || "(none)"}`}`);
    }
    console.log(`        keeps: ${show(plan.keep)}`);
  }

  console.log(failures === 0 ? `\nall ${cases.length} passed` : `\n${failures} failed`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
