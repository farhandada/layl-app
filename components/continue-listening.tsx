"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import SurahArabic from "@/components/surah-arabic";
import { progressOf, TrackCover, TrackShelf, useHeardOf, useResumeThenReciter } from "@/components/track-shelf";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * The other recitations in progress, under Home's night card. The one you
 * were last in is the card's own play pill (components/home-play.tsx); until
 * Nov 26 2026 it was a full-width card here with these under it.
 */
export default function AlsoInProgress({ tracks }: { tracks: PlayerTrack[] }) {
  const { current, isPlaying } = usePlayer();
  const heardOf = useHeardOf();
  const play = useResumeThenReciter();

  if (tracks.length === 0) return null;
  if (tracks.length <= ROWS_UP_TO) {
    return (
      <ul className="space-y-2">
        {tracks.map((track) => (
          <li key={track.id}>
            <ResumeRow
              track={track}
              {...heardOf(track)}
              playing={current?.id === track.id && isPlaying}
              onPlay={() => play(track)}
            />
          </li>
        ))}
      </ul>
    );
  }
  // The first card is in view on a phone when Home paints.
  return <TrackShelf tracks={tracks} eagerFirst small />;
}

/**
 * Up to this many, the others in progress are rows; past it, the sideways
 * strip. One card left most of the row empty on a 402pt phone and two still
 * left about 100 (the owner, Nov 22 2026: "fix the also in progress empty
 * space"); three fill it and a fourth peeks in, which is what says the strip
 * scrolls.
 */
const ROWS_UP_TO = 2;

/**
 * One of the others in progress, as a row. The whole row is the target.
 */
export function ResumeRow({
  track,
  heard,
  length,
  playing,
  onPlay,
  line,
}: {
  track: PlayerTrack;
  heard?: number;
  /** The grey line in place of reciter and time, where the reciter goes without saying (their own page). */
  line?: string;
  /** The player's own length, for the one loaded with none stored. */
  length?: number;
  playing: boolean;
  onPlay: () => void;
}) {
  const { partway, percent, label: time } = progressOf(track, heard, length);
  const label = line ?? time;
  return (
    <button
      onClick={onPlay}
      className="group flex w-full items-center gap-3 rounded-xl bg-surface p-2 text-left transition active:scale-[0.99]"
      aria-label={`${playing ? "Pause" : partway ? "Resume" : "Play"} ${trackDisplayTitle(track)}, ${track.reciterName}, ${label}`}
    >
      <TrackCover track={track} eager className="h-14 w-14 shrink-0 rounded-lg" />
      <span className="min-w-0 flex-1">
        {/* The Arabic beside the title, as on every recitation row. */}
        <span className={`flex items-baseline gap-2 text-sm font-semibold ${playing ? "text-accent" : ""}`}>
          <span className="truncate">{trackDisplayTitle(track)}</span>
          <SurahArabic number={track.surahNumber} className="text-base font-normal text-muted" />
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted">
          {line ?? `${track.reciterName}${time ? ` · ${time}` : ""}`}
        </span>
        {partway && (
          <span className="mt-2 block h-1 w-full overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
          </span>
        )}
      </span>
      {/* 40px drawn inside the row's 72px height, which is the target. */}
      <span className="mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-black transition group-hover:scale-105">
        {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
      </span>
    </button>
  );
}
