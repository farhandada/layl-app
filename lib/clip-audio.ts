/**
 * Discover's feed, as the browser holds it between visits to the tab: the
 * passages, and the audio that plays them. Browser only, and deliberately
 * outside React — everything here has to exist before the feed screen does.
 *
 * **Why outside.** The owner's test of the first version was "press
 * Discover and it should just play", and it didn't on their phone. So the
 * work is moved in front of the tap: a moment after the app opens, `warm()`
 * fetches the first passages and the opening of the first one, and the
 * Discover tab's own tap calls `startFromTap()` — a real play() inside a
 * real tap, on audio already in memory, before the screen has changed.
 *
 * **How a passage is played.** Through lib/clip-stream.ts wherever it can
 * be: one element, every passage appended into it, a swipe a jump within
 * it, and a passage startable as soon as its opening seconds are in. Where
 * it can't — a browser with no Media Source for MP3, or a recitation that
 * can't be cut by bytes — the passage is a file of its own in a second
 * element (`sourceFor`), which is how all of them were played at first.
 *
 * **One stream at a time, always.** An iPhone gives a page one: starting a
 * second `<audio>`, even muted, pauses the first. Only one of the two
 * elements here is ever playing, and nothing calls play() on either except
 * to be heard (or, paused at once, to unlock it inside a tap).
 *
 * **Clocks.** Each way of playing has its own; `clipTime()` is always the
 * recitation's. Everything outside this file thinks in recitation time.
 */
import type { FeedClip } from "@/lib/clip-feed";
import { clipRange, cutClip } from "@/lib/clip-bytes";
import { headOf, rangeOf } from "@/lib/clip-fetch";
import { createStream, streamSupported, type ClipStream } from "@/lib/clip-stream";
import { intent, note } from "@/lib/clip-diag";
import { levelSteps, levelledUrl } from "@/lib/levelled-audio";
import { levelBuffer } from "@/lib/mp3-gain";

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

// ---- the passages --------------------------------------------------------

