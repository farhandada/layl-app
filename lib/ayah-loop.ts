/**
 * Repeating one ayah, for memorising: play it, go back to its start, again,
 * the chosen number of times or until stopped. Asked for by the user in Nov
 * 2026 alongside reading along.
 *
 * The ayah's own measured start and end (Track.ayahTimings, through /ayat in
 * edited time) are the loop, so it lands on the reciter's pause rather than a
 * fixed number of seconds. Run from the player's own `timeupdate`, which keeps
 * firing while audio plays with the screen locked — the sleep timer relies on
 * the same thing — so a repeat carries on in a pocket.
 */
export type AyahLoop = {
  trackId: string;
  ayah: number;
  start: number;
  end: number;
  /** Plays left including the one under way; null repeats until stopped. */
  left: number | null;
  /** What was chosen, for the button: 3, 5, or null for "until stopped". */
  times: number | null;
};

/** The repeat counts the button cycles through, then off. */
export const LOOP_CHOICES: (number | null)[] = [3, 5, null];

/**
 * What to do at `time`: carry on, go back to the start (with the loop's
 * count taken down), or let it go on into the next ayah because it's done.
 */
export function loopStep(
  loop: AyahLoop,
  time: number,
): { action: "none" } | { action: "rewind"; loop: AyahLoop } | { action: "done" } {
  if (time < loop.end) return { action: "none" };
  if (loop.left === null) return { action: "rewind", loop };
  if (loop.left > 1) return { action: "rewind", loop: { ...loop, left: loop.left - 1 } };
  return { action: "done" };
}
