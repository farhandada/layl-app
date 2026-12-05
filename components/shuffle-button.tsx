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
 *
 * Once shuffling this list, the button switches to the same filled-accent
 * treatment NowPlayingSheet's shuffle toggle uses, so "shuffle is on" reads
 * the same way everywhere in the app rather than only inside the sheet — and
 * a second tap turns it back off, the convention every other player uses for
 * its shuffle control.
 */
export default function ShuffleButton({
  tracks,
  label = "Shuffle",
  quiet = false,
  className = "",
}: {
  tracks: PlayerTrack[];
  label?: string;
  /**
   * No outline, grey until it is on: a reciter's page, where Follow is the
   * one outlined button and play the one filled (1 of
   * mockups/reciter-profile/buttons2.png, Nov 30 2026). The word stays, at
   * the owner's asking: "if it could say shuffle… very slight, subtle".
   */
  quiet?: boolean;
  /** Layout only, e.g. "flex-1" where it shares a row with Play. */
  className?: string;
}) {
  const { shuffleQueue, toggleShuffle, shuffle, current } = usePlayer();

  // One track can't be shuffled into anything but itself.
  if (tracks.length < 2) return null;

  const active =
    shuffle && current !== null && tracks.some((t) => t.id === current.id);

  // One width for "Shuffle" and "Shuffling", both laid out and one shown, as
  // PlayAllButton does: the longer word used to push Add sideways on the tap.
  const face = (shown: boolean) =>
    `col-start-1 row-start-1 flex items-center justify-center gap-2 transition-opacity duration-200 ${shown ? "" : "opacity-0"}`;

  return (
    <button
      onClick={() => (active ? toggleShuffle() : shuffleQueue(tracks))}
      aria-pressed={active}
      aria-label={active ? "Shuffling" : label}
      data-spring
      className={`grid min-h-12 items-center rounded-full text-sm font-semibold hover:scale-105 ${
        quiet
          ? `px-3 ${active ? "text-accent" : "text-muted hover:text-text"}`
          : `border px-4 py-2.5 sm:px-5 ${
              active
                ? "border-accent bg-accent/15 text-accent"
                : "border-border text-text hover:border-accent hover:text-accent"
            }`
      } ${className}`}
    >
      <span className={face(!active)} aria-hidden>
        <Shuffle size={16} />
        <span>{label}</span>
      </span>
      <span className={face(active)} aria-hidden>
        <Shuffle size={16} />
        <span>Shuffling</span>
      </span>
    </button>
  );
}
