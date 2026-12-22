import "server-only";
import { isNoOp, keepRanges, parseEditMap, toEditedTime } from "@/lib/edit-map";
import type { AyahTimeline, TimelineBreak } from "@/lib/ayah-timeline";
import { clearOfAyat } from "@/lib/gap-skip";
import { withPasses } from "@/lib/missed-passes";
import { ayahOwnText, basmalaText, loadBySurah } from "@/lib/quran-corpus";
import { translationOf } from "@/lib/translation";
import { groupsFor, leadWordStarts, startsInEditedTime, wordsFor } from "@/lib/word-light";

export type TimedAyah = {
  ayah: number;
  text: string;
  translation: ReturnType<typeof translationOf>;
  startSeconds: number;
  endSeconds: number;
  confidence: number;
  /**
   * When each word starts, one per word of `text` split on whitespace, in
   * the same time as the ayah. Only where the words measured cleanly
   * (lib/word-light.ts); absent, the ayah lights whole.
   */
  wordStarts?: number[];
  /**
   * Which word each of `wordStarts` lights, where the reciter went back
   * inside the ayah (lib/word-light.ts); absent, start i lights word i.
   */
  wordOrder?: number[];
  /**
   * An ayah lit word by word in part (lib/word-light.ts): `groupStarts[i]`
   * lights the words from `groupFirst[i]` up to the one before
   * `groupFirst[i + 1]`. Never beside `wordStarts`, which stays "every
   * word proven" (Discover offers only those).
   */
  groupStarts?: number[];
  groupFirst?: number[];
};

/**
 * A stored timeline as the phone plays it: each ayah's words joined on from
 * the corpus, its times moved into **edited** time, and what an edit cut
 * dropped. The one place that conversion is made, for follow-along
 * (app/api/tracks/[id]/ayat) and for Discover's clips (lib/clip-feed.ts) —
 * a clip's edges and the highlight inside it have to be the same numbers.
 */
export function timedAyat(
  timeline: AyahTimeline,
  track: { editMap: unknown; durationSeconds: number },
): TimedAyah[] {
  // The ayah's own words. The corpus runs the Basmala into ayah 1 of every
  // surah but Al-Fatihah and At-Tawbah, which is how the text is printed, not
  // a claim that it belongs to the ayah — and reading along, it shows up as a
  // first line that is half a formula and half the actual opening.
  // Ayah 0 is the Basmala, which every surah but At-Tawbah opens with and
  // which is not one of its numbered ayat. It is shown, on its own line and
  // without a number — the reciter says it, so someone reading along wants it
  // there.
  const opening = basmalaText(timeline.surahNumber);

  const byAyah = new Map(
    (loadBySurah().get(timeline.surahNumber) ?? []).map((a) => [
      a.ayah,
      ayahOwnText(timeline.surahNumber, a.ayah, a.text),
    ]),
  );

  const map = parseEditMap(track.editMap);
  const edited = isNoOp(map)
    ? null
    : keepRanges(map, map.sourceDurationSeconds ?? track.durationSeconds);

  // With the repeats the aligner missed and two models heard, in time order.
  const ayat: TimedAyah[] = withPasses(timeline.timings, timeline.passes)
    .map((t) => {
      const text = t.ayah === 0 ? opening : byAyah.get(t.ayah);
      if (!text) return null;

      const start = edited ? toEditedTime(edited, t.startSeconds) : t.startSeconds;
      const end = edited ? toEditedTime(edited, t.endSeconds) : t.endSeconds;
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      const measured = wordsFor(timeline.words, t, wordCount);
      const wordStarts = measured
        ? startsInEditedTime(measured.starts, edited ? (x) => toEditedTime(edited, x) : null)
        : null;
      const groups = measured ? null : groupsFor(timeline.wordGroups, t, wordCount);
      const groupStarts = groups
        ? startsInEditedTime(groups.starts, edited ? (x) => toEditedTime(edited, x) : null)
        : null;

      return {
        ayah: t.ayah,
        text,
        // Always sent: a surah's worth is a few KB (Al-Baqarah's ~60), and
        // having it lets the toggle in Follow along act at once.
        translation: translationOf(timeline.surahNumber, t.ayah),
        startSeconds: start,
        endSeconds: end,
        confidence: t.confidence,
        ...(wordStarts ? { wordStarts } : {}),
        ...(wordStarts && measured?.order ? { wordOrder: measured.order } : {}),
        ...(groupStarts && groups ? { groupStarts, groupFirst: groups.first } : {}),
      };
    })
    .filter((a) => a !== null)
    // An ayah inside a stretch the edit discards collapses to a zero-length
    // span here, because toEditedTime reports where playback resumes for
    // anything in a cut. It is never heard, so it is not in the timeline —
    // leaving it in would put a line in the view that the highlight can never
    // reach, and scroll past it.
    .filter((a) => a.endSeconds - a.startSeconds > 0.05);

  // Measured starts sit a beat late, never early: CTC marks a letter where
  // it peaks, not where it begins, so a tap on an ayah clipped its opening
  // "wa" or "ya". Measured against the sound's own onset on the owner's two
  // most-played clips (Nov 2026): 30-80 ms late where the dip between ayat
  // is clear, and the owner heard the clip from 40 ms. Served earlier rather
  // than stored earlier, so it reaches every aligned track at once without a
  // re-align. mp3quran's published timings are their own and left alone. The
  // larger misses (0.4-0.7s) want snapping to the onset at alignment time.
  if (timeline.method !== "published") leadStarts(ayat);
  // Word starts are always CTC's, whatever timed the ayat, so always led —
  // and never ahead of their ayah as served.
  for (const a of ayat) {
    if (a.wordStarts) a.wordStarts = leadWordStarts(a.wordStarts, a.startSeconds, ONSET_LEAD_SECONDS);
    if (a.groupStarts) a.groupStarts = leadWordStarts(a.groupStarts, a.startSeconds, ONSET_LEAD_SECONDS);
  }
  return ayat;
}

