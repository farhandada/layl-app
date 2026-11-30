/**
 * A lock-screen Play, followed until it sounds — by the element's own events,
 * because timers don't run.
 *
 * The owner's audio log, Nov 30 2026. First, three presses in a row:
 *
 *   11:19:21.4  lock screen play  paused true, ready 4
 *   11:19:21.6  playing  player at 89.0s, app hidden
 *   11:19:29.4  pause    player at 89.0s, app hidden
 *
 * the handler ran at once and the element said "playing", and its clock
 * never moved. A watch on a 1.5s timer went out to see why, and wrote
 * nothing in ten seconds: iOS holds a hidden page's timers. What did get
 * written was the element's own event:
 *
 *   11:36:13.4  playing  player at 101.8s, app hidden
 *   11:36:16.5  stalled  player at 101.8s, app hidden, network 2
 *
 * loading, and nothing arriving (11:25:20 the same). A levelled recitation
 * is fetched through the service worker (`/level-audio`,
 * lib/levelled-audio.ts), and the suspect is the worker not answering for a
 * page iOS has in the background. So `directAddress` gives the player the
 * recitation's own address for a lock-screen resume while hidden — unlevelled
 * for the rest of that recitation — and this follows the element to say in
 * the log whether that made sound.
 */

/** How far the clock must move before a resume counts as sounding. */
export const SOUNDING_SECONDS = 0.5;

/**
 * The address to resume from while hidden, or null to keep the one playing.
 * Only a levelled stream is swapped: a saved copy (`/offline-audio`) has no
 * address outside the worker, and an unlevelled one already goes direct.
 */
export function directAddress(src: string): string | null {
  let u: URL;
  try {
    u = new URL(src, "http://x.invalid");
  } catch {
    return null;
  }
  if (u.pathname !== "/level-audio") return null;
  const target = u.searchParams.get("u");
  return target || null;
}

type Listening = Pick<HTMLMediaElement, "currentTime" | "addEventListener" | "removeEventListener">;

/**
 * Notes "sounding" once the clock has moved `SOUNDING_SECONDS` past `from`,
 * and every `stalled`/`waiting` before that is already in the log. Stands
 * down on a pause or once it has sounded (not on `emptied`: the swap to the
 * direct address fires it after this is set up). Returns the stand-down,
 * for a newer press to call.
 */
export function followForSound(el: Listening, from: number, note: (what: string, detail?: string) => void): () => void {
  const onTime = () => {
    if (el.currentTime - from < SOUNDING_SECONDS) return;
    note("lock screen play sounding", `${from.toFixed(1)}s → ${el.currentTime.toFixed(1)}s`);
    stop();
  };
  const stop = () => {
    el.removeEventListener("timeupdate", onTime);
    el.removeEventListener("pause", stop);
  };
  el.addEventListener("timeupdate", onTime);
  el.addEventListener("pause", stop);
  return stop;
}
