/**
 * A lock-screen Play that says it plays and doesn't: checked, and nudged.
 *
 * The owner's audio log, Nov 30 2026, three presses in a row:
 *
 *   11:19:21.4  lock screen play  paused true, ready 4
 *   11:19:21.6  playing  player at 89.0s, app hidden
 *   11:19:29.4  pause    player at 89.0s, app hidden
 *
 * The page was awake (the handler ran at once), the element had its bytes
 * (`readyState` 4, no `waiting` or `stalled`) and fired `playing`, and in
 * eight seconds its clock never moved: no sound, while the lock screen's
 * counter ran on its own guess (their screen recording: 1:32 → 1:36, back at
 * 1:32 when the app opened). Paused in the app and locked, every try. The
 * same element plays the moment the app is on screen.
 *
 * Not reproducible here: the Simulator's lock screen shows no Now Playing
 * controls for Safari. So rather than guess which part of iOS is holding the
 * sound, this watches the clock after a lock-screen Play and, if it hasn't
 * moved in `STUCK_CHECK_MS`, tries the two things a page can do, in order of
 * how little they disturb, writing each to the audio log:
 *
 *   1. pause and play again (a new start of the same pipeline);
 *   2. reload the address at the same place (a new pipeline).
 *
 * Whichever the log shows working on the owner's phone is the fix; if
 * neither does, the log says that too, and what's left is keeping the page
 * playing while paused (see docs/decisions.md).
 */

export const STUCK_CHECK_MS = 1500;
/** A reload fetches again before it can sound: give it longer. */
export const RELOAD_CHECK_MS = 4000;
/** The clock must have moved at least this far to count as sounding. */
const MOVED_SECONDS = 0.2;

export type StuckResumeDeps = {
  el: Pick<HTMLMediaElement, "paused" | "currentTime" | "play" | "pause">;
  /** Loads the same recitation again and plays it from `at` seconds. */
  reload: (at: number) => void;
  note: (what: string, detail?: string) => void;
  wait?: (ms: number) => Promise<void>;
  /** False once a newer press (or a pause) has taken over. */
  current: () => boolean;
};

export type StuckResumeOutcome = "sounding" | "nudged" | "reloaded" | "stuck" | "left";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function watchLockScreenPlay(d: StuckResumeDeps): Promise<StuckResumeOutcome> {
  const wait = d.wait ?? sleep;
  const from = d.el.currentTime;
  // Whether the listener still wants sound and the clock has moved since `t`.
  const check = async (ms: number, t: number): Promise<boolean | null> => {
    await wait(ms);
    if (!d.current() || d.el.paused) return null;
    return d.el.currentTime - t >= MOVED_SECONDS;
  };

  const first = await check(STUCK_CHECK_MS, from);
  if (first === null) return "left";
  if (first) {
    d.note("lock screen play sounding", `${from.toFixed(1)}s → ${d.el.currentTime.toFixed(1)}s`);
    return "sounding";
  }

  d.note("stuck", `clock still at ${d.el.currentTime.toFixed(1)}s after ${STUCK_CHECK_MS}ms; pause and play`);
  const at = d.el.currentTime;
  d.el.pause();
  await d.el.play().catch(() => {});
  const nudged = await check(STUCK_CHECK_MS, at);
  if (nudged === null) return "left";
  if (nudged) {
    d.note("unstuck by pause and play", `now ${d.el.currentTime.toFixed(1)}s`);
    return "nudged";
  }

  d.note("still stuck", `reloading at ${at.toFixed(1)}s`);
  d.reload(at);
  const reloaded = await check(RELOAD_CHECK_MS, at);
  if (reloaded === null) return "left";
  if (reloaded) {
    d.note("unstuck by reload", `now ${d.el.currentTime.toFixed(1)}s`);
    return "reloaded";
  }
  d.note("still stuck after reload", `at ${d.el.currentTime.toFixed(1)}s`);
  return "stuck";
}
