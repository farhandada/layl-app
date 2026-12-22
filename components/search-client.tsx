"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { onLibraryChanged } from "@/lib/streak-event";
import { countUsage } from "@/lib/usage-client";
import { Search as SearchIcon, X } from "lucide-react";
import TrackList from "@/components/track-list";
import RequestReciter from "@/components/request-reciter";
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
import type { PlayerTrack, ReciterSummary, SurahMatch, VerseMatch } from "@/lib/types";
import PrefetchLink from "@/components/prefetch-link";
import SearchTopResult, { pickTopResult, type TopResult } from "@/components/search-top-result";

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
  surahs: SurahMatch[];
  verse: VerseMatch | null;
} = { query: "", tracks: [], reciters: [], surahs: [], verse: null };

type Chip = "all" | "surahs" | "reciters" | "recitations";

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
  reciterRow = null,
  browse = null,
}: {
  /** The reciters row at the top of the browse screen. */
  reciterRow?: React.ReactNode;
  /** What the browse screen ends with: the surah grid. */
  browse?: React.ReactNode;
}) {
  const [query, setQuery] = useState(remembered.query);
  const boxRef = useRef<HTMLInputElement | null>(null);
  const [tracks, setTracks] = useState<PlayerTrack[]>(remembered.tracks);
  const [reciters, setReciters] = useState<ReciterSummary[]>(remembered.reciters);
  const [surahs, setSurahs] = useState<SurahMatch[]>(remembered.surahs);
  const [verse, setVerse] = useState<VerseMatch | null>(remembered.verse);
  // Searching, as opposed to browsing: entered by tapping into the box and
  // left with Cancel, the way Spotify's and Apple Music's Search work. Recent
  // searches belong to searching; the screen you land on is for browsing
  // (the owner's pick, Nov 2026). Not tied to focus, since dragging the list
  // puts the keyboard away and the recents must not vanish with it.
  const [searching, setSearching] = useState(remembered.query !== "");
  // The chip picked, and for which query: a new search starts on All again
  // with nothing to reset, the same trick as expandedFor below.
  const [chipFor, setChipFor] = useState<{ query: string; chip: Chip }>({ query: "", chip: "all" });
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
    remembered.surahs = surahs;
    remembered.verse = verse;
  }, [query, tracks, reciters, surahs, verse]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setTracks([]);
      setReciters([]);
      setSurahs([]);
      setVerse(null);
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
        setSurahs(data.surahs ?? []);
        setVerse(data.verse ?? null);
        setFailedFor(null);
      } catch (err) {
        // An aborted request is the expected path when the user keeps typing.
        if ((err as Error).name !== "AbortError") {
          setTracks([]);
          setReciters([]);
          setSurahs([]);
          setVerse(null);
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
    hasQuery && !loading && !failed && tracks.length === 0 && reciters.length === 0 && surahs.length === 0 && !verse;

  // A search counted once it settles (typing stopped 1.5s, results in), and
  // whether it found nothing, for everyone at once; never the words typed
  // (lib/usage-events.ts).
  const searchCounted = useRef("");
  useEffect(() => {
    const q = query.trim();
    if (!q || loading || failed || searchCounted.current === q) return;
    const t = setTimeout(() => {
      searchCounted.current = q;
      countUsage("search:typed");
      if (noResults) countUsage("search:empty");
    }, 1500);
    return () => clearTimeout(t);
  }, [query, loading, failed, noResults]);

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
  const chip: Chip = chipFor.query === query ? chipFor.chip : "all";
  const top = pickTopResult(reciters, surahs, tracks);
  // Chips only when there is more than one kind of thing to narrow between.
  const kinds: Chip[] = [
    ...(surahs.length > 0 ? (["surahs"] as const) : []),
    ...(reciters.length > 0 ? (["reciters"] as const) : []),
    ...(tracks.length > 0 ? (["recitations"] as const) : []),
  ];
  // On All, the top result isn't listed again straight under itself.
  const isTop = (kind: TopResult["kind"], id: string | number) =>
    chip === "all" &&
    !!top &&
    top.kind === kind &&
    (top.kind === "reciter" ? top.reciter.id : top.kind === "surah" ? top.surah.number : top.track.id) === id;
  const listedSurahs = surahs.filter((x) => !isTop("surah", x.number));
  const listedReciters = reciters.filter((r) => !isTop("reciter", r.id));
  const listedTracks = tracks.filter((t) => !isTop("track", t.id));
  const chooseTop = (result: TopResult) => {
    if (result.kind === "reciter") recordRecentSearch({ kind: "reciter", id: result.reciter.id, reciter: result.reciter });
    else if (result.kind === "track") recordRecentSearch({ kind: "track", id: result.track.id, track: result.track });
    else if (result.first) recordRecentSearch({ kind: "track", id: result.first.id, track: result.first });
  };
  const cancel = () => {
    setQuery("");
    setSearching(false);
    const active = document.activeElement;
    if (active instanceof HTMLInputElement) active.blur();
  };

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
      <div className="mb-6 flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <SearchIcon
          size={18}
          className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
        />
        <input
          ref={boxRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Reciter, surah, or 2:255"
          // Autocorrect off on every name field: iOS offered "Milk" for
          // "Mulk" in the Simulator, and a space accepts it. Surah and reciter
          // names are exactly the words it doesn't know.
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          // `type="search"` alone does not give iOS a Search key: outside a
          // <form> it drew Return (Simulator, Nov 24 2026). enterKeyHint does.
          type="search"
          enterKeyHint="search"
          // Return on a phone means "I'm done typing", and there is nothing
          // to submit — results are already on screen. Put the keyboard away.
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          // No autoFocus: landing on Search is landing on browse, and the
          // recents only come up once you tap in, as on Spotify.
          onFocus={() => setSearching(true)}
          className={`w-full rounded-full border border-border bg-surface py-3 pl-11 text-sm placeholder:text-muted focus:border-accent focus:outline-none ${
            query ? "pr-12" : "pr-4"
          }`}
        />
        {/* Empties the box and keeps the keyboard, for starting a different
            search. There was none: iOS draws no ✕ in a search field here
            (looked for in the Simulator, Nov 2026), so the only ways to get
            rid of a query were holding backspace or Cancel, which leaves
            search altogether. */}
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              boxRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute top-1/2 right-0 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full text-muted transition active:text-text"
          >
            <X size={16} />
          </button>
        )}
      </div>
      {searching && (
        <button
          type="button"
          onClick={cancel}
          className="-mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm font-medium text-muted transition active:text-accent"
        >
          Cancel
        </button>
      )}
      </div>


      {/* Tapping into the box, before typing, is the recents screen, as in
          Spotify: what was reached for last is the likeliest thing being
          reached for now. Until Nov 2026 it was also the screen Search
          opened on; browsing has that now. */}
      {searching && !hasQuery && recents.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3 px-1">
            <h2 className="text-lg font-bold tracking-tight">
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

      {!searching && !hasQuery && (
        <div className="space-y-8 pt-2">
          {reciterRow}
          {/* Two tiles for Juz 'Amma and Juz Tabarak sat here; the owner took
              them off (Nov 2026). Typing "juz amma" still finds its surahs. */}
          {browse}
        </div>
      )}

      {hasQuery && kinds.length > 1 && (
        // Spotify's chips under the box: one tap narrows the results to a
        // kind, and All puts them back. Sideways if they ever outgrow a row.
        <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {(["all", ...kinds] as Chip[]).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setChipFor({ query, chip: c })}
              aria-pressed={chip === c}
              // 44px tall: they were 36, under every other control on the screen.
              className={`flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-medium transition ${
                chip === c ? "bg-accent text-black" : "bg-surface-2 text-text"
              }`}
            >
              {c === "all" ? "All" : c === "surahs" ? "Surahs" : c === "reciters" ? "Reciters" : "Recitations"}
            </button>
          ))}
        </div>
      )}

      {hasQuery && chip === "all" && top && <SearchTopResult result={top} onChosen={chooseTop} />}

      {/* An ayah typed as one ("2:255", "kahf 10"): who recites it, and a tap
          starts there (lib/verse-query.ts, the owner's pick, Dec 21 2026). */}
      {hasQuery && chip === "all" && verse && (
        <section className="mb-8">
          <h2 className="mb-2 text-lg font-bold tracking-tight">
            {verse.name} {verse.surah}:{verse.ayah}
          </h2>
          <TrackList
            tracks={showAll ? verse.tracks : verse.tracks.slice(0, TOP_RESULTS)}
            byReciter
            startAt={{ ayah: verse.ayah, seconds: verse.starts }}
            onPlay={(track) => recordRecentSearch({ kind: "track", id: track.id, track })}
          />
          {!showAll && verse.tracks.length > TOP_RESULTS && (
            <button
              onClick={() => setExpandedFor(query)}
              className="mt-2 flex min-h-12 w-full items-center justify-center rounded-full border border-border text-sm font-medium text-muted transition active:text-accent"
            >
              Show all {verse.tracks.length}
            </button>
          )}
        </section>
      )}

      {hasQuery && (chip === "all" || chip === "surahs") && listedSurahs.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 text-lg font-bold tracking-tight">Surahs</h2>
          <ul className="divide-y divide-border/60">
            {(chip === "all" ? listedSurahs.slice(0, 3) : listedSurahs).map((s) => (
              <li key={s.number}>
                <PrefetchLink
                  href={`/surah/${s.number}`}
                  className="flex min-h-14 items-center gap-3 px-1 py-2 transition active:bg-surface-2/40"
                >
                  <span className="w-7 shrink-0 text-center text-sm text-muted tabular-nums">{s.number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="block text-xs text-muted">
                      {s.count} {s.count === 1 ? "recitation" : "recitations"}
                    </span>
                  </span>
                  <span aria-hidden lang="ar" dir="rtl" className="shrink-0 font-arabic text-xl text-text/85">
                    {s.arabic}
                  </span>
                </PrefetchLink>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Said in the middle, with the one thing left to do under it (the
          owner's pick, Search 1 of mockups/walk-dec-14, Dec 14 2026). It was
          one grey line at the top left of an empty screen. */}
      {noResults && (
        <div>
          <p className="px-2 pt-11 text-center text-xl font-bold tracking-tight [overflow-wrap:anywhere]">
            No results for “{query.trim()}”
          </p>
          <RequestReciter as="row" />
        </div>
      )}

      {failed && (
        <p role="status" className="px-1 text-sm text-muted">
          Couldn&rsquo;t search just now. Check your connection and try again.
        </p>
      )}

      {(chip === "all" || chip === "reciters") && listedReciters.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-lg font-bold tracking-tight">
            Reciters
          </h2>
          <ReciterList
            reciters={listedReciters}
            onSelect={(reciter) =>
              recordRecentSearch({ kind: "reciter", id: reciter.id, reciter })
            }
          />
        </section>
      )}

      {(chip === "all" || chip === "recitations") && listedTracks.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-bold tracking-tight">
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
            tracks={showAll || chip === "recitations" ? listedTracks : listedTracks.slice(0, TOP_RESULTS)}
            showReciter
            queueFor={searchQueue}
            onPlay={(track) =>
              recordRecentSearch({ kind: "track", id: track.id, track })
            }
          />
          {!showAll && chip === "all" && listedTracks.length > TOP_RESULTS && (
            <button
              onClick={() => setExpandedFor(query)}
              className="mt-2 flex min-h-12 w-full items-center justify-center rounded-full border border-border text-sm font-medium text-muted transition active:text-accent"
            >
              Show all {listedTracks.length}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
