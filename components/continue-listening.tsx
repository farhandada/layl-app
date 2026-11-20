"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import SurahArabic from "@/components/surah-arabic";
import { progressOf, TrackCover, TrackShelf, useResumeThenReciter } from "@/components/track-shelf";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

export default function ContinueListening({
  tracks,
}: {
  tracks: PlayerTrack[];
}) {
  const { current, isPlaying, lastPositionOf } = usePlayer();
  const play = useResumeThenReciter();

  if (tracks.length === 0) return null;

  const [first, ...rest] = tracks;

  return (
    <>
      <ResumeHero
        track={first}
        heard={lastPositionOf(first.id)}
        playing={current?.id === first.id && isPlaying}
        onPlay={() => play(first)}
      />
      {rest.length > 0 && (
        <>
          {/* Its own heading: straight under the big card, the strip read
              as more of the same thing rather than other recitations. */}
          <h3 className="mt-6 text-sm font-semibold text-muted">Also in progress</h3>
          {/* The first card is in view on a phone when Home paints. */}
          <TrackShelf tracks={rest} eagerFirst className="mt-3" />
        </>
      )}
    </>
  );
}

/**
 * The recitation you were last in, full width, at the top of Home.
 *
 * Home is opened, almost every time, to carry on with one recitation — and
 * until Nov 2026 that one sat in a strip of six same-size cards, under a
 * bright "Shuffle library" pill that out-shouted it (Impeccable's critique of
 * Home put this first). So the most recent gets the page's one large play
 * button, and the rest stay in the strip below it. The whole card is the
 * target, not only the button: a thumb lands anywhere on it.
 */
function ResumeHero({
  track,
  heard,
  playing,
  onPlay,
}: {
  track: PlayerTrack;
  heard: number | undefined;
  playing: boolean;
  onPlay: () => void;
}) {
  const { percent, label } = progressOf(track, heard);
  return (
    <button
      onClick={onPlay}
      className="group flex w-full items-center gap-4 rounded-2xl bg-surface p-3 text-left transition active:scale-[0.99]"
      aria-label={`${playing ? "Pause" : "Resume"} ${trackDisplayTitle(track)}, ${label}`}
    >
      <TrackCover track={track} eager className="h-[88px] w-[88px] shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-base leading-snug font-semibold">
          {trackDisplayTitle(track)}
        </span>
        <SurahArabic number={track.surahNumber} className="mt-1 block text-left text-lg text-muted" />
        <span className="mt-0.5 block truncate text-sm text-muted">{track.reciterName}</span>
        <span className="mt-3 block h-1 w-full overflow-hidden rounded-full bg-surface-2">
          <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
        </span>
        <span className="mt-1.5 block text-xs text-muted tabular-nums">{label}</span>
      </span>
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent text-black transition group-hover:scale-105">
        {playing ? (
          <Pause size={22} fill="currentColor" />
        ) : (
          <Play size={22} fill="currentColor" className="ml-0.5" />
        )}
      </span>
    </button>
  );
}
