"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { onLibraryChanged } from "@/lib/streak-event";
import { Search as SearchIcon } from "lucide-react";
import TrackList from "@/components/track-list";
import ReciterList from "@/components/reciter-list";
import {
  clearRecentSearches,
  getRecentSearches,
  getServerRecentSearches,
  hydrateRecentSearches,
  recordRecentSearch,
  setRecentSearches,
  subscribeRecentSearches,
} from "@/lib/recent-searches";
import type { PlayerTrack, ReciterSummary } from "@/lib/types";

/** How many recitations a search shows before "Show all". */
const TOP_RESULTS = 6;

/**
 * The search as it was left, for as long as the app stays open.
 *
 * This screen's state lived only in the component, so leaving it threw the
 * search away: type "maher", open the reciter, press Back, and Search was
 * empty again with the results gone — found by watching it happen in the iOS
 * simulator, where Back had just been made to look like a step back and
 * visibly was not one. A player's search is where you left it until you
 * clear it.
 *
 * Module scope rather than the URL or storage. The module outlives the
 * component across in-app navigation, which is exactly the lifetime wanted,
 * and it starts empty on a real page load — so the first render still matches
 * the server's, where a query read from storage would not. The results are
 * kept with the query so the screen comes back whole instead of flashing
 * through "nothing yet" while it asks again.
 */
const remembered: {
  query: string;
  tracks: PlayerTrack[];
  reciters: ReciterSummary[];
} = { query: "", tracks: [], reciters: [] };

/**
 * The queue a tapped search result starts: the results, minus the same surah
 * by the other reciters.
 *
 * Search "mulk" and the results are Al-Mulk six times over; queueing them all
 * meant finishing Al-Mulk and hearing it begin again from somebody else —
 * found walking through as a tester in the Simulator. Search "maher" and the
 * results are different surahs, which stay queued: carrying on through a
 * reciter's recitations is a reasonable next thing to hear.
 */
function searchQueue(track: PlayerTrack, tracks: PlayerTrack[]): PlayerTrack[] {
  if (track.surahNumber == null) return tracks;
  return tracks.filter((t) => t.id === track.id || t.surahNumber !== track.surahNumber);
}

