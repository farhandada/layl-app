"use client";

import { usePlayer } from "@/components/player-provider";
import { ResumeRow } from "@/components/continue-listening";
import { placeIn, type LastPlayed } from "@/lib/reciter-place";
import type { PlayerTrack } from "@/lib/types";

/**
 * "Up next" on a reciter's page: your bookmark in their recitations (the
 * owner's pick, Dec 12 2026, of the reciter page over Home). The one after
 * the last you finished, or the one you left partway, from where you left
 * it; then the rest of the page's list plays on after it, so working through
 * a reciter in order is one tap a session. Hidden with nothing to offer
 * (never played them, or finished their last).
 */
export default function ReciterPlace({ tracks, last }: { tracks: PlayerTrack[]; last: LastPlayed | null }) {
  const { playQueue, current, isPlaying, toggle, lastPositionOf } = usePlayer();
  const place = placeIn(tracks, last);
  if (!place) return null;
  const { track, index, startAt, partway } = place;
  const playing = current?.id === track.id && isPlaying;
  // What this phone heard since the page was drawn, when it has, as Home's rows do.
  // The next one starts from the top, and says its length.
  const heard = partway ? lastPositionOf(track.id) ?? startAt : 0;

  return (
    <section className="relative z-10 mb-6">
      <h2 className="mb-2 px-1 text-xl font-bold tracking-tight">Up next</h2>
      <ResumeRow
        track={track}
        heard={heard}
        playing={playing}
        onPlay={() => {
          if (current?.id === track.id) return toggle();
          playQueue(tracks, index, heard);
        }}
      />
    </section>
  );
}