async function fetchClips(mode: FeedMode, seen: string[]): Promise<FeedClip[]> {
  const only = mode === "following" ? "&only=following" : "";
  // Development only: /discover?clip=33:35 puts the passage holding that
  // ayah first, for checking a particular one (a long ayah's fit) on a
  // phone without swiping until it comes round. The route ignores it in
  // production.
  const wanted =
    process.env.NODE_ENV === "development" && seen.length === 0
      ? new URLSearchParams(window.location.search).get("clip")
      : null;
  const pick = wanted ? `&clip=${encodeURIComponent(wanted)}` : "";
  const res = await fetch(`/api/clips?seen=${seen.join(",")}${only}${pick}`);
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

// ---- the elements ----------------------------------------------------------

type Audio = { stream: HTMLAudioElement; file: HTMLAudioElement; engine: ClipStream | null };
let audio: Audio | null = null;
/** The passage that is sounding, or about to, and the element it is in. */
let now: { clip: FeedClip; el: HTMLAudioElement; fileOffset: number; cut: boolean } | null = null;
const sources = new Map<string, Promise<Source>>();
const fetched = new Map<string, Source>();

function make(): HTMLAudioElement {
  const el = document.createElement("audio");
  el.preload = "auto";
  el.setAttribute("playsinline", "");
  // In the document, hidden, so `pnpm test:phone` can find them.
  el.dataset.clipAudio = "";
  el.hidden = true;
  document.body.appendChild(el);
  return el;
}

function ensure(): Audio | null {
  if (audio || typeof document === "undefined") return audio;
  const stream = make();
  const file = make();
  audio = { stream, file, engine: streamSupported() ? createStream(stream) : null };
  // For `pnpm test:phone`, which can't import this module.
  (window as unknown as { __clip?: unknown }).__clip = {
    time: clipTime,
    kind: () => (now?.el === stream ? "stream" : "file"),
    debug: () => {
      const b = stream.buffered;
      const r: string[] = [];
      for (let i = 0; i < b.length; i++) r.push(`${b.start(i).toFixed(2)}-${b.end(i).toFixed(2)}`);
      return `${now?.el === stream ? "stream" : "file"} t=${stream.currentTime.toFixed(2)} paused=${stream.paused} rs=${stream.readyState} seeking=${stream.seeking} err=${stream.error?.code ?? "-"} buffered=[${r.join(" ")}] | file t=${file.currentTime.toFixed(1)} paused=${file.paused}`;
    },
    // The two ways a stream is lost behind the feed's back, done by hand.
    evict: () => audio?.engine?.evict(),
    kill: () => {
      stream.removeAttribute("src");
      stream.load();
    },
    nextReady: () => {
      const next = feed().clips[feed().position + 1];
      return next ? clipReady(next) : true;
    },
  };
  return audio;
}

/** Both elements, for whoever needs to listen to them. */
export function clipAudio(): HTMLAudioElement[] {
  const a = ensure();
  return a ? [a.stream, a.file] : [];
}

/** The element the current passage is in. */
export function clipElement(): HTMLAudioElement | null {
  return now?.el ?? ensure()?.stream ?? null;
}

const streamFor = (clip: FeedClip): ClipStream | null => {
  const engine = ensure()?.engine;
  return engine && engine.usable() && !engine.failed(clip) ? engine : null;
};

// ---- a passage as a file of its own (the fallback) ---------------------------

/**
 * A passage's audio as one file: its own bytes where the recitation can be
 * cut, else the whole recitation opened at the passage (slower, and always
 * right). Fetched once and kept until `keepClips` lets it go.
 */
function sourceFor(clip: FeedClip): Promise<Source> {
  let source = sources.get(clip.id);
  if (!source) {
    const whole: Source = {
      url: `${levelledUrl(clip.track.audioUrl, levelSteps(clip.track))}#t=${clip.startSeconds.toFixed(2)}`,
      offset: 0,
      blob: false,
    };
    source = (async () => {
      const t0 = performance.now();
      const head = await headOf(clip.track.audioUrl);
      if (!head) {
        note(`  file: not cuttable, seeking the whole recitation`);
        return whole;
      }
      const { from, to } = clipRange(head, clip.startSeconds, clip.endSeconds);
      const bytes = await rangeOf(clip.track.audioUrl, from, to);
      note(`  file: whole passage ${Math.round((to - from) / 1024)} KB in ${Math.round(performance.now() - t0)} ms`);
      const cut = bytes && cutClip(head, bytes, from);
      if (!cut) return whole;
      // Levelled here, by the bytes, as the worker levels a whole recitation.
      const audio = levelBuffer(cut.audio.slice(), levelSteps(clip.track));
      const url = URL.createObjectURL(new Blob([audio as BlobPart], { type: "audio/mpeg" }));
      return { url, offset: cut.offsetSeconds, blob: true };
    })()
      .catch(() => whole)
      .then((s) => {
        if (sources.has(clip.id)) fetched.set(clip.id, s);
        return s;
      });
    sources.set(clip.id, source);
  }
  return source;
}

function playFile(clip: FeedClip, source: Source): Promise<void> {
  const a = ensure()!;
  const el = a.file;
  a.stream.pause();
  now = { clip, el, fileOffset: source.offset, cut: source.blob };
  mark();
  if (el.dataset.clip !== clip.id) {
    el.dataset.clip = clip.id;
    if (!source.blob) {
      // The whole recitation, opened at the passage: the fragment asks for
      // the start as it loads and the assignment places it. A cut plays from
      // its own first byte, never sought into (LEAD_SECONDS, lib/clip-bytes).
      el.addEventListener(
        "loadedmetadata",
        () => {
          if (el.dataset.clip === clip.id) el.currentTime = clip.startSeconds;
        },
        { once: true },
      );
    }
    el.src = source.url;
  } else if (source.blob) {
    el.currentTime = 0;
  }
  return el.play();
}

/** Says, on the elements, which one is sounding: for the tests and the feed. */
function mark(): void {
  for (const el of clipAudio()) {
    if (now && el === now.el) el.dataset.clipActive = "true";
    else delete el.dataset.clipActive;
  }
}

// ---- what the feed asks for ---------------------------------------------------

/** Starts getting a passage ready to play. Safe to call again. */
export function prepareClip(clip: FeedClip): void {
  const engine = streamFor(clip);
  if (engine) {
    // A recitation that turns out not to be cuttable is readied the other
    // way, so it is not found out at the moment it is swiped to.
    engine.prepare(clip).catch(() => void sourceFor(clip));
  } else {
    void sourceFor(clip);
  }
}

/** Whether a passage would start this instant. */
export function clipReady(clip: FeedClip): boolean {
  const engine = streamFor(clip);
  return engine ? engine.ready(clip) : fetched.has(clip.id);
}

/**
 * Makes a passage the one that sounds, from its start. Where it is ready,
 * play() is called before this returns — so from a tap or a swipe it is
 * inside the gesture, which is the surest thing iOS can be given.
 */
export function playClip(clip: FeedClip): Promise<void> {
  const a = ensure();
  if (!a) return Promise.reject(new Error("no audio here"));
  const engine = streamFor(clip);
  const label = `${clip.track.surahName ?? "?"} ${clip.ayahFrom}-${clip.ayahTo} ${Math.round(clip.endSeconds - clip.startSeconds)}s`;
  // A whole recitation to be sought into has nothing in hand, whatever
  // `fetched` says: only a stream's opening or a cut counts as ready.
  const cut = fetched.get(clip.id);
  intent(intentKind, clip.id, engine ? engine.ready(clip) : cut?.blob === true);
  note(`play ${label} via ${engine ? "STREAM" : !cut ? "file (fetching)" : cut.blob ? "file (ready)" : "WHOLE FILE (seek)"}`);
  watchStart(engine ? a.stream : a.file, intentKind);
  if (engine) {
    a.file.pause();
    now = { clip, el: a.stream, fileOffset: 0, cut: true };
    mark();
    return engine.start(clip).catch((err) => {
      // Not cuttable after all: the other way. Anything else is the
      // caller's to know about (iOS refusing play() without a tap).
      if (!engine.failed(clip) && engine.usable()) throw err;
      note(`  not streamable, falling back to a file: ${String((err as Error)?.message ?? err)}`);
      if (now?.clip.id !== clip.id) return;
      return sourceFor(clip).then((s) => (now?.clip.id === clip.id ? playFile(clip, s) : undefined));
    });
  }
  const ready = fetched.get(clip.id);
  if (ready) return playFile(clip, ready);
  now = { clip, el: a.file, fileOffset: 0, cut: false };
  mark();
  return sourceFor(clip).then((s) => (now?.clip.id === clip.id ? playFile(clip, s) : undefined));
}

/**
 * Writes, on the panel, each thing the element did on its way to sounding
 * and when, in one line. The tab's tap takes 0.5-1.2s to sound on the
 * owner's phone and a swipe 0.2-0.4s, both with the passage in hand (Nov
 * 2026), and "→ sound" says only how long, not where it went: the seek, the
 * wait for the decoder, or the gap between "playing" and the clock moving.
 * A cold start beside a warm one, step by step, is what will say.
 */
function watchStart(el: HTMLAudioElement, kind: string): void {
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const state = `rs=${el.readyState} ${el.paused ? "paused" : "playing"}`;
  const steps: string[] = [];
  const events = ["seeking", "seeked", "waiting", "canplay", "play", "playing"];
  const on = (e: Event) => steps.push(`${e.type}+${since()}`);
  const from = el.currentTime;
  let moved = false;
  const onTime = () => {
    // The first tick after the seek has landed and the clock has gone on.
    if (moved || el.seeking || el.paused || Math.abs(el.currentTime - from) < 0.05) return;
    if (!steps.some((x) => x.startsWith("playing"))) return;
    moved = true;
    steps.push(`clock+${since()}`);
  };
  for (const type of events) el.addEventListener(type, on);
  el.addEventListener("timeupdate", onTime);
  window.setTimeout(() => {
    for (const type of events) el.removeEventListener(type, on);
    el.removeEventListener("timeupdate", onTime);
    note(`  ${kind} start (${state}): ${steps.join(" ") || "nothing happened"}`);
  }, 2500);
}

/** What the next play is counted as, on the diagnostics panel. */
let intentKind: "tab" | "swipe" | "tap" = "swipe";
export function nextPlayIs(kind: "tab" | "swipe" | "tap"): void {
  intentKind = kind;
}

/** The passage that is sounding, or about to. */
export function currentClipId(): string | null {
  return now?.clip.id ?? null;
}

/** Where the recitation is, for the passage that is sounding. */
export function clipTime(): number {
  if (!now) return 0;
  const a = ensure()!;
  return now.el === a.stream && a.engine ? a.engine.time() : now.el.currentTime + now.fileOffset;
}

/** Whether the sounding passage has been placed and its clock means something. */
export function clipPlaced(): boolean {
  if (!now) return false;
  const a = ensure()!;
  if (now.el === a.stream) return !!a.engine && a.engine.activeId() === now.clip.id && a.engine.placed();
  return now.el.readyState >= 1 && !now.el.seeking && (now.cut || now.el.currentTime >= now.clip.startSeconds - 1);
}

/** Back to the sounding passage's start, to go round again. */
export function restartClip(): void {
  if (!now) return;
  const a = ensure()!;
  if (now.el === a.stream) a.engine?.restart();
  else now.el.currentTime = now.cut ? 0 : now.clip.startSeconds;
}

/**
 * Moves the sounding passage to a time in the recitation, kept inside the
 * passage. A stream lands exactly; a cut played as a file of its own lands
 * about there (iOS does not seek exactly in an MP3 with no index), which is
 * as good as a thumb on a line is anyway — and `clipTime` goes on reading
 * the element's own clock, so nothing chases it.
 */
export function seekClip(t: number): void {
  if (!now) return;
  const a = ensure()!;
  const to = Math.min(Math.max(t, now.clip.startSeconds), now.clip.endSeconds - 0.3);
  if (now.el === a.stream) a.engine?.seek(to);
  else now.el.currentTime = Math.max(0, to - now.fileOffset);
}

/** Lets go of every passage but the ones named. */
export function keepClips(clips: FeedClip[]): void {
  const held = new Set(clips.map((c) => c.id));
  ensure()?.engine?.keep([...held]);
  for (const [id, source] of sources) {
    if (held.has(id) || id === now?.clip.id) continue;
    sources.delete(id);
    fetched.delete(id);
    void source.then((s) => {
      if (s.blob) URL.revokeObjectURL(s.url);
    });
  }
}

/**
 * Whether the sounding passage's audio is still there to be played. False
 * after the phone has thrown the stream's buffer away, or the stream itself,
 * while the app was in the background (lib/clip-stream.ts `intact`).
 */
export function clipIntact(clip: FeedClip): boolean {
  const a = ensure();
  if (!a?.engine || now?.el !== a.stream || now.clip.id !== clip.id) return true;
  return !a.engine.dead() && a.engine.intact(clip);
}

/**
 * Throws away what is held of a passage, and the whole stream if that is
 * what was lost, so that playing it next starts from nothing. It begins
 * again from the passage's start.
 */
export function mendClip(clip: FeedClip): void {
  const a = ensure();
  if (!a?.engine) return;
  if (a.engine.dead()) {
    note("  stream lost: starting a new one");
    a.engine = streamSupported() ? createStream(a.stream) : null;
  } else {
    note(`  ${clip.track.surahName ?? "?"} ${clip.ayahFrom} lost from the buffer: fetching it again`);
    a.engine.drop(clip);
  }
}

/** Pauses whatever of the feed's is playing. */
export function hushClips(): void {
  for (const el of clipAudio()) el.pause();
}

// ---- before the screen exists ---------------------------------------------

/**
 * Fetches the first passages and the opening of the first one. Called a
 * moment after the app opens. Skipped on a connection that has asked to
 * save data: Discover then loads when it is opened, as it used to.
 */
export function warm(): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  ensure();
  void loadFeed()
    .then((clips) => {
      // One passage's opening and no more: this runs on every open of the
      // app, whether or not Discover is ever tapped. The next ones are
      // readied when the feed is on screen.
      const first = clips[feed().position];
      if (!first) return;
      const engine = streamFor(first);
      if (!engine) return void sourceFor(first);
      // …and the element is put at its start, so the tab's tap has only to
      // play (lib/clip-stream.ts `seat` says what this is finding out).
      engine
        .prepare(first)
        .then(() => {
          if (!now) engine.seat(first);
        })
        .catch(() => void sourceFor(first));
    })
    .catch(() => {});
}

