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
import { feedScenes, sceneUrl } from "@/lib/clip-scene";
import { clipRange, cutClip } from "@/lib/clip-bytes";
import { headOf, rangeOf } from "@/lib/clip-fetch";
import { createStream, streamSupported, type ClipStream } from "@/lib/clip-stream";
import { noteAudio } from "@/lib/audio-session";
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
      const fresh = clips.filter((c) => !have.has(c.id));
      // Nothing new (a Following tab of two passages, a small library): the
      // same list is handed back, not a copy. The feed asks for more
      // whenever its list changes near the end, and a copy with nothing
      // added was a change: it asked again at once, for good — 469
      // requests in the minute it took to find, Dec 13 2026, each one a
      // draw's worth of queries on a database that is meant to sleep.
      if (fresh.length > 0) into.clips = [...into.clips, ...fresh];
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
export async function moreFeed(): Promise<FeedClip[]> {
  const mode = feedState.mode;
  const had = held[mode].clips.length;
  let clips = held[mode].clips;
  // A page with nothing new is asked for again, MORE_TRIES times in all: a
  // recording is drawn with one of its passages at random, so the next
  // answer may hold another. Then no more until the listener swipes.
  for (let n = 0; n < MORE_TRIES && feedState.mode === mode && clips.length === had; n++) {
    clips = await fetchInto(mode, [...new Set(held[mode].clips.map((c) => c.track.id))].slice(-150));
  }
  return clips;
}
const MORE_TRIES = 3;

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
    debug: clipState,
    // The two ways a stream is lost behind the feed's back, done by hand.
    evict: () => audio?.engine?.evict(),
    kill: () => {
      stream.removeAttribute("src");
      stream.load();
    },
    // A loss nothing can see coming: only the clock not moving says so.
    blind: () => {
      blind = true;
    },
    nextReady: () => {
      const next = feed().clips[feed().position + 1];
      return next ? clipReady(next) : true;
    },
    // …and readied in the stream, which is where a swipe can be let down.
    nextStreamed: () => {
      const next = feed().clips[feed().position + 1];
      return !!next && !!streamFor(next) && clipReady(next);
    },
  };
  return audio;
}

/**
 * Where the feed's audio is, in one line: which element, its clock, what it
 * holds. For the tests, and for the audio log on coming back to the app.
 */
export function clipState(): string {
  if (!audio) return "no audio yet";
  const { stream, file } = audio;
  const b = stream.buffered;
  const r: string[] = [];
  for (let i = 0; i < b.length; i++) r.push(`${b.start(i).toFixed(2)}-${b.end(i).toFixed(2)}`);
  return `${now?.el === stream ? "stream" : "file"} t=${stream.currentTime.toFixed(2)} paused=${stream.paused} rs=${stream.readyState} seeking=${stream.seeking} err=${stream.error?.code ?? "-"} buffered=[${r.join(" ")}] | file t=${file.currentTime.toFixed(1)} paused=${file.paused}`;
}

/**
 * A line for the panel and for the audio log (/account/audio-log), which is
 * the one the owner can send after the fact: what was lost and what was
 * done about it.
 */
function tell(text: string): void {
  note(`  ${text}`);
  noteAudio("discover", text);
}

