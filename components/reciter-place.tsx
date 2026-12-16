"use client";

import { usePlayer } from "@/components/player-provider";
import { ResumeRow } from "@/components/continue-listening";
import { progressOf } from "@/components/track-shelf";
import { placeIn, type LastPlayed } from "@/lib/reciter-place";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * "Continue" on a reciter's page: your bookmark in their recitations (the
 * owner's pick, Dec 12 2026, of the reciter page over Home; renamed from
 * "Up next" Dec 16, which read as a queue). Its grey line says where the
 * bookmark comes from, as a TV app's series button does: "Left at 12:30",
 * or "After Al-Baqarah" once that one was finished. Last played lives here,
 * never as a second row: left partway it is this row, finished it is spent. The one after
 * the last you finished, or the one you left partway, from where you left
 * it; then the rest of the page's list plays on after it, so working through
 * a reciter in order is one tap a session. Hidden with nothing to offer
 * (never played them, or finished their last).
 */
export default function ReciterPlace({ tracks, last }: { tracks: PlayerTrack[]; last: LastPlayed | null }) {
  const { playQueue, current, isPlaying, toggle, lastPositionOf } = usePlayer();
  const place = placeIn(tracks, last);
  if (!place) return null;
  const { track, index, startAt, partway, after } = place;
  const playing = current?.id === track.id && isPlaying;
  // What this phone heard since the page was drawn, when it has, as Home's rows do.
  // The next one starts from the top, and says its length.
  const heard = partway ? lastPositionOf(track.id) ?? startAt : 0;
  // Under PARTWAY_FROM_SECONDS it reads as not started, as the bar does.
  const { partway: shown, label: time } = progressOf(track, heard);
  const line = shown
    ? `Left at ${formatTime(heard)}`
    : after
      ? `After ${trackDisplayTitle(after)}${time ? ` · ${time}` : ""}`
      : time || undefined;

  return (
    <section className="relative z-10 mb-6">
      <h2 className="mb-2 px-1 text-xl font-bold tracking-tight">Continue</h2>
      <ResumeRow
        track={track}
        heard={heard}
        line={line}
        playing={playing}
        onPlay={() => {
          if (current?.id === track.id) return toggle();
          playQueue(tracks, index, heard);
        }}
      />
    </section>
  );
}
