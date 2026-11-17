/**
 * What a tester has listened to, and where they got to, kept on their phone.
 *
 * A tester's play reports keep their own streak and nothing else (see
 * app/api/plays/route.ts): play counts, the resume position and "last played"
 * are the owner's. So Home's "Pick up where you left off" and Library's
 * "Recently played", which read those columns, showed a tester the *owner's*
 * listening — where the owner was in Al-Baqarah, resumable from there — and
 * never anything the tester played. The owner's pick (Nov 2026): a tester
 * gets their own, kept here, and the owner's stays out of their screens.
 *
 * localStorage for the same reasons as lib/recent-searches.ts, whose shape
 * this follows: per device, paints with the screen, no migration. And the
 * same caveat: a stored snapshot goes stale (a title edited, a track
 * deleted), so the screens hydrate the ids against /api/search/recent behind
 * the first paint — which also drops anything that has since become a draft.
 */
import type { PlayerTrack } from "@/lib/types";

const STORAGE_KEY = "recitations:listen-history";

/** Enough for a resume row of six and a recently-played list of five. */
export const MAX_LISTEN_HISTORY = 20;

/**
 * Below this many seconds in, or this close to the end, a recitation isn't
 * "in progress": the first is a tap that was changed straight away, the
 * second is finished in all but the closing seconds.
 */
const MIN_RESUME_SECONDS = 10;
const END_MARGIN_SECONDS = 15;

export type ListenEntry = {
  track: PlayerTrack;
  /** Where to pick up from; null once it was played to the end. */
  positionSeconds: number | null;
  playedAt: number;
};

function isValid(entry: unknown): entry is ListenEntry {
  if (typeof entry !== "object" || entry === null) return false;
  const e = entry as Partial<ListenEntry>;
  return (
    typeof e.track?.id === "string" &&
    typeof e.track?.audioUrl === "string" &&
    typeof e.playedAt === "number" &&
    (e.positionSeconds === null || typeof e.positionSeconds === "number")
  );
}

function read(): ListenEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const saved: unknown = JSON.parse(raw);
    return Array.isArray(saved) ? saved.filter(isValid).slice(0, MAX_LISTEN_HISTORY) : [];
  } catch {
    return [];
  }
}

function write(list: ListenEntry[]): void {
  try {
    if (list.length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Quota or private browsing: the session still works, it just won't last.
  }
}

// An external store, for useSyncExternalStore — see the matching comment in
// lib/recent-searches.ts for why (server render, no setState in effects, and
// a snapshot that must be referentially stable).
const EMPTY: ListenEntry[] = [];
let cache: ListenEntry[] | null = null;
const listeners = new Set<() => void>();

export function subscribeListenHistory(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function getListenHistory(): ListenEntry[] {
  cache ??= read();
  return cache;
}

export function getServerListenHistory(): ListenEntry[] {
  return EMPTY;
}

export function setListenHistory(list: ListenEntry[]): void {
  cache = list.slice(0, MAX_LISTEN_HISTORY);
  write(cache);
  for (const listener of listeners) listener();
}

/**
 * Notes a play report: the recitation moves to the front, with where it got
 * to. Called with the player's own events, so "start" keeps the position a
 * resume began from and "ended" clears it.
 */
export function recordListen(
  track: PlayerTrack,
  event: "start" | "progress" | "ended",
  positionSeconds?: number,
  now = Date.now(),
): void {
  const list = getListenHistory();
  const earlier = list.find((e) => e.track.id === track.id);
  const position =
    event === "ended"
      ? null
      : event === "start"
        ? (earlier?.positionSeconds ?? null)
        : Math.round(positionSeconds ?? 0);
  setListenHistory([
    { track, positionSeconds: position, playedAt: now },
    ...list.filter((e) => e.track.id !== track.id),
  ]);
}

/** Still partway through, most recent first — for "Pick up where you left off". */
export function inProgress(list: ListenEntry[], limit = 6): PlayerTrack[] {
  return list
    .filter((e) => {
      const p = e.positionSeconds;
      if (p === null || p < MIN_RESUME_SECONDS) return false;
      const total = e.track.durationSeconds || 0;
      return total === 0 || p < total - END_MARGIN_SECONDS;
    })
    .slice(0, limit)
    .map((e) => ({ ...e.track, resumePositionSeconds: e.positionSeconds }));
}

/** Most recent first — for "Recently played". */
export function recentlyPlayed(list: ListenEntry[], limit = 5): PlayerTrack[] {
  return list.slice(0, limit).map((e) => e.track);
}

/**
 * Swaps each snapshot for what the server holds now and drops what it no
 * longer serves (deleted, or a draft again). Only on a response that arrived:
 * offline, every snapshot stands — the rule hydrateRecentSearches keeps too.
 */
export function hydrateListenHistory(
  list: ListenEntry[],
  fresh: PlayerTrack[],
  /** The ids that were asked about; anything else is kept as it is. */
  asked: Set<string>,
): ListenEntry[] {
  const byId = new Map(fresh.map((t) => [t.id, t]));
  return list.flatMap((e) => {
    const track = byId.get(e.track.id);
    if (track) return [{ ...e, track }];
    return asked.has(e.track.id) ? [] : [e];
  });
}
