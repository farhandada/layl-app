/**
 * Reducing a recorded prayer to just the surah, joined where it was left off.
 *
 * A Taraweeh recording is a rakah at a time: takbir, Al-Fatihah, aameen, part of
 * the surah, takbir, rukuh, sujood, takbir, Al-Fatihah again, the next part of
 * the surah. Filed under one surah, only those parts are the recording — so what
 * comes out of here is the complement: every stretch between one rakah's portion
 * of the surah and the next one's, plus whatever sits before the first and after
 * the last.
 *
 * Two rules make it safe to run on a tick rather than through a review sheet:
 *
 *  - **Only what sits between portions is cut.** Audio inside a portion stays,
 *    whatever the transcript made of it. That's the standing rule of this
 *    codebase — leaving a takbir in is an annoyance, deleting recitation that
 *    merely transcribed badly is not — and it's why this works off the *keep*
 *    spans and inverts them, rather than listing things to delete.
 *  - **Another surah is never cut**, however thin its label looks. A second surah
 *    is a reason to split the recording (see splitRecording), never to throw one
 *    away — and, measured, a section named as another surah is more often *this*
 *    surah than not. On a 24-minute Al-Baqarah Taraweeh recording two stretches
 *    came back as "Sad 74" (123s) and "Al-Hijr 50" (72s), each a single ayah
 *    over a span far too long to be one, which is exactly the shape of rukuh and
 *    sujood dhikr. Transcribed, both are Al-Baqarah: 2:31-35 and 2:37-39, the
 *    Adam and Iblis passage. That narrative is told in Al-Baqarah, Al-A'raf,
 *    Al-Hijr and Sad in nearly the same words — 2:34 and 38:74 share "إلا إبليس
 *    ... استكبر وكان من الكافرين" almost exactly — so the matcher names one of
 *    the others and a rule keyed on "one ayah, stretched too long" would have
 *    deleted 195 seconds of the recitation being kept. The repetition is a
 *    property of the Qur'an, so this will recur wherever a shared narrative is
 *    recited; treat a lone "other surah" label as a reason to keep audio, never
 *    as evidence there is another surah in the recording.
 *
 * A rakah that restarts an ayah the previous one already reached has the repeat
 * trimmed off its front, so the surah reads once and continues from where it
 * stopped. Where in the audio that repeat ends is read from the transcript's own
 * timestamps — see `ayahStartsAt`.
 *
 * Server-side: it needs the corpus to place an ayah inside a section.
 */
import { arabicWords } from "@/lib/arabic";
import { longestRunIn } from "@/lib/detect-boundaries";
import { findRecitationRuns } from "@/lib/talk-trim";
import type { SurahSection } from "@/lib/detect-boundaries";
import type { TranscriptSegment } from "@/lib/detect-audio";
import { loadBySurah } from "@/lib/quran-corpus";

/** Al-Fatihah, which is never one of the portions being kept. */
const FATIHAH = 1;

/** Matched words a transcript line needs before it's taken to be an ayah. */
const MIN_LINE_RUN = 3;

/**
 * Slack left at a join, in seconds.
 *
 * A section boundary is a transcript timestamp, so it sits a beat inside the
 * silence around it rather than on the word. Cutting exactly on it clips the
 * first syllable of the ayah after; the same reason ABSORB_TOLERANCE_SECONDS
 * exists in track-cleanup.ts.
 */
const JOIN_SLACK_SECONDS = 0.3;

export type SurahOnlyPlan = {
  /** Stretches to take out, as offsets in the untouched recording. */
  excludeRanges: { startSeconds: number; endSeconds: number }[];
  /** The portions being kept, in the order recited — one per rakah. */
  keep: { startSeconds: number; endSeconds: number }[];
  /** Ayat trimmed because a later rakah recited them again. Empty when none. */
  repeated: { ayahStart: number; ayahEnd: number }[];
  /** Other surahs found and deliberately left in place, by name. */
  otherSurahs: string[];
};

/**
 * When, inside `span`, the recitation reaches `ayah`.
 *
 * Used to find where a rakah stops repeating what the last one already recited.
 * Each transcript line is placed against the surah by its longest matched run,
 * and the first line to land on `ayah` or past it is where the new material
 * starts. Returns null when no line does, which is the honest answer for a
 * transcript too poor to place — the caller keeps the whole portion rather than
 * guessing a cut inside recitation.
 */
