"use client";

import { levelledUrl } from "@/lib/levelled-audio";
import type { PlayerTrack } from "@/lib/types";

/**
 * Recitations saved on the phone for listening without a signal.
 *
 * Asked for by the user in Nov 2026 ("what's best for storage, think big"),
 * decided as: nothing saves on its own — a Download on each recitation (and
 * Download all on a playlist), a mark on what's saved, and one place in
 * Settings showing the space used with Remove all. A recitation is ~28MB and
 * Al-Baqarah well over 100, so anything automatic would spend storage and data
 * the user never chose to.
 *
 * Stored whole in the Cache API under the recitation's own address, in a
 * cache named for downloads rather than for a build, so a deploy never throws
 * them away (public/sw.js spares it in `activate`). Played through
 * `/offline-audio?u=…`, which the service worker answers from here — slicing
 * the stored file for the byte ranges an <audio> element asks for, since the
 * Cache API holds whole files and iOS seeks in ranges. Anything not downloaded
 * plays from its own address exactly as before: the worker stays out of the
 * way of ordinary streaming, as it always has.
 *
 * Fetched with CORS so the body can be stored readable: mp3quran's CDN sends
 * `Access-Control-Allow-Origin: *`; R2 needs a GET rule for the site's origin
 * (`pnpm r2:cors --apply https://<site>`).
 */

/** Must match DOWNLOADS in public/sw.js. */
export const DOWNLOAD_CACHE = "layl-downloads";

type State = {
  /** Original audio addresses that are saved. */
  saved: Set<string>;
  /** Address → 0..1 while a download runs. */
  progress: Map<string, number>;
  /** Bytes used by everything saved. */
  bytes: number;
};

let state: State = { saved: new Set(), progress: new Map(), bytes: 0 };
let loaded = false;
const listeners = new Set<() => void>();

function emit(next: Partial<State>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

export function subscribeDownloads(cb: () => void): () => void {
  listeners.add(cb);
  if (!loaded) void refreshDownloads();
  return () => listeners.delete(cb);
}

export function getDownloadsSnapshot(): State {
  return state;
}

const EMPTY: State = { saved: new Set(), progress: new Map(), bytes: 0 };
export function getServerDownloadsSnapshot(): State {
  return EMPTY;
}

function supported(): boolean {
  return typeof window !== "undefined" && "caches" in window;
}

let firstRead: Promise<void> | null = null;

/** Whether the saved list has been read at least once. */
export function downloadsKnown(): boolean {
  return loaded || !supported();
}

/**
 * Resolves once the saved list has been read. The player waits on it before
 * its very first load, so a cold open with no signal plays the saved copy
 * instead of trying the network first.
 */
export function downloadsReady(): Promise<void> {
  if (!supported()) return Promise.resolve();
  if (!firstRead) firstRead = refreshDownloads();
  return firstRead;
}

/** Re-reads what is saved, from the cache itself. */
export async function refreshDownloads(): Promise<void> {
  if (!supported()) return;
  loaded = true;
  try {
    const cache = await caches.open(DOWNLOAD_CACHE);
    const keys = await cache.keys();
    let bytes = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      bytes += Number(res?.headers.get("content-length") ?? 0);
    }
    emit({ saved: new Set(keys.map((k) => k.url)), bytes });
  } catch {
    /* storage unavailable (private browsing): nothing is saved */
  }
}

/** Absolute form, which is how the cache keys every entry. */
export function absolute(url: string): string {
  return new URL(url, window.location.origin).href;
}

export function isDownloaded(url: string): boolean {
  return typeof window !== "undefined" && state.saved.has(absolute(url));
}

/**
 * The address to play: the saved copy when there is one, levelled by `steps`
 * (lib/levelled-audio.ts) either way.
 */
export function playableUrl(url: string, steps = 0): string {
  if (!isDownloaded(url)) return levelledUrl(url, steps);
  return `/offline-audio?u=${encodeURIComponent(absolute(url))}${steps ? `&g=${steps}` : ""}`;
}

/** Asks the worker to keep Library and Downloaded for when there's no signal (public/sw.js). */
export function keepOfflineScreens(): void {
  if (state.saved.size === 0 || typeof navigator === "undefined") return;
  navigator.serviceWorker?.controller?.postMessage("keep-screens");
}

