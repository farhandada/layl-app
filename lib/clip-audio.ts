/**
 * Discover's feed, as the browser holds it between visits to the tab: the
 * passages, each one's audio, and the two `<audio>` elements that play them.
 * Browser only, and deliberately outside React — everything here has to
 * exist before the feed screen does.
 *
 * **Why outside.** The owner's test of the first version was "press
 * Discover and it should just play", and it didn't on their phone: the page
 * had to be fetched, then the passages, then the audio, and only then could
 * anything sound — by which time they had tapped, which paused it. So the
 * work is moved in front of the tap. A moment after the app opens, `warm()`
 * fetches the first passages and their audio (lib/clip-bytes.ts: each is a
 * few hundred KB cut out of the recitation by a Range request) and hands the
 * first to an element. The Discover tab's own tap then calls `startFromTap()`,
 * which is a real play() inside a real tap on audio already in memory: sound
 * starts with the tap, before the screen has changed.
 *
 * **Two elements, taking turns.** The one not playing holds the next
 * passage, loaded and placed, so a swipe is a play() and nothing else. iOS
 * only starts audio from a tap, but lifts that from an element for good once
 * play() is called on it during one (measured for the player's own element —
 * primePlayback in components/player-provider.tsx), so the tap that starts
 * one unlocks the other.
 *
 * **Clocks.** A passage cut by bytes is its own short file, so its element's
 * `currentTime` starts near zero; `trackTime` adds back where in the
 * recitation that is. Everything outside this file thinks in recitation time.
 */
import type { FeedClip } from "@/lib/clip-feed";
import { HEAD_BYTES, clipRange, cutClip, readHead, type Mp3Head } from "@/lib/clip-bytes";
import { playbackVolumeFor } from "@/lib/loudness";

type Source = {
  url: string;
  /** Add to the element's clock to get the recitation's. 0 for a whole file. */
  offset: number;
  /** A cut held in memory, to be released when the feed has moved on. */
  blob: boolean;
};

export type FeedMode = "forYou" | "following";
type Held = { clips: FeedClip[]; position: number; loading: Promise<FeedClip[]> | null };

/**
 * What the feed remembers while its screen is closed, so coming back is
 * where you left: one list and one place for each of its two tabs, and
 * which tab was open.
 */
const held: Record<FeedMode, Held> = {
  forYou: { clips: [], position: 0, loading: null },
  following: { clips: [], position: 0, loading: null },
};
export const feedState: { mode: FeedMode } = { mode: "forYou" };

/** Which tab is open. */
export function setFeedMode(mode: FeedMode): void {
  feedState.mode = mode;
}

/** The open tab's passages and place. */
export function feed(): Held {
  return held[feedState.mode];
}

/** Empties a tab's list, so it is fetched again: after a follow or unfollow. */
export function forget(mode: FeedMode): void {
  held[mode] = { clips: [], position: 0, loading: null };
}

let pair: [HTMLAudioElement, HTMLAudioElement] | null = null;
const heads = new Map<string, Promise<Mp3Head | null>>();
const sources = new Map<string, Promise<Source>>();

export function clipAudio(): [HTMLAudioElement, HTMLAudioElement] | null {
  if (pair || typeof document === "undefined") return pair;
  const make = () => {
    const el = document.createElement("audio");
    el.preload = "auto";
    el.setAttribute("playsinline", "");
    // In the document, hidden, so `pnpm test:phone` can find them.
    el.dataset.clipAudio = "";
    el.hidden = true;
    document.body.appendChild(el);
    return el;
  };
  pair = [make(), make()];
  return pair;
}

/** The element whose turn slide `i` is. */
export function elementFor(i: number): HTMLAudioElement | null {
  return clipAudio()?.[((i % 2) + 2) % 2] ?? null;
}

/** Where the recitation is, for an element playing a passage of it. */
export function trackTime(el: HTMLAudioElement): number {
  return el.currentTime + Number(el.dataset.offset ?? 0);
}

/**
 * Back to the passage's start, to go round again. A cut goes to its own
 * zero, the one place a seek is exact on every phone; a whole recitation is
 * sought, which is as exact as the file allows.
 */