/**
 * Call inside the tap that opens the feed. Plays the passage the feed will
 * open on, and unlocks both elements, so anything not ready yet can start
 * by itself when it is. Returns whether a passage was started here.
 */
export function startFromTap(): boolean {
  const a = ensure();
  if (!a) return false;
  const clip = feed().clips[feed().position];
  // A recitation already sounding is handed over by the feed itself once it
  // is on screen; starting here as well would be two voices at once.
  const player = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
  const free = !player || player.paused;
  // The passage first, the unlocking after: unlocking is a play() paused at
  // once, and must not be what the element that is about to sound is doing.
  const started = !!clip && free;
  intentKind = "tab";
  if (started) void playClip(clip).catch((err) => note(`  tab play refused: ${String((err as Error)?.name ?? err)}`));
  unlockClips();
  return started;
}

/** Elements already given a gesture's play: WebKit lifts the rule for good. */
const unlocked = new WeakSet<HTMLAudioElement>();

/**
 * Whether every element may be played outside a tap. Until it is, a tap
 * that plays must play inside itself, so it can't wait to see whether it
 * is the first of a double tap.
 */
export function clipsUnlocked(): boolean {
  const els = clipAudio();
  return els.length > 0 && els.every((el) => unlocked.has(el));
}

/**
 * Lets the elements be played later without a tap, from inside one: a
 * play() that is paused at once. Their events are marked so the feed
 * doesn't take them for a real play and pause.
 */
export function unlockClips(): void {
  for (const el of clipAudio()) {
    unlocked.add(el);
    if (!el.paused || el.dataset.priming) continue;
    el.dataset.priming = "1";
    const attempt = el.play();
    el.pause();
    void Promise.resolve(attempt)
      .catch(() => {})
      .then(() => {
        delete el.dataset.priming;
      });
  }
}