/**
 * Saves a recitation. Streams straight into the cache, counting bytes on the
 * way past for progress, so a two-hour file is never held in memory whole.
 */
export async function download(url: string, track?: PlayerTrack): Promise<void> {
  if (!supported()) throw new Error("This browser can't save recitations.");
  const key = absolute(url);
  if (track) rememberTrack(key, track);
  if (state.saved.has(key) || state.progress.has(key)) return;

  // Asked once, on the first download: without it iOS may clear the cache
  // under storage pressure. Declining changes nothing else.
  void navigator.storage?.persist?.().catch(() => false);

  const setProgress = (p: number | null) => {
    const progress = new Map(state.progress);
    if (p === null) progress.delete(key);
    else progress.set(key, p);
    emit({ progress });
  };

  setProgress(0);
  try {
    // This site's own /api/files/ addresses (recitations stored before R2
    // served audio directly) are behind the sign-in, so they need the cookie;
    // anywhere else gets none.
    const sameSite = new URL(key).origin === window.location.origin;
    const res = await fetch(key, {
      mode: "cors",
      credentials: sameSite ? "same-origin" : "omit",
      cache: "no-store",
    });
    if (!res.ok || !res.body) throw new Error(`The file answered ${res.status}.`);
    const total = Number(res.headers.get("content-length") ?? 0);
    let got = 0;
    let lastShown = 0;
    const counted = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          got += chunk.byteLength;
          if (total && got / total - lastShown > 0.02) {
            lastShown = got / total;
            setProgress(lastShown);
          }
          controller.enqueue(chunk);
        },
      }),
    );
    const cache = await caches.open(DOWNLOAD_CACHE);
    await cache.put(
      key,
      new Response(counted, {
        headers: {
          "Content-Type": res.headers.get("content-type") ?? "audio/mpeg",
          ...(total ? { "Content-Length": String(total) } : {}),
        },
      }),
    );
    // A body cut short is not a download: drop it rather than keep a file
    // that plays for a while and then stops.
    if (total && got < total) {
      await cache.delete(key);
      throw new Error("The download was cut short.");
    }
    const saved = new Set(state.saved);
    saved.add(key);
    emit({ saved, bytes: state.bytes + (total || got) });
    keepOfflineScreens();
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error("Couldn't download — no signal, or this file can't be saved yet.");
    }
    throw err;
  } finally {
    setProgress(null);
  }
}

export async function removeDownload(url: string): Promise<void> {
  if (!supported()) return;
  const cache = await caches.open(DOWNLOAD_CACHE);
  await cache.delete(absolute(url));
  forgetTrack(absolute(url));
  await refreshDownloads();
}

export async function removeAllDownloads(): Promise<void> {
  if (!supported()) return;
  await caches.delete(DOWNLOAD_CACHE);
  writeMeta({});
  emit({ saved: new Set(), bytes: 0 });
}

/*
 * What each download *is* — title, reciter, cover — kept beside the file so
 * Library's Downloaded can list them with no signal, which is when it's
 * wanted. The cache knows only addresses. localStorage, keyed by the same
 * absolute address; a download made before this existed has no entry and is
 * looked up from the server instead (lib/queries getTracksByAudioUrls).
 */
const META_KEY = "layl:download-tracks";

function readMeta(): Record<string, PlayerTrack> {
  try {
    return JSON.parse(window.localStorage.getItem(META_KEY) ?? "{}") as Record<string, PlayerTrack>;
  } catch {
    return {};
  }
}

function writeMeta(meta: Record<string, PlayerTrack>) {
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // Full or private: Downloaded falls back to the server for these.
  }
}

export function rememberTrack(key: string, track: PlayerTrack) {
  const meta = readMeta();
  meta[key] = track;
  writeMeta(meta);
}

function forgetTrack(key: string) {
  const meta = readMeta();
  if (!(key in meta)) return;
  delete meta[key];
  writeMeta(meta);
}

/** The saved recitations this phone knows the details of, by address. */
export function downloadedTrackMeta(): Record<string, PlayerTrack> {
  if (typeof window === "undefined") return {};
  return readMeta();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / 1024 / 1024)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
