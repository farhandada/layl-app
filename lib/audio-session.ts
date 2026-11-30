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

/** Installs the session claim, the interruption pause and the log. */
export function claimPlaybackSession(): () => void {
  const s = session();
  log("open", s ? `session ${s.type}/${s.state ?? "?"}` : "no audioSession API");

  let claimed = false;
  // Media events don't bubble, but a capturing listener on the document
  // still hears every element's.
  const onPlay = (e: Event) => {
    const el = e.target as HTMLMediaElement;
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
  };
  const onPause = (e: Event) => {
    const el = e.target as HTMLMediaElement;
    if (el.dataset?.priming) return;
    log("pause", `${describe(el)}${s ? `, session ${s.state ?? "?"}` : ""}`);
  };
  const onState = () => {
    if (!s) return;
    log("session", `${s.type}/${s.state ?? "?"}`);
    if (s.state !== "interrupted") return;
    for (const el of document.querySelectorAll("audio")) if (!el.paused) el.pause();
  };
  const onVisible = () => log(document.hidden ? "app hidden" : "app shown");
  /*
   * Whether a play turned into sound. The owner, Nov 30 2026: paused, left
   * for a while, Play from the lock screen, and the button turned to Pause
   * with no sound until the app was opened. "play" alone can't tell that
   * from a good resume; "playing" is the element actually under way, and
   * "waiting"/"stalled" are it sitting on bytes that don't come (the
   * levelled audio is fetched through the service worker).
   */
  const onMedia = (e: Event) => {
    const el = e.target as HTMLMediaElement;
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
