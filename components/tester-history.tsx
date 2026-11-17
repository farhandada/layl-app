"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Clock, History } from "lucide-react";
import ContinueListening from "@/components/continue-listening";
import TrackList from "@/components/track-list";
import {
  getListenHistory,
  getServerListenHistory,
  hydrateListenHistory,
  inProgress,
  recentlyPlayed,
  setListenHistory,
  subscribeListenHistory,
} from "@/lib/listen-history";
import type { PlayerTrack } from "@/lib/types";

/**
 * A tester's own "Pick up where you left off" and "Recently played", drawn
 * from their phone instead of the owner's columns. See lib/listen-history.ts.
 */
function useListenHistory() {
  const list = useSyncExternalStore(
    subscribeListenHistory,
    getListenHistory,
    getServerListenHistory,
  );

  // Behind the first paint, swap the snapshots for current data and drop what
  // was deleted or unpublished. Same bargain as the search screen's recents.
  useEffect(() => {
    const stored = getListenHistory();
    if (stored.length === 0) return;
    const controller = new AbortController();
    const asked = new Set(stored.map((e) => e.track.id));
    const params = new URLSearchParams({
      tracks: [...asked].join(","),
      reciters: "",
    });
    fetch(`/api/search/recent?${params}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((fresh: { tracks?: PlayerTrack[] } | null) => {
        if (!fresh) return;
        // Against what is stored *now*: a report may have landed meanwhile.
        setListenHistory(hydrateListenHistory(getListenHistory(), fresh.tracks ?? [], asked));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return list;
}

export function TesterContinueListening() {
  const tracks = inProgress(useListenHistory());
  if (tracks.length === 0) return null;
  return (
    <section className="mb-8 md:mb-10">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Clock size={18} className="text-accent" />
        Pick up where you left off
      </h2>
      <ContinueListening tracks={tracks} />
    </section>
  );
}

export function TesterRecentlyPlayed() {
  const tracks = recentlyPlayed(useListenHistory());
  if (tracks.length === 0) return null;
  return (
    <section className="mt-10 mb-6">
      <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold">
        <History size={18} className="text-muted" />
        Recently played
      </h2>
      <TrackList tracks={tracks} showReciter showNumber={false} />
    </section>
  );
}
