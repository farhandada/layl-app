"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import ReciterAvatar from "@/components/reciter-avatar";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";

export default function ContinueListening({
  tracks,
}: {
  tracks: PlayerTrack[];
}) {
  const { playQueue, current, isPlaying, toggle } = usePlayer();

  if (tracks.length === 0) return null;

  return (
    // Horizontal scroll keeps this to one row however many are queued up.
    //
    // `scroll-px` has to match the padding. The strip bleeds to both screen
    // edges and holds its inset as padding, but a snap position is measured
    // against the scrollport, which starts outside that padding — so the
    // mandatory snap on load pulled the first card flush to the edge of the
    // screen and ate the inset, leaving it out of line with the heading above
    // it. Scroll padding is what moves the snap line in to meet it.
    <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:-mx-8 md:scroll-px-8 md:px-8">
      {tracks.map((track, i) => {
        const position = track.resumePositionSeconds ?? 0;
        const total = track.durationSeconds || 0;
        const percent = total > 0 ? Math.min((position / total) * 100, 100) : 0;
        const remaining = total > 0 ? Math.max(total - position, 0) : 0;
        const isCurrent = current?.id === track.id;

        return (
          // Narrow enough that a third card peeks in at the right edge on a
          // phone — at w-40 two filled the row exactly and the strip read as
          // static, hiding the fact that it scrolls.
          <li key={track.id} className="w-32 shrink-0 snap-start">
            <button
              onClick={() =>
                isCurrent ? toggle() : playQueue([track], 0, position)
              }
              className="group w-full text-left"
              aria-label={
                isCurrent && isPlaying
                  ? `Pause ${trackDisplayTitle(track)}`
                  : `Resume ${trackDisplayTitle(track)}`
              }
            >
              <span className="relative block">
                {track.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={track.coverUrl}
                    alt=""
                    /*
                     * The top strip of home, so these are the one set of
                     * pictures on the page worth fetching eagerly — see the
                     * `priority` note in components/reciter-avatar.tsx. Only
                     * the first two are in view on a phone; the rest of the
                     * strip is scrolled to, so it loads on demand.
                     */
                    loading={i < 2 ? "eager" : "lazy"}
                    decoding="async"
                    className="aspect-square w-full rounded-xl object-cover"
                  />
                ) : (
                  <ReciterAvatar
                    name={track.reciterName}
                    src={track.reciterPhotoUrl}
                    priority={i < 2}
                    className="aspect-square w-full rounded-xl"
                  />
                )}

                <span className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full bg-accent text-black shadow-lg transition group-hover:scale-105">
                  {isCurrent && isPlaying ? (
                    <Pause size={15} fill="currentColor" />
                  ) : (
                    <Play size={15} fill="currentColor" className="ml-0.5" />
                  )}
                </span>
              </span>

              <span className="mt-2 block truncate text-sm font-medium">
                {trackDisplayTitle(track)}
              </span>
              <span className="block truncate text-xs text-muted">
                {track.reciterName}
              </span>

              <span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-surface-2">
                <span
                  className="block h-full bg-accent"
                  style={{ width: `${percent}%` }}
                />
              </span>
              <span className="mt-1 block text-[11px] text-muted">
                {/* Duration is unknown until the track has been played once. */}
                {total > 0
                  ? remaining > 0
                    ? `${formatTime(remaining)} left`
                    : "Almost done"
                  : `${formatTime(position)} in`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