export function restart(el: HTMLAudioElement, startSeconds: number): void {
  el.currentTime = el.dataset.cut !== undefined ? 0 : startSeconds;
}

// ---- the passages --------------------------------------------------------

async function fetchClips(mode: FeedMode, seen: string[]): Promise<FeedClip[]> {
  const only = mode === "following" ? "&only=following" : "";
  const res = await fetch(`/api/clips?seen=${seen.join(",")}${only}`);
  if (!res.ok) throw new Error(`clips answered ${res.status}`);
  return ((await res.json()) as { clips: FeedClip[] }).clips;
}

let followWrite: Promise<unknown> = Promise.resolve();

/**
 * A follow or unfollow on its way to the server. The Following tab waits
 * for it: tapped straight after Follow, it used to ask who was followed
 * before the answer had changed, and said nobody (found by the phone test).
 */
export function followPending(write: Promise<unknown>): void {
  followWrite = write.catch(() => {});
}

function fetchInto(mode: FeedMode, seen: string[]): Promise<FeedClip[]> {
  const into = held[mode];
  into.loading ??= (mode === "following" ? followWrite : Promise.resolve())
    .then(() => fetchClips(mode, seen))
    .then((clips) => {
      // Forgotten while it was being fetched: this answer is for a list
      // that no longer exists.
      if (held[mode] !== into) return held[mode].clips;
      const have = new Set(into.clips.map((c) => c.id));
      into.clips = [...into.clips, ...clips.filter((c) => !have.has(c.id))];
      return into.clips;
    })
    .finally(() => {
      into.loading = null;
    });
  return into.loading;
}

/** The open tab's first page, fetched once however many ask. */
export function loadFeed(): Promise<FeedClip[]> {
  const now = feed();
  return now.clips.length > 0 ? Promise.resolve(now.clips) : fetchInto(feedState.mode, []);
}

/** Its next page, after everything already shown. */
export function moreFeed(): Promise<FeedClip[]> {
  return fetchInto(feedState.mode, [...new Set(feed().clips.map((c) => c.track.id))].slice(-150));
}

// ---- their audio -----------------------------------------------------------

async function rangeOf(url: string, from: number, to: number): Promise<Uint8Array | null> {
  const res = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` } });
  // 200 is a host ignoring the Range and sending the whole recitation: not
  // read, or a "small" clip would cost a hundred megabytes.
  if (res.status !== 206) {
    void res.body?.cancel();
    return null;
  }
  return new Uint8Array(await res.arrayBuffer());
}

function headOf(url: string): Promise<Mp3Head | null> {
  let head = heads.get(url);
  if (!head) {
    head = (async () => {
      const first = await rangeOf(url, 0, HEAD_BYTES);
      if (!first) return null;
      let read = readHead(first);
      if (read && "skipTo" in read) {
        const next = await rangeOf(url, read.skipTo, read.skipTo + HEAD_BYTES);
        read = next ? readHead(next, read.skipTo) : null;
      }
      return read && !("skipTo" in read) ? read : null;
    })().catch(() => null);
    heads.set(url, head);
  }
  return head;
}

/**
 * A passage's audio: its own bytes where the recitation can be cut, else the
 * whole recitation opened at the passage (slower, and always right). Fetched
 * once and kept until `release`.
 */
export function sourceFor(clip: FeedClip): Promise<Source> {
  let source = sources.get(clip.id);
  if (!source) {
    const whole: Source = {
      url: `${clip.track.audioUrl}#t=${clip.startSeconds.toFixed(2)}`,
      offset: 0,
      blob: false,
    };
    source = (async () => {
      const head = await headOf(clip.track.audioUrl);
      if (!head) return whole;
      const { from, to } = clipRange(head, clip.startSeconds, clip.endSeconds);
      const bytes = await rangeOf(clip.track.audioUrl, from, to);
      const cut = bytes && cutClip(head, bytes, from);
      if (!cut) return whole;
      const url = URL.createObjectURL(new Blob([cut.audio as BlobPart], { type: "audio/mpeg" }));
      return { url, offset: cut.offsetSeconds, blob: true };
    })().catch(() => whole);
    sources.set(clip.id, source);
  }
  return source;
}

