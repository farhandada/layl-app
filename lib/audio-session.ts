/**
 * Layl's audio is music playback, said out loud to iOS, so that another app
 * starting sound (a reel with its sound turned on, a video) pauses it the way
 * it pauses Spotify, instead of the two playing over each other.
 *
 * The owner, Nov 22 2026: a recitation playing in the background, Instagram
 * opened, a reel's sound tapped on, and both played at once. **Not
 * reproduced**: the iOS Simulator has no Instagram, and its Photos app (the
 * stand-in) re-mutes its video and stops it when it leaves the screen, so a
 * check afterwards can't tell "never interrupted" from "interrupted and
 * handed back". So this does two things and writes down what happens:
 *
 * - claims the "playback" session type on the first play (not on load: a
 *   page that only opened must not take the sound from whatever else is
 *   playing), and pauses every element when iOS reports the session
 *   interrupted. A pause made during an interruption is what keeps WebKit
 *   from resuming the element when the interruption ends, which is Spotify's
 *   behaviour: you chose the reel's sound, so the recitation stays paused.
 * - keeps a short log of every play, pause and session change on this phone
 *   (`readAudioLog`, shown at /account/audio-log for the owner), so the next
 *   time it happens a paste says which of the two it was.
 *
 * Seen in the Simulator (iOS 27.2): the type takes ("auto" → "playback" on
 * the first play), but `state` reads undefined, so the interruption pause
 * may never fire there; the log's "pause … app hidden" is the other way to
 * see an interruption, and a "play" straight after it with no tap would be
 * WebKit resuming on its own.
 *
 * `navigator.audioSession` is WebKit's Audio Session API (iOS 17 and later);
 * where it is missing, only the log runs. Never "ambient": that mixes with
 * other apps and the silent switch mutes it, and the owner's phone is kept
 * on silent (lib/now-playing.ts).
 */

type AudioSessionLike = EventTarget & { type: string; state?: string };

export type AudioLogEntry = { at: number; what: string; detail?: string };

const LOG_KEY = "layl:audio-log";
// Room for an evening: each play now writes "play" and "playing" both.
const LOG_MAX = 200;

function session(): AudioSessionLike | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession ?? null;
}

