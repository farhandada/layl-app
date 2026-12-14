/**
 * The stored per-ayah timeline, as pure data.
 *
 * Free of Node imports on purpose, the same way lib/edit-map.ts is: the
 * follow-along view runs in the browser and has to read this shape, while
 * lib/ayah-align.ts — which *writes* it — loads the 1.3 MB corpus off disk and
 * must never be pulled into the client bundle. The Arabic text is joined on by
 * app/api/tracks/[id]/ayat, so the phone receives the few ayat it needs rather
 * than the whole Qur'an.
 *
 * Times here are offsets in the **original** recording, matching editMap.
 */
import { parseWordGroups, parseWords, type MeasuredAyahGroups, type MeasuredAyahWords } from "@/lib/word-light";

/**
 * What the current aligner writes, and the only thing `pnpm ayat:align` treats
 * as done.
 *
 * Bumped when a change alters what a stored timing *means*, which is the one
 * thing a backfill has no other way to see: measured during the Sep 2026 run,
 * 612 of 613 tracks re-aligned under `--force` came out byte-identical, so the
 * bytes cannot say whether a row predates a fix. Version 2 was the opening
 * formula skip — the Basmala in front of a surah used to drag every timing in
 * the first thirty seconds several seconds early. Version 3 anchors an ayah on
 * its own first word instead of on whichever of its words was heard earliest,
 * which moves the starts that were left sitting mid-ayah: measured, one ayah
 * per recording on the two held locally, Al-Mutaffifin 33 from four seconds
 * late to exactly its opening words and Ash-Shu'ara 31 from its fourth word to
 * its second. Version 5 measures where an ayah *ends* — the last ayah before
 * a rukuh used to stay lit for thirty seconds of dhikr — and records which
 * method wrote the row, see `method` below. Version 6 keeps a reciter who
 * goes back as passes, so an ayah can be timed more than once (Gebril's
 * Al-Alaq 1-5, 1-5), and aligns ayah 1 on its own words rather than after the
 * Basmala's line; neither shows in a row's shape, which is why the Nov 2026
 * re-time needed the number. An older row is still read and
 * still followed; it is simply stale, and re-aligning is what makes it current.
 *
 * Bump it only while no backfill is in flight. A run already going loaded
 * lib/align-track.ts at startup and would go on writing the number it read
 * then, which a later run would take for stale work and redo.
 */
export const AYAH_TIMELINE_VERSION = 6;

/** Versions the reader understands. Older ones are stale, not unreadable. */
const READABLE_VERSIONS = [1, 2, 3, 4, 5, 6];

export type AyahTiming = {
  /**
   * Ayah number, or **0 for the Basmala**.
   *
   * Every surah but At-Tawbah opens with the formula and it is not one of that
   * surah's numbered ayat — Al-Fatihah is the exception, where it genuinely is
   * ayah 1 and so needs no special line. Zero sorts it ahead of ayah 1 for
   * free and costs the view nothing but an omitted number.
   */
  ayah: number;
  startSeconds: number;
  endSeconds: number;
  /** 1 when words were matched inside this ayah, lower when interpolated. */
  confidence: number;
};

/**
 * Which instrument timed the row.
 *
 * "whisper" is transcript timestamps nudged onto pauses: right about *which*
 * ayat, a word or two loose about *when*. "forced" is the CTC measurement in
 * lib/forced-align.ts. Recorded because nothing else can say — in Nov 2026
 * the whole library turned out to be whisper-timed two months after forced
 * alignment shipped: the one workflow that carries torch had not completed a
 * run since, the import worker never had it, and 1,143 rows that all read
 * `version: 3` looked exactly as they would have if it had. Absent on rows
 * older than version 5, all of which are whisper's.
 *
 * "published" is neither: mp3quran times its own recordings ayah by ayah, and
 * for nine of the ten reciters this library streams from it those timings are
 * simply fetched. No model, and every ayah present.
 */
export type TimingMethod = "forced" | "whisper" | "published";

/**
 * Methods that are a measurement rather than an estimate, and so are never
 * stale merely for being what they are. "published" is the reciter's own
 * publisher's timing of the recording — see scripts/published-timings.ts.
 */
export const MEASURED_METHODS: TimingMethod[] = ["forced", "published"];

/**
 * A stretch between ayat shown, by the words in it, not to be the surah:
 * what Skip breaks may jump. Written by lib/break-check.ts; lib/gap-skip.ts
 * says what it takes to be one. Original offsets, like the timings.
 */
export type TimelineBreak = {
  startSeconds: number;
  endSeconds: number;
  holds: "fatihah" | "quiet";
};

