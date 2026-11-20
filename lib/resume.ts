/**
 * When a saved position is worth resuming. Pure, so the queries behind Home
 * and its tiles on the phone — which also know where this session last heard
 * each recitation — judge it by one rule rather than by two copies.
 */

/** Below this it's a false start, not something worth resuming. */
export const MIN_RESUME_SECONDS = 30;
/** Past this fraction it's effectively finished. */
const NEARLY_FINISHED = 0.95;
/**
 * Or with this little left, whatever the fraction.
 *
 * 5% of a long surah is minutes, but of a short one it's the closing seconds:
 * Al-Qalam (6:47) was offered back on Home with "0:25 left" — 94% heard, and
 * the rest the last ayah's tail and the silence after it. Only once most of
 * it was heard, though: half of a one-minute clip also leaves thirty seconds,
 * and that one really is unfinished.
 */
const FINISHED_WITHIN_SECONDS = 30;
const FINISHED_WITHIN_APPLIES_FROM = 0.85;
/**
 * And with this little left, finished whatever else is true. A 48-second
 * Al-Fatihah stopped at 0:40 is 84% heard — under the bar above — and was the
 * hero of Home as "0:08 left": resuming it plays the aameen. Nothing a
 * recitation can still say fits in ten seconds that's worth a card.
 */
const FINISHED_ANYWAY_WITHIN_SECONDS = 10;

/** Whether a recitation stopped `at` seconds in counts as heard to the end. */
export function isFinishedAt(at: number, durationSeconds: number): boolean {
  // Duration 0 means unknown, so there's no percentage to judge by.
  if (!durationSeconds) return false;
  const heard = at / durationSeconds;
  return (
    durationSeconds - at <= FINISHED_ANYWAY_WITHIN_SECONDS ||
    heard >= NEARLY_FINISHED ||
    (heard >= FINISHED_WITHIN_APPLIES_FROM && durationSeconds - at <= FINISHED_WITHIN_SECONDS)
  );
}

/** Partway through: far enough in to resume, and not as good as finished. */
export function isResumableAt(at: number, durationSeconds: number): boolean {
  return at >= MIN_RESUME_SECONDS && !isFinishedAt(at, durationSeconds);
}