/** Lets go of every cut but the ones named. A cut is up to a megabyte. */
export function release(keep: string[]): void {
  const held = new Set(keep);
  for (const [id, source] of sources) {
    if (held.has(id)) continue;
    sources.delete(id);
    void source.then((s) => {
      if (s.blob) URL.revokeObjectURL(s.url);
    });
  }
}

/**
 * Puts a passage in an element, at its start, without playing it. Resolves
 * once the element has its source; safe to call again for the same passage.
 */
export async function assign(el: HTMLAudioElement, clip: FeedClip): Promise<void> {
  el.volume = playbackVolumeFor(clip.track.loudnessLufs, clip.track.truePeakDb);
  if (el.dataset.clip === clip.id) {
    if (el.dataset.loaded === clip.id) return;
    // Being loaded by an earlier call: wait for the same source.
    await sourceFor(clip);
    return;
  }
  el.dataset.clip = clip.id;
  delete el.dataset.loaded;
  const source = await sourceFor(clip);
  // Asked for another passage while this one was being fetched.
  if (el.dataset.clip !== clip.id) return;
  el.dataset.offset = String(source.offset);
  if (source.blob) {
    // A cut plays from its own first byte: no seek to go wrong (see
    // LEAD_SECONDS in lib/clip-bytes.ts).
    el.dataset.cut = "";
    el.src = source.url;
  } else {
    delete el.dataset.cut;
    // The whole recitation, opened at the passage. The fragment asks for
    // the start as it loads; the assignment places it.
    el.addEventListener(
      "loadedmetadata",
      () => {
        if (el.dataset.clip === clip.id) el.currentTime = clip.startSeconds;
      },
      { once: true },
    );
    el.src = source.url;
  }
  el.dataset.loaded = clip.id;
}

// ---- before the screen exists ---------------------------------------------

/**
 * Fetches the first passages and the first one's audio, and readies it.
 * Called a moment after the app opens. Skipped on a connection that has
 * asked to save data: Discover then loads when it is opened, as it used to.
 */
export function warm(): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  void loadFeed()
    .then(async (clips) => {
      // One passage and no more: this runs on every open of the app,
      // whether or not Discover is ever tapped, so it is kept to a few
      // hundred KB. The next one is fetched when the feed is on screen.
      const now = clips[feed().position];
      const el = elementFor(feed().position);
      if (now && el && el.paused) await assign(el, now);
    })
    .catch(() => {});
}

/**
 * Call inside the tap that opens the feed. Plays the passage the feed will
 * open on if its audio is ready, and unlocks both elements either way, so
 * whatever isn't ready can start by itself when it is. Returns whether sound
 * was started here.
 */
export function startFromTap(): boolean {
  const els = clipAudio();
  if (!els) return false;
  const current = elementFor(feed().position)!;
  const clip = feed().clips[feed().position];
  // A recitation already sounding is handed over by the feed itself once it
  // is on screen; starting here as well would be two voices at once.
  const player = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
  const ready = !!clip && current.dataset.loaded === clip.id && (!player || player.paused);

  for (const el of els) {
    if (!el.paused) continue;
    if (el === current && ready) {
      void el.play().catch(() => {});
      continue;
    }
    unlock(el);
  }
  return ready;
}

/**
 * Lets a paused element be played later without a tap, from inside one:
 * a play() that is paused at once. Its events are marked so the feed doesn't
 * take them for a real play and pause.
 */
export function unlock(el: HTMLAudioElement): void {
  if (!el.paused) return;
  el.dataset.priming = "1";
  const attempt = el.play();
  el.pause();
  void Promise.resolve(attempt)
    .catch(() => {})
    .then(() => {
      delete el.dataset.priming;
    });
}

// One stream at a time, always. An iPhone gives a page one: starting a
// second `<audio>`, even muted, pauses the first. A version of this file
// "readied" the next passage by playing it silently for a moment, which
// passed every test in Playwright's WebKit, where two can sound together,
// and in the iOS Simulator stopped the passage being listened to (Nov 2026).
// So nothing here ever calls play() on an element except to be heard.

/** Pauses an element. Named, so every stop the feed makes is findable. */
export function hush(el: HTMLAudioElement): void {
  el.pause();
}