export type AyahTimeline = {
  version: number;
  method: TimingMethod;
  surahNumber: number;
  firstAyah: number;
  lastAyah: number;
  coverage: number;
  timings: AyahTiming[];
  /**
   * The breaks measured against these timings, or **null where nobody has
   * looked** — which is not "none". Stored beside `breaksCheck`, the
   * checker's version; without that stamp a list is not believed.
   */
  breaks: TimelineBreak[] | null;
  /**
   * The share of words heard in the recording that belong to the ayah lit
   * when they were said (lib/read-along.ts), or null where it was never
   * measured or too little was heard to say. See `followAlongOffered`.
   */
  readAlong: number | null;
  /**
   * Ayat the reciter said again that the timings miss, each heard by two
   * models (lib/missed-passes.ts). Kept apart from `timings` so a re-check
   * measures the gaps of the timings as aligned; merged in where the
   * timeline is served (lib/track-ayat.ts, `withPasses`).
   */
  passes: AyahTiming[] | null;
  /**
   * Where the sleep timer may stop: the measured quiet after each section's
   * last ayah (lib/sleep-stops.ts), original offsets. **Null where nobody has
   * measured** — the timer then plays to the end. Believed only beside
   * `sleepStopsCheck`, the measurer's version, like the breaks.
   */
  sleepStops: { fromSeconds: number; toSeconds: number }[] | null;
  /**
   * When each word starts, for the ayat whose words measured cleanly
   * (lib/word-light.ts, scripts/word_times.py), original offsets. **Null
   * where nobody has measured**: those ayat light whole. Believed only
   * beside `wordsCheck`.
   */
  words: MeasuredAyahWords[] | null;
  /** Ayat lit word by word in part (lib/word-light.ts); empty where none. */
  wordGroups: MeasuredAyahGroups[];
};

/**
 * Under this, follow-along is not offered: the timeline lights the wrong ayah,
 * or none, through too much of the recitation to be read along with.
 *
 * Measured Nov 22 2026 (lib/read-along.ts). Production, 127 machine-timed
 * recordings: lowest 0.808, 5th percentile 0.913, median 0.973; the lowest
 * are Maher Al Meaqli's shortest surahs (Al-Qadr 0.808, Al-Fatihah 0.852),
 * where twenty-odd words are the whole sample. A timeline one ayah wrong
 * scores 0.08 to 0.14, and a Minshawi recording of each ayah said three
 * times, which the aligner drifted an ayah behind on, 0.191. 0.6 sits in the
 * gap with room under the short surahs: nothing in production is refused.
 */
export const READ_ALONG_MIN = 0.6;

/**
 * Whether to offer follow-along on this timeline. Unmeasured is offered, as
 * everything was before there was a measure; published timelines are the
 * publisher's and never measured.
 */
export function followAlongOffered(timeline: AyahTimeline): boolean {
  return timeline.readAlong === null || timeline.readAlong >= READ_ALONG_MIN;
}

const finite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/**
 * Reads a timeline back out of the database.
 *
 * Anything malformed becomes null rather than throwing. The cost of a bad
 * value in this column is that the track doesn't offer follow-along, which is
 * the same as never having been aligned — not a track that won't open.
 */
