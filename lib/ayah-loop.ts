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

/**
 * How far ahead of the ayah's stored end the jump back is made.
 *
 * The end sits 0.12s before the next ayah's first sound (ONSET_LEAD_SECONDS
 * in app/api/tracks/[id]/ayat), and a seek on iOS takes tens of
 * milliseconds to land, with the old position still coming out until it
 * does. Jumping at the end itself let the start of the next ayah through on
 * every pass — the owner heard it as the repeat going "a little bit into the
 * next ayah and then back" (Nov 2026). Inside that 0.12s, so nothing of the
 * ayah being repeated is cut.
 */
export const LOOP_EARLY_SECONDS = 0.06;

/**
 * Milliseconds until the jump is due, at playback `rate`. Safari fires
 * `timeupdate` only every quarter second or so, which is twice the margin
 * above, so the player sets a timer for the exact moment when it is near.
 */
export function msUntilLoopJump(loop: AyahLoop, time: number, rate = 1): number {
  return Math.max(0, ((loop.end - LOOP_EARLY_SECONDS - time) / (rate || 1)) * 1000);
}

/**
 * Whether follow-along keeps the repeated ayah lit at `time`: from just
 * before its start to just past its end. Between an overshoot and the jump
 * landing, the time reads as the next ayah, and the view lit it and
 * scrolled down to it, then back — the page shifting on every pass.
 */
export function loopHolds(loop: AyahLoop, time: number): boolean {
  return time >= loop.start - 0.25 && time < loop.end + 0.6;
}

/** The repeat counts the button cycles through, then off. */
export const LOOP_CHOICES: (number | null)[] = [3, 5, null];

/**
 * What to do at `time`: carry on, go back to the start (with the loop's
 * count taken down), let it go on into the next ayah because it's done, or
 * stop there because the sleep timer's time is up (`sleepUp`).
 *
 * Stopping is the repeat's own business: the sleep timer waits for the
 * measured quiet after a section (lib/sleep-stop.ts), and a repeat jumps
 * back before ever reaching it — "until stopped" with a timer played on all
 * night (bug dive, Dec 1 2026: at 260s, 270s and 277.9s into a 255–278s
 * repeat the timer still asked to wait for 278.4s, which the jump at
 * 277.94s never let come). The jump point is a stop the listener already
 * hears end the ayah on every pass, inside the lead before the next ayah's
 * sound, so nothing of the ayah is cut.
 */
export function loopStep(
  loop: AyahLoop,
  time: number,
  sleepUp = false,
): { action: "none" } | { action: "rewind"; loop: AyahLoop } | { action: "done" } | { action: "stop" } {
  if (time < loop.end - LOOP_EARLY_SECONDS) return { action: "none" };
  if (sleepUp) return { action: "stop" };
  if (loop.left === null) return { action: "rewind", loop };
  if (loop.left > 1) return { action: "rewind", loop: { ...loop, left: loop.left - 1 } };
  return { action: "done" };
}