export function ayahStartsAt(
  segments: TranscriptSegment[],
  span: { startSeconds: number; endSeconds: number },
  surahNumber: number,
  ayah: number,
): number | null {
  const ayat = loadBySurah().get(surahNumber);
  if (!ayat) return null;

  for (const segment of segments) {
    if (segment.startSeconds < span.startSeconds - 1e-6) continue;
    if (segment.endSeconds > span.endSeconds + 1e-6) break;

    const words = arabicWords(segment.text);
    if (words.length === 0) continue;

    let bestAyah = 0;
    let bestRun = 0;
    for (const candidate of ayat) {
      const run = longestRunIn(candidate.words, words);
      if (run > bestRun) {
        bestRun = run;
        bestAyah = candidate.ayah;
      }
    }

    if (bestRun >= MIN_LINE_RUN && bestAyah >= ayah) {
      return segment.startSeconds;
    }
  }

  return null;
}

/** What to take out of a recorded prayer to leave only `surahNumber`. */
export function planSurahOnly({
  segments,
  sections,
  fatihahRanges,
  surahNumber,
  durationSeconds,
}: {
  segments: TranscriptSegment[];
  sections: SurahSection[];
  /**
   * Every Al-Fatihah occurrence, read off the transcript rather than off
   * `sections` — and load-bearing, not a convenience.
   *
   * A section boundary only exists where the matcher lost the thread, so the
   * better the transcription the fewer of them there are. Switching detection
   * to the Qur'an fine-tune merged a 24-minute prayer from five sections into
   * one clean Al-Baqarah 1-53, at which point there were no Fatihah *sections*
   * left to notice and no seams to cut on — the plan came back empty for the
   * exact recording it was built against. findFatihahRecitations still found
   * all three, because it reads the transcript line by line and doesn't depend
   * on segmentation at all (see CLAUDE.md).
   */
  fatihahRanges: { startSeconds: number; endSeconds: number }[];
  surahNumber: number;
  durationSeconds: number;
}): SurahOnlyPlan {
  // Where the recitation actually stops, as opposed to where the file does.
  //
  // The final section carries a null end, meaning "runs to the end of the
  // recording" — which is true of the *section* and false of the recitation. A
  // prayer does not end on its last ayah: it ends on rukuh, sujood, the
  // tashahhud and the salam, and all of that sat inside the kept span. Measured
  // on a 13-minute Isha recording of As-Saffat: the surah closes at 8:32 and
  // the file at 13:01, so "keep only the surah" kept 249 seconds of takbir and
  // the closing salam — a third of what it was asked to remove.
  //
  // Read off the transcript rather than the sections, for the same reason
  // fatihahRanges is: a section boundary only exists where the matcher lost the
  // thread, and here there is no seam at all to find. Null when no run clears
  // the bar, in which case the old behaviour stands rather than a guessed end.
  const runs = findRecitationRuns(segments, surahNumber);
  const recitationEndsAt =
    runs.length > 0 ? runs[runs.length - 1].endSeconds : null;

  const mine = sections
    .filter((s) => s.surahNumber === surahNumber)
    .map((s) => ({
      startSeconds: s.startSeconds,
      // Only the open-ended final section is clamped. A section with a real end
      // was bounded by a seam the matcher found, which is better evidence than
      // a run boundary.
      endSeconds:
        s.endSeconds ??
        (recitationEndsAt !== null
          ? Math.max(s.startSeconds, recitationEndsAt + JOIN_SLACK_SECONDS)
          : durationSeconds),
      ayahStart: s.ayahStart,
      ayahEnd: s.ayahEnd,
    }))
    .filter((s) => s.endSeconds > s.startSeconds)
    .sort((a, b) => a.startSeconds - b.startSeconds);

  // Al-Fatihah is not "another surah left alone" — it is the main thing being
  // taken out, so listing it as surviving the cut would be exactly backwards.
  const otherSurahs = [
    ...new Set(
      sections
        .filter((s) => s.surahNumber !== surahNumber && s.surahNumber !== FATIHAH)
        .map((s) => s.surahName),
    ),
  ];

  // Nothing of the surah was found, so there is nothing to keep and no basis
  // for cutting anything. Refusing beats emptying a recording.
  if (mine.length === 0) {
    return { excludeRanges: [], keep: [], repeated: [], otherSurahs };
  }

  // One portion and no Al-Fatihah anywhere is not a prayer — it's a recitation
  // with some padding around it, and the silence trim already handles that
  // without cutting on a transcript timestamp. Measured on a 1:48 TikTok of
  // Al-Hashr: the last line lands at 1:29 and whisper hallucinates one more at
  // 1:46, so without this the plan offered to cut 16 seconds off the end of an
  // ordinary clip — and, worse, relabelled the tick as "keep only the surah" on
  // a recording that has no rakahs in it to strip.
  //
  // Fatihah *occurrences* rather than Fatihah sections: a rakah is what makes
  // this a prayer, and a rakah opens with Al-Fatihah whether or not the matcher
  // happened to leave a seam there.
  const looksLikePrayer =
    mine.length > 1 ||
    fatihahRanges.length > 0 ||
    sections.some((s) => s.surahNumber === FATIHAH);
  if (!looksLikePrayer) {
    return { excludeRanges: [], keep: merge(mine), repeated: [], otherSurahs };
  }

  const keep: { startSeconds: number; endSeconds: number }[] = [];
  const repeated: { ayahStart: number; ayahEnd: number }[] = [];
  let reached: number | null = null;

  for (const portion of mine) {
    let start = portion.startSeconds;

    // This rakah begins on an ayah the last one already reached, so the
    // recitation is being repeated before it carries on. Trim the repeat, keep
    // the continuation — but only if the transcript can actually say where the
    // join is, since the alternative to a known offset is a cut placed inside
    // recitation.
    if (
      reached !== null &&
      portion.ayahStart !== null &&
      portion.ayahStart <= reached &&
      portion.ayahEnd !== null &&
      portion.ayahEnd > reached
    ) {
      const resumeAt = ayahStartsAt(segments, portion, surahNumber, reached + 1);
      if (resumeAt !== null && resumeAt > start) {
        start = Math.max(start, resumeAt - JOIN_SLACK_SECONDS);
        repeated.push({ ayahStart: portion.ayahStart, ayahEnd: reached });
      }
    }

    if (portion.endSeconds > start) {
      keep.push({ startSeconds: start, endSeconds: portion.endSeconds });
    }
    if (portion.ayahEnd !== null) {
      reached = reached === null ? portion.ayahEnd : Math.max(reached, portion.ayahEnd);
    }
  }

  // Another surah stays exactly as it was — see the note at the top of the file.
  const protectedSpans = sections
    .filter((s) => s.surahNumber !== surahNumber && s.surahNumber !== FATIHAH)
    .map((s) => ({
      startSeconds: s.startSeconds,
      endSeconds: s.endSeconds ?? durationSeconds,
    }));

  // Taken out of the keep spans rather than added to the cuts, because a
  // Fatihah now usually sits *inside* one long portion rather than between two:
  // inverting the keeps is what makes "only the surah" mean it.
  const kept = subtract(merge([...keep, ...protectedSpans]), fatihahRanges);

  return {
    excludeRanges: complement(kept, durationSeconds),
    keep: kept,
    repeated,
    otherSurahs,
  };
}

