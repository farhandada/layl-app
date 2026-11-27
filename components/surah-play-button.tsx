"use client";

import { Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import { useResumeThenReciter } from "@/components/track-shelf";
import { SURAH_NAMES } from "@/lib/surahs";
import type { PlayerTrack } from "@/lib/types";

/**
 * A surah page's green Play, as on an album page in Spotify (the owner's
 * pick, Nov 2026). It plays the first recording — the list starts with your
 * reciters — from where you left it, then that reciter's following surahs,
 * the same as tapping the row. Not every reciter's version back to back:
 * nobody opens Al-Kahf to hear it ten times over.
 */
export default function SurahPlayButton({ tracks }: { tracks: PlayerTrack[] }) {
  const { current, isPlaying, toggle, setOrigin } = usePlayer();
  const play = useResumeThenReciter();
  const first = tracks[0];
  if (!first) return null;
  const playingHere = isPlaying && current !== null && tracks.some((t) => t.id === current.id);
  return (
    <button
      onClick={() => {
        if (playingHere) return toggle();
        play(first);
        if (first.surahNumber) {
          setOrigin({ trackId: first.id, kind: "surah", name: SURAH_NAMES[first.surahNumber - 1] });
        }
      }}
      aria-label={playingHere ? "Pause" : `Play ${first.reciterName}`}
      // One width for both words: sized to its label, "Pause" was 14px wider
      // than "Play", and the button and Shuffle beside it jumped sideways
      // the moment a recitation started (seen in the Simulator, Nov 27 2026).
      className="flex min-h-12 min-w-[124px] shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-black transition active:scale-95"
    >
      {playingHere ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
      {playingHere ? "Pause" : "Play"}
    </button>
  );
}
