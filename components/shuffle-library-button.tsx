"use client";

import { useState } from "react";
import { Loader2, Shuffle } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import type { PlayerTrack } from "@/lib/types";

/**
 * Shuffles the whole library.
 *
 * The tracks are fetched on tap instead of being passed in from the page: this
 * sits on home, which is rendered on every visit, and the queue it needs is the
 * entire library.
 */
export default function ShuffleLibraryButton() {
  const { shuffleQueue } = usePlayer();
  const showToast = useToast();
  const [loading, setLoading] = useState(false);

  function start() {
    if (loading) return;
    setLoading(true);

    fetch("/api/tracks/shuffle")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { tracks: PlayerTrack[] }) => {
        if (data.tracks.length === 0) {
          showToast("Nothing to shuffle yet.");
          return;
        }
        shuffleQueue(data.tracks);
      })
      .catch(() => showToast("Couldn't start shuffle."))
      .finally(() => setLoading(false));
  }

  return (
    <button
      onClick={start}
      disabled={loading}
      className="flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-black transition hover:scale-105 disabled:opacity-60"
    >
      {loading ? (
        <Loader2 size={16} className="animate-spin" />
      ) : (
        <Shuffle size={16} />
      )}
      Shuffle library
    </button>
  );
}
