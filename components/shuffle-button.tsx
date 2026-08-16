"use client";

import { Shuffle } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import type { PlayerTrack } from "@/lib/types";

/**
 * Starts a list shuffled, as a peer of "Play all" rather than a mode you have
 * to switch on afterwards: the queue is whatever list you tapped into, so
 * without this you'd have to play the list in order first and then open the
 * now-playing sheet to shuffle it.
 *
 * Secondary styling against PlayAllButton's filled accent — two solid buttons
 * side by side read as a choice between equals, and playing in order is still
 * the ordinary thing to do with a surah list.
 */
export default function ShuffleButton({
  tracks,
  label = "Shuffle",
}: {
  tracks: PlayerTrack[];
  label?: string;
}) {
  const { shuffleQueue } = usePlayer();

  // One track can't be shuffled into anything but itself.
  if (tracks.length < 2) return null;

  return (
    <button
      onClick={() => shuffleQueue(tracks)}
      className="flex min-h-12 items-center gap-2 rounded-full border border-border px-5 py-2.5 text-sm font-semibold text-text transition hover:scale-105 hover:border-accent hover:text-accent"
    >
      <Shuffle size={16} />
      {label}
    </button>
  );
}
