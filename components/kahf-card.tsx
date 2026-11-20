"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import SurahArabic from "@/components/surah-arabic";
import { progressOf, TrackCover, useResumeThenReciter } from "@/components/track-shelf";
import type { PlayerTrack } from "@/lib/types";

/**
 * Friday's Al-Kahf on Home: one card, one tap (the owner's pick, Nov 2026).
 *
 * It was a shelf of eight reciters' Al-Kahf for two days. A shelf asks which
 * reciter, and on a Friday the question is only whether you have read it yet,
 * so the server picks one (getKahfCard: the one you are partway through, else
 * your most-listened reciter's) and the card plays it. It is the one tinted
 * card on Home because it is the one thing there with a day attached.
 */
export default function KahfCard({ track }: { track: PlayerTrack }) {
  const { current, isPlaying, lastPositionOf } = usePlayer();
  const play = useResumeThenReciter();
  const playing = current?.id === track.id && isPlaying;
  const { partway, percent, label } = progressOf(track, lastPositionOf(track.id));
  return (
    <button
      onClick={() => play(track)}
      aria-label={`${playing ? "Pause" : partway ? "Resume" : "Play"} Al-Kahf, ${track.reciterName}`}
      className="relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/20 via-surface to-surface p-4 text-left transition active:scale-[0.99]"
    >
      <TrackCover track={track} eager className="h-16 w-16 shrink-0 rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold tracking-[0.18em] text-accent uppercase">Jumu&apos;ah</span>
        <span className="mt-0.5 flex items-baseline gap-2">
          <span className="text-lg leading-tight font-semibold">Al-Kahf</span>
          <SurahArabic number={18} className="text-lg text-muted" />
        </span>
        <span className="mt-0.5 block truncate text-sm text-muted">{track.reciterName}</span>
        {/* Time left under the bar, not beside the name: on one line a long
            name cut it to "6:40 l…" at 375px. */}
        {partway && (
          <>
            <span className="mt-2 block h-1 w-full overflow-hidden rounded-full bg-surface-2">
              <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
            </span>
            <span className="mt-1 block text-xs text-muted tabular-nums">{label}</span>
          </>
        )}
      </span>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-black">
        {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
      </span>
    </button>
  );
}