export function parseAyahTimeline(value: unknown): AyahTimeline | null {
  if (!value || typeof value !== "object") return null;

  const raw = value as Record<string, unknown>;
  const version = typeof raw.version === "number" ? raw.version : null;
  if (version === null || !READABLE_VERSIONS.includes(version)) return null;

  const surahNumber = finite(raw.surahNumber);
  if (!surahNumber || surahNumber < 1 || surahNumber > 114) return null;
  if (!Array.isArray(raw.timings)) return null;

  const timings = (raw.timings as Record<string, unknown>[])
    .map((t) => ({
      ayah: finite(t?.ayah) ?? -1,
      startSeconds: finite(t?.startSeconds) ?? -1,
      endSeconds: finite(t?.endSeconds) ?? -1,
      confidence: finite(t?.confidence) ?? 0,
    }))
    // >= 0, not >= 1: zero is the Basmala.
    .filter((t) => t.ayah >= 0 && t.startSeconds >= 0 && t.endSeconds >= t.startSeconds)
    // In the order they were recited, not by ayah number: since Nov 2026 an
    // ayah the reciter went back to appears once per recitation, and
    // activeAyahIndex searches by time. Without a repeat the two orders are
    // the same, ties broken by ayah as before.
    .sort((a, b) => a.startSeconds - b.startSeconds || a.ayah - b.ayah);

  if (timings.length === 0) return null;

  const breaks =
    typeof raw.breaksCheck === "number" && Array.isArray(raw.breaks)
      ? (raw.breaks as Record<string, unknown>[])
          .map((b) => ({
            startSeconds: finite(b?.startSeconds) ?? -1,
            endSeconds: finite(b?.endSeconds) ?? -1,
            holds: b?.holds === "fatihah" ? ("fatihah" as const) : ("quiet" as const),
          }))
          .filter((b) => b.startSeconds >= 0 && b.endSeconds > b.startSeconds)
          .sort((a, b) => a.startSeconds - b.startSeconds)
      : null;

  // Believed only beside the checker's stamp, like the breaks.
  const checkedV2 = typeof raw.breaksCheck === "number" && raw.breaksCheck >= 2;

  return {
    version,
    method:
      raw.method === "forced" || raw.method === "published" ? raw.method : "whisper",
    surahNumber,
    firstAyah: finite(raw.firstAyah) ?? timings[0].ayah,
    lastAyah: finite(raw.lastAyah) ?? Math.max(...timings.map((t) => t.ayah)),
    coverage: finite(raw.coverage) ?? 0,
    timings,
    breaks,
    readAlong: checkedV2 ? finite(raw.readAlong) : null,
    passes:
      checkedV2 && Array.isArray(raw.passes)
        ? (raw.passes as Record<string, unknown>[])
            .map((p) => ({
              ayah: finite(p?.ayah) ?? -1,
              startSeconds: finite(p?.startSeconds) ?? -1,
              endSeconds: finite(p?.endSeconds) ?? -1,
              confidence: 1,
            }))
            .filter((p) => p.ayah >= 1 && p.startSeconds >= 0 && p.endSeconds > p.startSeconds)
        : null,
    sleepStops:
      typeof raw.sleepStopsCheck === "number" && Array.isArray(raw.sleepStops)
        ? (raw.sleepStops as Record<string, unknown>[])
            .map((p) => ({ fromSeconds: finite(p?.fromSeconds) ?? -1, toSeconds: finite(p?.toSeconds) ?? -1 }))
            .filter((p) => p.fromSeconds >= 0 && p.toSeconds > p.fromSeconds)
            .sort((a, b) => a.fromSeconds - b.fromSeconds)
        : null,
    words: parseWords(raw),
    wordGroups: parseWordGroups(raw),
  };
}

/**
 * How far before an ayah's start still counts as being in it.
 *
 * `HTMLMediaElement.currentTime` does not read back what you assign to it. Seek
 * to an ayah's exact start and the element quantises it — measured on the
 * Ash-Shu'ara recording, setting 319.9704938271605 read back as 319.970493,
 * which is *below* the ayah's start by eight ten-millionths of a second — so a
 * lookup on `start <= t` answered with the ayah before, and tapping an ayah in
 * the follow-along view lit up its predecessor. It is not only float precision:
 * an mp3 seek also snaps to a frame boundary, which is around 26ms.
 *
 * Fifty milliseconds clears both with room to spare and is far below anything
 * the eye resolves in a highlight that moves every several seconds. Fixed here
 * rather than by seeking a little past the start, because the mismatch is
 * between the clock and the timeline generally — nudging the seek would only
 * paper over the one path that happens to go through a tap.
 */
const BOUNDARY_EPSILON = 0.05;

/**
 * Which entry is being recited at `seconds`, or -1.
 *
 * -1 is a real answer and not a failure: between rakahs a Taraweeh recording
 * is dhikr and another Al-Fatihah, none of which belongs to the surah, and the
 * honest thing for the view to do there is highlight nothing. Holding the last
 * ayah lit through two minutes of rukuh would be claiming it is still being
 * recited.
 *
 * Binary search rather than a scan because this runs on every `timeupdate` —
 * four times a second, against a list that is 286 long for Al-Baqarah.
 */
export function activeAyahIndex(timings: AyahTiming[], seconds: number): number {
  let lo = 0;
  let hi = timings.length - 1;
  let found = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timings[mid].startSeconds - BOUNDARY_EPSILON > seconds) {
      hi = mid - 1;
    } else {
      found = mid;
      lo = mid + 1;
    }
  }

  if (found < 0) return -1;
  return seconds < timings[found].endSeconds ? found : -1;
}

/**
 * Where in the timeline the recitation has got to, lit or not: the entry
 * last begun at `seconds`, or the first before any has. Never -1 on a
 * timeline with entries.
 *
 * Follow-along keeps its page on this, not on the lit ayah alone. Between
 * ayat nothing is lit (activeAyahIndex above), and with only the lit ayah to
 * go by the view lost track of where it was in every pause: "Back to ayah N"
 * vanished the moment N ended, and the page, scrolled away to read ahead,
 * was taken back by itself when the next ayah lit — on a forced timeline
 * that is a pause after nearly every ayah (Al-Baqarah, Nov 30 2026).
 */
export function placeAyahIndex(timings: AyahTiming[], seconds: number): number {
  if (timings.length === 0) return -1;
  let lo = 0;
  let hi = timings.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timings[mid].startSeconds - BOUNDARY_EPSILON > seconds) hi = mid - 1;
    else {
      found = mid;
      lo = mid + 1;
    }
  }
  return found;
}
