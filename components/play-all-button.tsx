"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import type { PlayerTrack } from "@/lib/types";

export default function PlayAllButton({
  tracks,
  label = "Play all",
}: {
  tracks: PlayerTrack[];
  label?: string;
}) {
  const { playQueue, toggle, isPlaying, current } = usePlayer();

  if (tracks.length === 0) return null;

  // "Playing this list" means the current track belongs to it.
  const playingThisList =
    isPlaying && current !== null && tracks.some((t) => t.id === current.id);

  return (
    <button
      onClick={() => (playingThisList ? toggle() : playQueue(tracks, 0))}
      className="flex min-h-12 items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-black transition hover:scale-105 sm:px-5"
    >
      {playingThisList ? (
        <>
          <Pause size={16} fill="currentColor" />
          Pause
        </>
      ) : (
        <>
          <Play size={16} fill="currentColor" />
          {label}
        </>
      )}
    </button>
  );
}