/** Coming back to the app: the sounding passage's rest is asked for afresh. */
export function wakeClips(): void {
  audio?.engine?.wake();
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
  return engine && engine.usable() && !engine.failed(clip) && !noStream.has(clip.id) ? engine : null;
};
/** Passages a stream would not sound for, however it was mended: played as files. */
const noStream = new Set<string>();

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
  healClip(clip);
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
export function playClip(clip: FeedClip, tries = 0): Promise<void> {
  const a = ensure();
  if (!a) return Promise.reject(new Error("no audio here"));
  healClip(clip);
  guardClip(clip, tries);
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
 * Asks whether a passage's audio is still where the books say, and throws
 * away what isn't: the passage, or the whole stream if that is what went.
 *
 * Asked before every play and every readying, of any passage. Until Dec 6
 * 2026 it was asked only of the passage on screen, by a tap and on coming
 * back to the app. The owner paused a passage, left, came back, tapped, and
 * then swiped down, "and it's still not playing": a swipe went straight to
 * a passage readied before the phone emptied the buffer, sought into
 * nothing and waited there for good (`paused=false rs=1 seeking=true`,
 * pnpm test:discover-return, which empties the buffer by hand).
 */
export function healClip(clip: FeedClip): void {
  const a = ensure();
  if (!a?.engine || blind) return;
  if (a.engine.dead()) {
    tell("stream lost: starting a new one");
    a.engine = streamSupported() ? createStream(a.stream) : null;
  } else if (!a.engine.intact(clip)) {
    tell(`${clip.track.surahName ?? "?"} ${clip.ayahFrom} lost from the buffer: fetching it again`);
    a.engine.drop(clip);
  }
}

/** For pnpm test:discover-return: `healClip` sees nothing, `guardClip` is on its own. */
let blind = false;

/** A play with its audio in hand that has not sounded in this long is lost. */
const STUCK_AFTER_MS = 2500;
let guard = 0;

/**
 * Watches a play until it sounds, and starts it another way if it doesn't.
 *
 * `healClip` catches what it can see. This catches the rest by the one
 * thing that matters, whatever the cause: the passage's audio is in hand by
 * the books, the element says it is playing, and nothing has sounded.
 * Each time, more is thrown away: the passage, then the whole stream, then
 * the stream is given up for this passage and it plays as a file of its own
 * in the other element, which shares nothing with the first. A passage
 * still arriving is never counted (a slow connection is not a lost stream),
 * and a pause is left alone.
 */
export function guardClip(clip: FeedClip, tries = 0): void {
  window.clearInterval(guard);
  const a = ensure();
  if (!a) return;
  const began = performance.now();
  let since = 0;
  let from = 0;
  const mine = window.setInterval(() => {
    const el = now?.el;
    // Another passage's turn (it has its own watch), or watched long enough.
    if (!el || now?.clip.id !== clip.id || performance.now() - began > 30_000) return window.clearInterval(mine);
    const streamed = el === a.stream;
    // A file counts only as a cut held in memory. A whole recitation being
    // sought into has nothing in hand (`fetched` holds its address, no
    // more), and a slow seek there must not be taken for a loss.
    const inHand = streamed ? !!a.engine && a.engine.ready(clip) && a.engine.placed() : fetched.get(clip.id)?.blob === true && el.readyState >= 1;
    if (!inHand || el.paused) {
      since = 0;
      return;
    }
    if (since === 0) {
      since = performance.now();
      from = el.currentTime;
      return;
    }
    // Sounding: the clock has moved and there is audio under it, by the
    // element's word or the buffer's (either will do: a false alarm here
    // would break off a passage that was playing). The clock alone is not
    // enough: Playwright's WebKit ticks on through an emptied buffer (rs=1).
    const under = el.readyState >= 3 || (streamed && !!a.engine && !a.engine.dead() && a.engine.intact(clip));
    if (!el.seeking && under && Math.abs(el.currentTime - from) > 0.05) return window.clearInterval(mine);
    if (performance.now() - since < STUCK_AFTER_MS) return;
    window.clearInterval(mine);
    tell(`STUCK ${tries + 1}: playing and nothing sounded (${streamed ? "stream" : "file"} rs=${el.readyState}, seeking=${el.seeking}, err=${el.error?.code ?? "-"})`);
    if (tries >= 3) return;
    if (streamed && a.engine) {
      if (tries === 0 && !a.engine.dead()) a.engine.drop(clip);
      else if (tries === 1) a.engine = streamSupported() ? createStream(a.stream) : null;
      else noStream.add(clip.id);
    } else {
      // The file: fetched again and given to the element again.
      const old = fetched.get(clip.id);
      if (old?.blob) URL.revokeObjectURL(old.url);
      sources.delete(clip.id);
      fetched.delete(clip.id);
      delete el.dataset.clip;
    }
    el.pause();
    intentKind = "tap";
    void playClip(clip, tries + 1).catch(() => {});
  }, 250);
  guard = mine;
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

/** Pauses whatever of the feed's is playing. */
export function hushClips(): void {
  window.clearInterval(guard);
  for (const el of clipAudio()) el.pause();
}

// ---- the night scenes -------------------------------------------------------

/** Pictures fetched ahead of their slides, by address, held so they stay decoded. */
const scenePictures = new Map<string, HTMLImageElement>();

/**
 * Fetches and decodes the night scenes of the passages `from` to `to`
 * (inclusive), the very pictures their slides will draw (`feedScenes`).
 * The owner, Dec 11 2026: opening Discover it showed one background "then
 * switches like 0.5 seconds later". The picture was asked for only when the
 * slide was drawn, so the plain glow showed while it came, then the scene
 * faded in over it (37 frames, read in pnpm test:discover-arrive). A
 * picture already in memory is shown at once (`sceneIn`).
 */
export function holdScenes(clips: FeedClip[], from: number, to: number): void {
  if (typeof Image === "undefined") return;
  const scenes = feedScenes(clips);
  for (let i = Math.max(0, from); i <= to && i < clips.length; i++) {
    const s = scenes[i];
    if (!s) continue;
    const url = sceneUrl(s);
    if (scenePictures.has(url)) continue;
    const img = new Image();
    img.src = url;
    img.decode().catch(() => scenePictures.delete(url));
    scenePictures.set(url, img);
  }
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
      // …and its night scene, decoded, so the slide is drawn with it in
      // place rather than the glow and then the picture fading in over it.
      holdScenes(clips, feed().position, feed().position);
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