export default function SearchClient({
  exampleReciter = null,
  browse = null,
}: {
  /** A reciter in this library, for the hint. Null shows surah examples only. */
  exampleReciter?: string | null;
  /** What the empty screen offers below the recents: the surah grid. */
  browse?: React.ReactNode;
}) {
  const [query, setQuery] = useState(remembered.query);
  const [tracks, setTracks] = useState<PlayerTrack[]>(remembered.tracks);
  const [reciters, setReciters] = useState<ReciterSummary[]>(remembered.reciters);
  const [loading, setLoading] = useState(false);
  // The query whose search failed, rather than a flag, for the same reason as
  // expandedFor below: typing again clears it with nothing to reset.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  // Bumped when a recitation is deleted, split or edited from these results,
  // so the search runs again rather than leaving a dead row on screen.
  const [libraryVersion, setLibraryVersion] = useState(0);
  useEffect(() => onLibraryChanged(() => setLibraryVersion((v) => v + 1)), []);
  // The query the full list was asked for, rather than a boolean: typing a
  // new search then collapses the list by itself, with nothing to reset in an
  // effect.
  const [expandedFor, setExpandedFor] = useState<string | null>(null);

  // Recents come from their own store rather than component state — see the
  // store comment in lib/recent-searches.ts for why the server render forces
  // that.
  const recents = useSyncExternalStore(
    subscribeRecentSearches,
    getRecentSearches,
    getServerRecentSearches,
  );

  useEffect(() => {
    const stored = getRecentSearches();
    if (stored.length === 0) return;

    // Correct the snapshots behind the first paint — a title edited in the
    // admin tab, a track since deleted. Same bargain as
    // components/refresh-on-open.tsx: draw what we hold, catch up after.
    const params = new URLSearchParams({
      tracks: stored
        .filter((e) => e.kind === "track")
        .map((e) => e.id)
        .join(","),
      reciters: stored
        .filter((e) => e.kind === "reciter")
        .map((e) => e.id)
        .join(","),
    });

    const controller = new AbortController();
    fetch(`/api/search/recent?${params}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((fresh) => {
        if (!fresh) return;
        // Written through the store, so the corrections and the drop survive
        // the next open even if that one is offline. Not recordRecentSearch,
        // which moves one entry to the front; this replaces the list
        // wholesale and keeps the order presses put it in.
        setRecentSearches(
          hydrateRecentSearches(stored, {
            tracks: fresh.tracks ?? [],
            reciters: fresh.reciters ?? [],
          }),
        );
      })
      .catch(() => {
        // Offline, or the screen was left. Every snapshot stands — see
        // hydrateRecentSearches.
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    remembered.query = query;
    remembered.tracks = tracks;
    remembered.reciters = reciters;
  }, [query, tracks, reciters]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setTracks([]);
      setReciters([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const controller = new AbortController();

    // Debounce so typing doesn't fire a request per keystroke.
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        // A 500 or the login redirect is not "no results": saying "Nothing
        // matched" for it told the user the recitation wasn't in the library.
        if (!res.ok) throw new Error(`search answered ${res.status}`);
        const data = await res.json();
        setTracks(data.tracks ?? []);
        setReciters(data.reciters ?? []);
        setFailedFor(null);
      } catch (err) {
        // An aborted request is the expected path when the user keeps typing.
        if ((err as Error).name !== "AbortError") {
          setTracks([]);
          setReciters([]);
          setFailedFor(q);
        }
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, libraryVersion]);

  const hasQuery = query.trim().length > 0;
  const failed = hasQuery && !loading && failedFor === query.trim();
  const noResults =
    hasQuery && !loading && !failed && tracks.length === 0 && reciters.length === 0;

  // Split back out so each half can be drawn by the list component the
  // results already use. That costs strict interleaving — a reciter tapped
  // after a track still sorts above it — which is the price of showing a
  // recent in exactly the row it had in the results, play button, duration
  // and menu included.
  const recentTracks = recents.flatMap((e) =>
    e.kind === "track" ? [e.track] : [],
  );
  const recentReciters = recents.flatMap((e) =>
    e.kind === "reciter" ? [e.reciter] : [],
  );

  const showAll = expandedFor === query;

  return (
    // Dragging the results puts the keyboard away, as it does in Spotify: the
    // moment you scroll you have stopped typing, and half the screen is more
    // use showing results than keys. `touchmove` rather than `scroll`, which
    // also fires when iOS itself shifts the page to keep the field in view —
    // listening to that closed the keyboard the instant it opened.
    <div
      onTouchMove={() => {
        const active = document.activeElement;
        if (active instanceof HTMLInputElement) active.blur();
      }}
    >
      <div className="relative mb-6">
        <SearchIcon
          size={18}
          className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Reciter, surah name, or number…"
          // Autocorrect off on every name field: iOS offered "Milk" for
          // "Mulk" in the Simulator, and a space accepts it. Surah and reciter
          // names are exactly the words it doesn't know.
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          // `search` gives iOS a Search key instead of Return.
          type="search"
          // Return on a phone means "I'm done typing", and there is nothing
          // to submit — results are already on screen. Put the keyboard away.
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          autoFocus
          className="w-full rounded-full border border-border bg-surface py-3 pr-4 pl-11 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
        />
      </div>

      {!hasQuery && recents.length === 0 && (
        <p className="px-1 text-sm text-muted">
          {exampleReciter
            ? `Try “${exampleReciter.split(" ")[0]}”, “Al-Mulk”, “الملك”, or a surah number like “36”.`
            : "Try “Al-Mulk”, “الملك”, or a surah number like “36”."}
        </p>
      )}

      {/* The empty search screen is the recents screen, as in Spotify: what
          was reached for last is the likeliest thing being reached for now,
          and it beats a hint that's already been read. The hint stays for a
          first run, when there is nothing to show in its place. */}
      {!hasQuery && recents.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3 px-1">
            <h2 className="text-sm font-medium tracking-wide text-muted uppercase">
              Recent
            </h2>
            {/* One Clear for the list rather than a ✕ per row: a track row's
                right edge already carries the duration, the heart and the
                menu, and a fourth control there drops under the 48px target
                this app holds itself to on a 375px screen. */}
            <button
              onClick={clearRecentSearches}
              className="shrink-0 px-2 py-1.5 text-sm text-muted transition active:text-accent"
            >
              Clear
            </button>
          </div>

          {recentReciters.length > 0 && (
            <div className="mb-6">
              <ReciterList
                reciters={recentReciters}
                onSelect={(reciter) =>
                  recordRecentSearch({
                    kind: "reciter",
                    id: reciter.id,
                    reciter,
                  })
                }
              />
            </div>
          )}

          {recentTracks.length > 0 && (
            <TrackList
              tracks={recentTracks}
              showReciter
              onPlay={(track) =>
                recordRecentSearch({ kind: "track", id: track.id, track })
              }
            />
          )}
        </section>
      )}

      {!hasQuery && browse && <div className="pt-2">{browse}</div>}

      {noResults && (
        <p className="px-1 text-sm text-muted">
          Nothing matched “{query.trim()}”.
        </p>
      )}

      {failed && (
        <p role="status" className="px-1 text-sm text-muted">
          Couldn&rsquo;t search just now. Check your connection and try again.
        </p>
      )}

      {reciters.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-medium tracking-wide text-muted uppercase">
            Reciters
          </h2>
          <ReciterList
            reciters={reciters}
            onSelect={(reciter) =>
              recordRecentSearch({ kind: "reciter", id: reciter.id, reciter })
            }
          />
        </section>
      )}

      {tracks.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium tracking-wide text-muted uppercase">
            Recitations
          </h2>
          {/* A handful, then the rest on request. A surah's name matches one
              recitation per reciter and a reciter's name matches all 114 of
              theirs, so a search used to answer with a list to scroll rather
              than an answer. The server orders by what you actually listen
              to, so the few shown are the likeliest ones wanted — and a
              reciter's full catalogue is one tap away on their own page,
              which is the card just above. */}
          <TrackList
            tracks={showAll ? tracks : tracks.slice(0, TOP_RESULTS)}
            showReciter
            queueFor={searchQueue}
            onPlay={(track) =>
              recordRecentSearch({ kind: "track", id: track.id, track })
            }
          />
          {!showAll && tracks.length > TOP_RESULTS && (
            <button
              onClick={() => setExpandedFor(query)}
              className="mt-2 flex min-h-12 w-full items-center justify-center rounded-full border border-border text-sm font-medium text-muted transition active:text-accent"
            >
              Show all {tracks.length}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