export function readAudioLog(): AudioLogEntry[] {
  try {
    const raw = window.localStorage.getItem(LOG_KEY);
    const list = raw ? (JSON.parse(raw) as AudioLogEntry[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function clearAudioLog(): void {
  try {
    window.localStorage.removeItem(LOG_KEY);
  } catch {
    // Private browsing: there was nothing kept to clear.
  }
}

/** A line in the log from elsewhere (the lock screen's buttons). */
export function noteAudio(what: string, detail?: string): void {
  log(what, detail);
}

function log(what: string, detail?: string): void {
  try {
    const list = readAudioLog();
    list.push({ at: Date.now(), what, ...(detail ? { detail } : {}) });
    window.localStorage.setItem(LOG_KEY, JSON.stringify(list.slice(-LOG_MAX)));
  } catch {
    // A full or blocked storage loses a line of the log, nothing else.
  }
}

function describe(el: HTMLMediaElement): string {
  const which = el.hasAttribute("data-clip-audio") ? "discover" : "player";
  const app = document.hidden ? "app hidden" : "app on screen";
  // readyState 4 = enough to play on; 2 or below = nothing ahead to play,
  // so a "play" there sounds only once more bytes arrive.
  return `${which} at ${el.currentTime.toFixed(1)}s, ${app}, ready ${el.readyState}${levelling(el)}`;
}

/**
 * Whether what's playing is being levelled (lib/levelled-audio.ts), read off
 * the address: the one place to see it on the owner's phone, where nothing
 * else says whether the service worker is serving the audio.
 */
function levelling(el: HTMLMediaElement): string {
  if (el.hasAttribute("data-clip-audio")) return "";
  const m = /\/level-audio\?.*[?&]g=(-?\d+)/.exec(el.src) ?? /\/offline-audio\?.*[?&]g=(-?\d+)/.exec(el.src);
  if (!m) return ", not levelled";
  const db = Number(m[1]) * 1.5;
  return `, levelled ${db > 0 ? "+" : ""}${db.toFixed(1)} dB`;
}

/**
 * Whether a play is a lock-screen press iOS held while the page slept, let
 * go the moment the app was opened. The owner's log, Nov 30 2026:
 *
 *   10:06:00.8  pause  player at 306.8s, app hidden
 *   (nothing for nine minutes, though Play was pressed on the lock screen:
 *    the button turned to Pause, no sound)
 *   10:15:40.6  app shown
 *   10:15:40.6  play   player at 306.9s, app on screen, no tap
 *
 * and again at 00:21 → 00:23, and the same thing heard as "I open Layl
 * while Spotify plays and it starts on its own". A page paused in the
 * background is frozen by iOS a little later, and a frozen page runs no
 * lock-screen handler; the press is delivered when it thaws. By then it is
 * stale: the listener has moved on (to Spotify, or to opening the app and
 * tapping Play themselves), and sound starting unasked over another app is
 * the one thing Spotify never does. So a play that no finger started,
 * arriving within `WAKE_WINDOW_MS` of the app being shown after at least
 * `ASLEEP_AFTER_MS` hidden, is put back to paused.
 *
 * Neither number is fine-tuned: a person can't open the app and press the
 * lock screen's Play within 1.5s, and both seen cases were hidden for
 * minutes. A lock-screen Play that works (page still awake) arrives while
 * the app is hidden and is never touched.
 */
export const WAKE_WINDOW_MS = 1500;
export const ASLEEP_AFTER_MS = 30_000;

export function heldOverPlay(p: { tapped: boolean | undefined; hidden: boolean; now: number; shownAt: number | null; hiddenAt: number | null }): boolean {
  // No userActivation (before iOS 16.4) is no evidence either way: leave it.
  if (p.tapped !== false || p.hidden || p.shownAt === null || p.hiddenAt === null) return false;
  return p.now - p.shownAt <= WAKE_WINDOW_MS && p.shownAt - p.hiddenAt >= ASLEEP_AFTER_MS;
}

/**
 * Whether a passage on Discover began to play by itself as the app came
 * back. The feed never does that (the owner's pick, Nov 2026: it stays
 * stopped until a tap), and the owner's log of Dec 6 2026 has it three
 * times in five returns, each one the start of "it doesn't play":
 *
 *   05:01:23.6  pause    discover at 904.4s, app hidden
 *   05:03:25.3  app shown
 *   05:03:25.9  play     discover at 932.9s, ready 4, no tap
 *   05:03:26.5  waiting  discover at 932.9s, ready 2
 *
 * Who asks for it is not known (WebKit resuming, or a held-over press as
 * above); whoever does, it is put back to paused. No minimum time away:
 * one of the three was 33s, and nothing of the feed's own plays without a
 * tap in the moment after the app is shown.
 */
export function unaskedOnReturn(p: { tapped: boolean | undefined; hidden: boolean; now: number; shownAt: number | null }): boolean {
  if (p.tapped !== false || p.hidden || p.shownAt === null) return false;
  return p.now - p.shownAt <= WAKE_WINDOW_MS;
}

/** Installs the session claim, the interruption pause and the log. */
export function claimPlaybackSession(): () => void {
  const s = session();
  log("open", s ? `session ${s.type}/${s.state ?? "?"}` : "no audioSession API");

  let claimed = false;
  let hiddenAt: number | null = document.hidden ? Date.now() : null;
  let shownAt: number | null = null;
  // Media events don't bubble, but a capturing listener on the document
  // still hears every element's — and every other element's events of the
  // same name: an <img> that fails to load fires "error" too, and reading
  // its `currentTime` threw (Dec 5 2026: a picture that failed to load put Next's
  // error overlay up in development). Only media elements are logged.
  const media = (e: Event): HTMLMediaElement | null =>
    e.target instanceof HTMLMediaElement ? e.target : null;
  const onPlay = (e: Event) => {
    const el = media(e);
    if (!el) return;
    if (el.dataset?.priming) return;
    if (s && !claimed) {
      claimed = true;
      try {
        s.type = "playback";
      } catch {
        // An older WebKit that knows the object and not the type.
      }
    }
    // Whether a finger started it: a play with no tap behind it, the moment
    // the app comes back after an interruption, is WebKit resuming on its
    // own, which Spotify doesn't do. The lock screen's play has no tap
    // either, so read it beside "app hidden".
    const tapped = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;
    const by = tapped === undefined ? "" : tapped ? ", after a tap" : ", no tap";
    log("play", `${describe(el)}${by}${s ? `, session ${s.type}/${s.state ?? "?"}` : ""}`);
    // Discover's feed starts its own passages on open by design, so the
    // player's rule is not its rule; it has its own (`unaskedOnReturn`).
    if (el.hasAttribute("data-clip-audio")) {
      if (unaskedOnReturn({ tapped, hidden: document.hidden, now: Date.now(), shownAt })) {
        log("unasked play stopped", "discover, as the app came back");
        el.pause();
      }
    } else if (heldOverPlay({ tapped, hidden: document.hidden, now: Date.now(), shownAt, hiddenAt })) {
      log("held-over play stopped", `hidden ${Math.round(((shownAt ?? 0) - (hiddenAt ?? 0)) / 1000)}s`);
      el.pause();
    }
  };
  const onPause = (e: Event) => {
    const el = media(e);
    if (!el) return;
    if (el.dataset?.priming) return;
    log("pause", `${describe(el)}${s ? `, session ${s.state ?? "?"}` : ""}`);
  };
  const onState = () => {
    if (!s) return;
    log("session", `${s.type}/${s.state ?? "?"}`);
    if (s.state !== "interrupted") return;
    for (const el of document.querySelectorAll("audio")) if (!el.paused) el.pause();
  };
  const onVisible = () => {
    if (document.hidden) hiddenAt = Date.now();
    else shownAt = Date.now();
    log(document.hidden ? "app hidden" : "app shown");
  };
  /*
   * Whether a play turned into sound. The owner, Nov 30 2026: paused, left
   * for a while, Play from the lock screen, and the button turned to Pause
   * with no sound until the app was opened. "play" alone can't tell that
   * from a good resume; "playing" is the element actually under way, and
   * "waiting"/"stalled" are it sitting on bytes that don't come (the
   * levelled audio is fetched through the service worker).
   */
  const onMedia = (e: Event) => {
    const el = media(e);
    if (!el) return;
    if (el.dataset?.priming) return;
    const err = e.type === "error" && el.error ? `, error ${el.error.code}` : "";
    log(e.type, `${describe(el)}, network ${el.networkState}${err}`);
  };
  const mediaEvents = ["playing", "waiting", "stalled", "error"];

  document.addEventListener("play", onPlay, true);
  document.addEventListener("pause", onPause, true);
  document.addEventListener("visibilitychange", onVisible);
  for (const t of mediaEvents) document.addEventListener(t, onMedia, true);
  s?.addEventListener("statechange", onState);
  return () => {
    document.removeEventListener("play", onPlay, true);
    document.removeEventListener("pause", onPause, true);
    document.removeEventListener("visibilitychange", onVisible);
    for (const t of mediaEvents) document.removeEventListener(t, onMedia, true);
    s?.removeEventListener("statechange", onState);
  };
}
