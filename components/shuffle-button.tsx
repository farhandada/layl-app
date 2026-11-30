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
  collapsible = false,
}: {
  tracks: PlayerTrack[];
  label?: string;
  /**
   * Drops to the icon alone when its row (an `@container`) is under 22rem:
   * a reciter's page puts Play all, Shuffle and Follow on one line, and on a
   * 375pt phone the three don't fit once Follow reads "Following" (measured:
   * 349px wanted of 343).
   */
  collapsible?: boolean;
}) {
  const { shuffleQueue, toggleShuffle, shuffle, current } = usePlayer();

  // One track can't be shuffled into anything but itself.
  if (tracks.length < 2) return null;

  const active =
    shuffle && current !== null && tracks.some((t) => t.id === current.id);

  // One width for "Shuffle" and "Shuffling", both laid out and one shown, as
  // PlayAllButton does: the longer word used to push Add sideways on the tap.
  const face = (shown: boolean) =>
    `col-start-1 row-start-1 flex items-center gap-2 transition-opacity duration-200 ${shown ? "" : "opacity-0"}`;

  const word = collapsible ? "hidden @[22rem]:inline" : "";

  return (
    <button
      onClick={() => (active ? toggleShuffle() : shuffleQueue(tracks))}
      aria-pressed={active}
      aria-label={active ? "Shuffling" : label}
      data-spring
      className={`grid min-h-12 items-center rounded-full border px-4 py-2.5 text-sm font-semibold hover:scale-105 sm:px-5 ${
        active
          ? "border-accent bg-accent/15 text-accent"
          : "border-border text-text hover:border-accent hover:text-accent"
      }`}
    >
      <span className={face(!active)} aria-hidden>
        <Shuffle size={16} />
        <span className={word}>{label}</span>
      </span>
      <span className={face(active)} aria-hidden>
        <Shuffle size={16} />
        <span className={word}>Shuffling</span>
      </span>
    </button>
  );
}
