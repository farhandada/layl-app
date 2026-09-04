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

export type AyahTiming = {
  ayah: number;
  startSeconds: number;
  endSeconds: number;
  /** 1 when words were matched inside this ayah, lower when interpolated. */
  confidence: number;
};

export type AyahTimeline = {
  version: 1;
  surahNumber: number;
  firstAyah: number;
  lastAyah: number;
  coverage: number;
  timings: AyahTiming[];
};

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
  if (raw.version !== 1) return null;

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
    .filter((t) => t.ayah >= 1 && t.startSeconds >= 0 && t.endSeconds >= t.startSeconds)
    .sort((a, b) => a.ayah - b.ayah);

  if (timings.length === 0) return null;

  return {
    version: 1,
    surahNumber,
    firstAyah: finite(raw.firstAyah) ?? timings[0].ayah,
    lastAyah: finite(raw.lastAyah) ?? timings[timings.length - 1].ayah,
    coverage: finite(raw.coverage) ?? 0,
    timings,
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
