/**
 * Repeating an ayah or a passage, for memorising: play it, go back to its start, again,
 * the chosen number of times or until stopped. Asked for by the user in Nov
 * 2026 alongside reading along. A passage is several ayat in a row, chosen on
 * the page itself (the owner's pick 1, "On the page", Dec 22 2026).
 *
 * The ayah's own measured start and end (Track.ayahTimings, through /ayat in
 * edited time) are the loop, so it lands on the reciter's pause rather than a
 * fixed number of seconds. Run from the player's own `timeupdate`, which keeps
 * firing while audio plays with the screen locked — the sleep timer relies on
 * the same thing — so a repeat carries on in a pocket.
 */
export type AyahLoop = {
  trackId: string;
  /** The first ayah repeated, and the last: the same one for a single ayah. */
  ayah: number;
  lastAyah: number;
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

type Entry = { ayah: number; startSeconds: number; endSeconds: number };

/**
 * Where ayat `from` to `to` are recited, as places in the timeline.
 *
 * By place, not number: a reciter who goes back has an ayah in the timeline
 * once per recitation. The shortest run that opens on `from` and closes on
 * `to`, and of several the one holding `near` (what is being heard), else the
 * nearest to it. Null where the two are never recited in that order.
 */
export function passageRun(ayat: Entry[], from: number, to: number, near: number): { first: number; last: number } | null {
  let best: { first: number; last: number } | null = null;
  let off = Infinity;
  let first = -1;
  for (let i = 0; i < ayat.length; i++) {
    if (ayat[i].ayah === from) first = i;
    if (ayat[i].ayah !== to || first < 0) continue;
    const away = near < first ? first - near : near > i ? near - i : 0;
    if (away < off) {
      best = { first, last: i };
      off = away;
    }
    first = -1;
  }
  return best;
}

/** The repeat for a run of the timeline, from a fresh count. */
export function loopOver(trackId: string, ayat: Entry[], run: { first: number; last: number }, times: number | null): AyahLoop {
  return {
    trackId,
    ayah: ayat[run.first].ayah,
    lastAyah: ayat[run.last].ayah,
    start: ayat[run.first].startSeconds,
    end: ayat[run.last].endSeconds,
    left: times,
    times,
  };
}

/** The run of the timeline a repeat is playing, or null if it isn't in it. */
export function loopRun(ayat: Entry[], loop: AyahLoop): { first: number; last: number } | null {
  const first = ayat.findIndex((a) => a.ayah === loop.ayah && Math.abs(a.startSeconds - loop.start) < 0.01);
  const last = ayat.findIndex((a, i) => i >= first && a.ayah === loop.lastAyah && Math.abs(a.endSeconds - loop.end) < 0.01);
  return first < 0 || last < 0 ? null : { first, last };
}

/**
 * Which entry is lit while repeating, `heard` being the one the time falls in:
 * the voice's own inside the passage, and held on its last (or first) around
 * the jump back, so the ayah after it never lights (see loopHolds).
 */
export function loopLit(loop: AyahLoop, run: { first: number; last: number }, time: number, heard: number): number {
  if (!loopHolds(loop, time)) return heard;
  if (run.first === run.last || time < loop.start) return run.first;
  if (time >= loop.end - LOOP_EARLY_SECONDS || heard > run.last) return run.last;
  return heard >= 0 && heard < run.first ? run.first : heard;
}

/**
 * The passage after a tap on `ayah` while choosing: outside it, stretched to
 * there; inside, its nearer end moved there (the last, when they are as near).
 */
export function stretchTo(from: number, to: number, ayah: number): { from: number; to: number } {
  if (ayah < from) return { from: ayah, to };
  if (ayah > to) return { from, to: ayah };
  return ayah - from < to - ayah ? { from: ayah, to } : { from, to: ayah };
}
