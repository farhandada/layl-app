"use client";

import { useState } from "react";
import { Loader2, Shuffle } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import type { PlayerTrack } from "@/lib/types";

/**
 * Shuffles the whole library.
 *
 * A round icon, not the accent pill it was until Nov 2026: that pill was the
 * loudest thing on Home and sat above the recitation you'd come back to, and
 * a tap on it replaces whatever is queued. Resuming is what Home is for, so
 * the resume card has the page's one big play button and this steps back.
 *
 * The tracks are fetched on tap instead of being passed in from the page: this
 * sits on home, which is rendered on every visit, and the queue it needs is the
 * entire library.
 */
export default function ShuffleLibraryButton() {
  const { shuffleQueue, primePlayback } = usePlayer();
  const showToast = useToast();
  const [loading, setLoading] = useState(false);

  function start() {
    if (loading) return;
    setLoading(true);
    // Before the fetch, while this is still the tap: on a slow open the list
    // arrives after iOS has stopped treating the play as one the user asked
    // for, and the shuffle came up paused. See primePlayback.
    primePlayback();

    fetch("/api/tracks/shuffle")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { tracks: PlayerTrack[] }) => {
        if (data.tracks.length === 0) {
          showToast("Nothing to shuffle yet.");
          return;
        }
        shuffleQueue(data.tracks);
      })
      .catch(() => showToast("Couldn't start shuffle. Check your connection and try again."))
      .finally(() => setLoading(false));
  }

  return (
    <button
      onClick={start}
      disabled={loading}
      aria-label="Shuffle library"
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text transition active:scale-95 disabled:opacity-60"
    >
      {loading ? <Loader2 size={20} className="animate-spin" /> : <Shuffle size={20} />}
    </button>
  );
}