/** `spans` with every stretch in `cuts` removed, splitting a span in two where
 *  a cut lands inside it. */
function subtract(
  spans: { startSeconds: number; endSeconds: number }[],
  cuts: { startSeconds: number; endSeconds: number }[],
): { startSeconds: number; endSeconds: number }[] {
  let out = spans;

  for (const cut of merge(cuts)) {
    const next: { startSeconds: number; endSeconds: number }[] = [];
    for (const span of out) {
      if (cut.endSeconds <= span.startSeconds || cut.startSeconds >= span.endSeconds) {
        next.push(span);
        continue;
      }
      if (cut.startSeconds > span.startSeconds) {
        next.push({ startSeconds: span.startSeconds, endSeconds: cut.startSeconds });
      }
      if (cut.endSeconds < span.endSeconds) {
        next.push({ startSeconds: cut.endSeconds, endSeconds: span.endSeconds });
      }
    }
    out = next;
  }

  return out.filter((s) => s.endSeconds > s.startSeconds);
}

/** Joins overlapping or touching spans so the complement has no slivers. */
function merge(
  spans: { startSeconds: number; endSeconds: number }[],
): { startSeconds: number; endSeconds: number }[] {
  const sorted = [...spans]
    .filter((s) => s.endSeconds > s.startSeconds)
    .sort((a, b) => a.startSeconds - b.startSeconds);
  const out: { startSeconds: number; endSeconds: number }[] = [];

  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span.startSeconds <= last.endSeconds + 1e-6) {
      last.endSeconds = Math.max(last.endSeconds, span.endSeconds);
      continue;
    }
    out.push({ ...span });
  }

  return out;
}

/**
 * Everything outside the kept spans, which is what actually gets cut.
 *
 * Slivers are dropped: a sub-second hole between two portions is boundary drift
 * between two transcript timestamps, and cutting on it would cost a syllable
 * without removing anything.
 */
function complement(
  kept: { startSeconds: number; endSeconds: number }[],
  durationSeconds: number,
): { startSeconds: number; endSeconds: number }[] {
  const out: { startSeconds: number; endSeconds: number }[] = [];
  let cursor = 0;

  for (const span of kept) {
    if (span.startSeconds - cursor > JOIN_SLACK_SECONDS) {
      out.push({ startSeconds: cursor, endSeconds: span.startSeconds });
    }
    cursor = Math.max(cursor, span.endSeconds);
  }

  if (durationSeconds - cursor > JOIN_SLACK_SECONDS) {
    out.push({ startSeconds: cursor, endSeconds: durationSeconds });
  }

  return out;
}
