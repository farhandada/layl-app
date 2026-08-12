"use client";

import { useEffect, useState } from "react";
import { Search as SearchIcon } from "lucide-react";
import TrackList from "@/components/track-list";
import ReciterList from "@/components/reciter-list";
import type { PlayerTrack, ReciterSummary } from "@/lib/types";

export default function SearchClient() {
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<PlayerTrack[]>([]);
  const [reciters, setReciters] = useState<ReciterSummary[]>([]);
  const [loading, setLoading] = useState(false);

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
        const data = await res.json();
        setTracks(data.tracks ?? []);
        setReciters(data.reciters ?? []);
      } catch (err) {
        // An aborted request is the expected path when the user keeps typing.
        if ((err as Error).name !== "AbortError") {
          setTracks([]);
          setReciters([]);
        }
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const hasQuery = query.trim().length > 0;
  const noResults =
    hasQuery && !loading && tracks.length === 0 && reciters.length === 0;

  return (
    <>
      <div className="relative mb-6">
        <SearchIcon
          size={18}
          className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Reciter, surah name, or number…"
          // `search` gives iOS a Search key instead of Return.
          type="search"
          autoFocus
          className="w-full rounded-full border border-border bg-surface py-3 pr-4 pl-11 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
        />
      </div>

      {!hasQuery && (
        <p className="px-1 text-sm text-muted">
          Try “Sudais”, “Al-Mulk”, or a surah number like “36”.
        </p>
      )}

      {noResults && (
        <p className="px-1 text-sm text-muted">
          Nothing matched “{query.trim()}”.
        </p>
      )}

      {reciters.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-medium tracking-wide text-muted uppercase">
            Reciters
          </h2>
          <ReciterList reciters={reciters} />
        </section>
      )}

      {tracks.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium tracking-wide text-muted uppercase">
            Recitations
          </h2>
          <TrackList tracks={tracks} showReciter />
        </section>
      )}
    </>
  );
}
