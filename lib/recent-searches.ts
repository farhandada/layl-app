/**
 * The last things tapped in search, most recent first — Spotify's "Recent
 * searches", which is what the empty search screen is for.
 *
 * Kept in localStorage rather than the database. It is a per-device
 * convenience about what *this* phone reached for, it must paint with the
 * screen (a round trip to a shared-core VM is the thing
 * components/refresh-on-open.tsx exists to hide), and it costs no migration.
 *
 * A full snapshot is stored, not just an id, so the list draws on a cold open
 * with no network at all. The snapshot is what goes stale — a title edited in
 * the admin tab, a track deleted — so whoever renders it hydrates the ids
 * against the server behind the first paint and replaces what it holds. Same
 * shape as everything else here: paint from what we have, let the data catch
 * up. See hydrateRecentSearches.
 */
import type { PlayerTrack, ReciterSummary } from "@/lib/types";

const STORAGE_KEY = "recitations:recent-searches";

/**
 * How many are kept. A phone screen holds about this many rows, and the whole
 * list is serialised on every tap — a PlayerTrack carries its edit map, so an
 * unbounded history would grow into the quota rather than stopping.
 */
export const MAX_RECENT_SEARCHES = 10;

export type RecentSearch =
  | { kind: "track"; id: string; track: PlayerTrack }
  | { kind: "reciter"; id: string; reciter: ReciterSummary };

/** Rejects anything that isn't still the shape a row can be drawn from. */
function isValid(entry: unknown): entry is RecentSearch {
  if (typeof entry !== "object" || entry === null) return false;
  const e = entry as Partial<RecentSearch> & Record<string, unknown>;
  if (typeof e.id !== "string" || e.id === "") return false;

  if (e.kind === "track") {
    const t = e.track as Partial<PlayerTrack> | undefined;
    return typeof t?.id === "string" && typeof t?.audioUrl === "string";
  }
  if (e.kind === "reciter") {
    const r = e.reciter as Partial<ReciterSummary> | undefined;
    return typeof r?.id === "string" && typeof r?.name === "string";
  }
  return false;
}

/**
 * What a cold open reads: the stored list, filtered to what can still be
 * drawn. Exported because getRecentSearches answers from a cache after the
 * first call, so this is the only way to ask the storage itself — which is
 * what scripts/test-recent-searches.ts checks.
 */
export function readStoredRecentSearches(): RecentSearch[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const saved: unknown = JSON.parse(raw);
    if (!Array.isArray(saved)) return [];
    // Filtered on read as well as write: an entry written by an older version
    // of PlayerTrack shouldn't take the whole list down with it.
    return saved.filter(isValid).slice(0, MAX_RECENT_SEARCHES);
  } catch {
    // Unavailable storage (private browsing) or corrupt JSON. Recents are a
    // convenience; there is nothing here worth surfacing.
    return [];
  }
}

function writeStoredRecentSearches(list: RecentSearch[]): void {
  try {
    if (list.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(list.slice(0, MAX_RECENT_SEARCHES)),
    );
  } catch {
    // Quota errors are survivable.
  }
}

/**
 * Read through useSyncExternalStore rather than copied into component state.
 *
 * The point is the server render: this screen is force-dynamic, so it renders
 * on a machine with no localStorage, and either seeding state from storage
 * (hydration renders a different tree) or filling it from an effect (the
 * `react-hooks/set-state-in-effect` error this codebase treats as an error)
 * is wrong. An external store is what React offers instead — the server
 * snapshot is empty, the client's arrives on hydration.
 *
 * `cache` is what makes the snapshot referentially stable between renders;
 * without it every call would parse fresh JSON into a new array and
 * useSyncExternalStore would re-render forever.
 */
const EMPTY: RecentSearch[] = [];
let cache: RecentSearch[] | null = null;
const listeners = new Set<() => void>();

export function subscribeRecentSearches(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function getRecentSearches(): RecentSearch[] {
  cache ??= readStoredRecentSearches();
  return cache;
}

export function getServerRecentSearches(): RecentSearch[] {
  return EMPTY;
}

/** The only writer: keeps storage, the snapshot and every reader in step. */
export function setRecentSearches(list: RecentSearch[]): void {
  cache = list.slice(0, MAX_RECENT_SEARCHES);
  // Storage is written even though the cache already answers reads, so the
  // list survives the app being closed. A quota or private-mode failure
  // leaves the session working and is swallowed there.
  writeStoredRecentSearches(cache);
  for (const listener of listeners) listener();
}

/** Moves an entry to the front, replacing any earlier press of the same thing. */
export function recordRecentSearch(entry: RecentSearch): void {
  setRecentSearches([
    entry,
    ...getRecentSearches().filter(
      (e) => !(e.kind === entry.kind && e.id === entry.id),
    ),
  ]);
}

export function clearRecentSearches(): void {
  setRecentSearches([]);
}

/**
 * Replaces each snapshot with what the server holds now, and drops whatever
 * the server no longer has — a deleted track has to leave the list, since
 * tapping it would hand the player an audio URL that 404s.
 *
 * Dropping happens only on a response that actually arrived: offline, every
 * snapshot stands. The alternative — treating a failed fetch as "gone" —
 * would empty the list on the flaky mobile connection this is most useful on.
 */
export function hydrateRecentSearches(
  list: RecentSearch[],
  fresh: { tracks: PlayerTrack[]; reciters: ReciterSummary[] },
): RecentSearch[] {
  const tracks = new Map(fresh.tracks.map((t) => [t.id, t]));
  const reciters = new Map(fresh.reciters.map((r) => [r.id, r]));

  return list.flatMap((entry): RecentSearch[] => {
    if (entry.kind === "track") {
      const track = tracks.get(entry.id);
      return track ? [{ kind: "track", id: entry.id, track }] : [];
    }
    const reciter = reciters.get(entry.id);
    return reciter ? [{ kind: "reciter", id: entry.id, reciter }] : [];
  });
}
