"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import type { PlayerTrack } from "@/lib/types";

export default function PlayAllButton({
  tracks,
  label = "Play all",
  className = "",
  round = false,
}: {
  tracks: PlayerTrack[];
  label?: string;
  /** Layout only, e.g. "flex-1" where it fills a row (a reciter's page). */
  className?: string;
  /**
   * A 56px green circle with the icon alone, at the right of a reciter's
   * page as on an artist's in Spotify (the owner's pick, 1 of
   * mockups/reciter-profile/buttons2.png, Nov 30 2026). Its name is still
   * read out as `label`.
   */
  round?: boolean;
}) {
  const { playQueue, toggle, isPlaying, current } = usePlayer();

  if (tracks.length === 0) return null;

  // "Playing this list" means the current track belongs to it.
  const playingThisList =
    isPlaying && current !== null && tracks.some((t) => t.id === current.id);

  // Both labels are always laid out, one on top of the other, and only one is
  // visible — so the button is as wide as the wider of them in either state.
  // It used to swap its contents, which changed its width on the same tap that
  // dimmed it for press feedback, and on an iPhone that left a dark vertical
  // seam inside the pill where its narrower "Pause" edge had been. A constant
  // width also stops Shuffle and Add shifting sideways under a thumb.
  const face = (shown: boolean) =>
    // Crossfaded, not swapped: Play eases into Pause under the thumb.
    `col-start-1 row-start-1 flex items-center justify-center gap-2 whitespace-nowrap transition-[opacity,scale] duration-200 ${
      shown ? "" : "pointer-events-none scale-75 opacity-0"
    }`;

  return (
    <button
      onClick={() => (playingThisList ? toggle() : playQueue(tracks, 0))}
      aria-label={playingThisList ? "Pause" : label}
      data-spring
      className={`grid items-center rounded-full bg-accent text-sm font-semibold text-black hover:scale-105 ${
        round ? "h-14 w-14 shrink-0" : "min-h-12 px-4 py-2.5 sm:px-5"
      } ${className}`}
    >
      <span className={face(!playingThisList)} aria-hidden={playingThisList}>
        {/* A triangle's weight sits left of its box: 2px right centres it by eye. */}
        <Play size={round ? 24 : 16} fill="currentColor" className={round ? "translate-x-0.5" : undefined} />
        {!round && label}
      </span>
      <span className={face(playingThisList)} aria-hidden={!playingThisList}>
        <Pause size={round ? 24 : 16} fill="currentColor" />
        {!round && "Pause"}
      </span>
    </button>
  );
}