/**
 * Where to start this recitation so it opens on `ayah`, in **edited** time,
 * or null where that isn't known (Search's verse rows). The first time it is
 * recited; ayah 1 opens on the Basmala where one was said.
 *
 * A start the edit cut away is null, not the join: `toEditedTime` answers
 * with where playback resumes, which is partway into the ayah.
 */
export function ayahStart(
  timeline: AyahTimeline,
  track: { editMap: unknown; durationSeconds: number },
  ayah: number,
): number | null {
  const map = parseEditMap(track.editMap);
  const ranges = isNoOp(map) ? null : keepRanges(map, map.sourceDurationSeconds ?? track.durationSeconds);
  const said = withPasses(timeline.timings, timeline.passes);
  const first = said.findIndex(
    (t) =>
      t.ayah === ayah &&
      t.confidence === 1 &&
      (!ranges || ranges.some((r) => t.startSeconds >= r.start - 0.3 && t.startSeconds < r.end)),
  );
  if (first < 0) return null;
  const alone = (t: (typeof said)[number]) =>
    timedAyat({ ...timeline, timings: [t], passes: null, words: null, wordGroups: [] }, track)[0]?.startSeconds ?? null;
  const own = alone(said[first]);
  const before = said[first - 1];
  if (own === null || ayah !== 1 || before?.ayah !== 0) return own;
  return alone(before) ?? own;
}

/**
 * The timeline's confirmed breaks as the phone plays them: in **edited**
 * time, like the ayat beside them, and clear of every one of those ayat.
 *
 * A break the edit cut out of collapses here the same way an ayah does — an
 * import that took the Al-Fatihahs out leaves only the quiet round each one,
 * and what is left is a break only if it is still a break's length. Clearing
 * them of the ayat as served is what keeps a break measured before a start
 * was moved from ever reaching into the ayah (see `clearOfAyat`).
 *
 * Empty where nobody has checked: unknown is not skipped.
 */
export function timedBreaks(
  timeline: AyahTimeline,
  track: { editMap: unknown; durationSeconds: number },
  ayat: TimedAyah[],
): TimelineBreak[] {
  if (!timeline.breaks?.length) return [];
  const map = parseEditMap(track.editMap);
  const edited = isNoOp(map)
    ? null
    : keepRanges(map, map.sourceDurationSeconds ?? track.durationSeconds);
  const moved = timeline.breaks.map((b) => ({
    ...b,
    startSeconds: edited ? toEditedTime(edited, b.startSeconds) : b.startSeconds,
    endSeconds: edited ? toEditedTime(edited, b.endSeconds) : b.endSeconds,
  }));
  return clearOfAyat(moved, ayat);
}

/**
 * The sleep timer's stops (lib/sleep-stops.ts) in edited time. A stop whose
 * quiet doesn't sit wholly inside one kept stretch is dropped: across a cut,
 * the quiet in the original isn't the quiet that plays.
 */
export function timedSleepStops(
  timeline: AyahTimeline,
  track: { editMap: unknown; durationSeconds: number },
): { fromSeconds: number; toSeconds: number }[] {
  if (!timeline.sleepStops?.length) return [];
  const map = parseEditMap(track.editMap);
  if (isNoOp(map)) return timeline.sleepStops;
  const ranges = keepRanges(map, map.sourceDurationSeconds ?? track.durationSeconds);
  return timeline.sleepStops
    .filter((s) => ranges.some((r) => s.fromSeconds >= r.start && s.toSeconds <= r.end))
    .map((s) => ({ fromSeconds: toEditedTime(ranges, s.fromSeconds), toSeconds: toEditedTime(ranges, s.toSeconds) }));
}

/** How much earlier an aligner-made start is served. See its call site. */
const ONSET_LEAD_SECONDS = 0.12;

/**
 * Moves each start back by ONSET_LEAD_SECONDS, never behind the ayah before
 * it, and trims that ayah's end to meet it so no two ever overlap. In time
 * order, as the timeline is.
 */
function leadStarts(ayat: { startSeconds: number; endSeconds: number }[]) {
  for (let i = 0; i < ayat.length; i++) {
    const prev = ayat[i - 1];
    const floor = prev ? prev.startSeconds + 0.05 : 0;
    const start = Math.max(floor, ayat[i].startSeconds - ONSET_LEAD_SECONDS);
    if (start >= ayat[i].startSeconds) continue;
    ayat[i].startSeconds = start;
    if (prev && prev.endSeconds > start) prev.endSeconds = start;
  }
}

