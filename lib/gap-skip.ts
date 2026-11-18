/**
 * Skip gaps: jump over the stretches of a recording that no ayah accounts
 * for — rukuh and sujood dhikr between rakahs, the takbir, a long silence —
 * using the measured ayah timeline (Track.ayahTimings, through /ayat in
 * edited time). Asked for in Nov 2026 as "skip dhikr & silence".
 *
 * Pure, so the rules can be tested without audio (`pnpm test:gap-skip`).
 *
 * The rule this feature lives by is the library's own: skipping recitation
 * is far worse than playing some dhikr. A gap in the timeline is only a gap
 * in the *timeline* — it is also what a dropped ayah looks like. So a gap is
 * skipped only where the ayat on either side of it follow on (n then n+1, or
 * the reciter going back to an earlier ayah, which is a new pass), never
 * where ayat are missing between them; never before an opening the timeline
 * didn't start at the beginning of the surah; and never after the last ayah
 * unless that ayah is the surah's last.
 */

export type GapAyah = { ayah: number; startSeconds: number; endSeconds: number };

/**
 * Shorter than this is a breath, or a mujawwad reciter's pause between ayat,
 * which is part of the recitation. Rukuh and sujood run thirty seconds to a
 * minute or more; a takbir with the silence around it is still several
 * seconds, and those are left alone.
 */
export const MIN_GAP_SECONDS = 10;

/** Landing this far before the next ayah, so its first sound isn't clipped. */
export const LAND_BEFORE_SECONDS = 0.4;

/**
 * Not worth a jump: already nearly there. Also what keeps a seek that lands
 * a hair early from being skipped again.
 */
const MIN_JUMP_SECONDS = 2;

/**
 * Where to jump to from `time`, or null to keep playing.
 *
 * `surahAyat` is the surah's ayah count, which decides whether the end of a
 * recording may be skipped; `duration` is where "the end" is.
 */
export function gapSkipTarget(
  ayat: GapAyah[],
  time: number,
  surahAyat: number | null,
  duration: number,
): number | null {
  if (ayat.length === 0) return null;
  const sorted = [...ayat].sort((a, b) => a.startSeconds - b.startSeconds);

  // Inside any ayah: recitation, keep playing.
  for (const a of sorted) {
    if (time >= a.startSeconds && time < a.endSeconds) return null;
  }

  const nextIdx = sorted.findIndex((a) => a.startSeconds > time);

  // Before the first ayah.
  if (nextIdx === 0) {
    const first = sorted[0];
    // Only from the start of the surah: a timeline that begins at ayah 7 is
    // one that lost the opening, and the "gap" is the opening.
    if (first.ayah > 1) return null;
    if (first.startSeconds < MIN_GAP_SECONDS) return null;
    return jumpTo(first.startSeconds, time);
  }

  // After the last ayah.
  if (nextIdx === -1) {
    const last = sorted[sorted.length - 1];
    if (!surahAyat || last.ayah !== surahAyat) return null;
    if (!(duration > 0) || duration - last.endSeconds < MIN_GAP_SECONDS) return null;
    return duration - time >= MIN_JUMP_SECONDS ? duration : null;
  }

  // Between two ayat.
  const prev = sorted[nextIdx - 1];
  const next = sorted[nextIdx];
  if (next.startSeconds - prev.endSeconds < MIN_GAP_SECONDS) return null;
  const followsOn =
    next.ayah === prev.ayah + 1 || // the next ayah
    next.ayah <= prev.ayah; // going back: a new pass, or the next rakah starting over
  if (!followsOn) return null;
  return jumpTo(next.startSeconds, time);
}

function jumpTo(start: number, time: number): number | null {
  const target = Math.max(0, start - LAND_BEFORE_SECONDS);
  return target - time >= MIN_JUMP_SECONDS ? target : null;
}
