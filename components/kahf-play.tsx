"use client";

import { Pause, Play } from "lucide-react";
import { pill, playCircle } from "@/components/home-play";
import { usePlayer } from "@/components/player-provider";
import ReciterAvatar from "@/components/reciter-avatar";
import { progressOf, useResumeThenReciter } from "@/components/track-shelf";
import { KAHF } from "@/lib/home-shelves";
import { SURAH_NAMES } from "@/lib/surahs";
import type { PlayerTrack } from "@/lib/types";

/**
 * The one play button on Al-Kahf's page: Home's dark pill, in place of the
 * Play and Shuffle every other surah page has (look 1 of
 * mockups/home/part-kahf-page, the owner's pick, Nov 27 2026).
 *
 * Whose it plays, in order: the Al-Kahf sounding now, the one you are partway
 * through, else the first in the list (your reciters come first there). So
 * most Fridays it is one tap back into the recording you already chose, and
 * choosing another is the list under it.
 */
export default function KahfPlay({ tracks }: { tracks: PlayerTrack[] }) {
  const { current, isPlaying, setOrigin, lastPositionOf } = usePlayer();
  const play = useResumeThenReciter();
  const sounding = current?.surahNumber === KAHF ? tracks.find((t) => t.id === current.id) : undefined;
  const track =
    sounding ?? tracks.find((t) => progressOf(t, lastPositionOf(t.id)).partway) ?? tracks[0];
  if (!track) return null;

  const playing = current?.id === track.id && isPlaying;
  const { partway, label } = progressOf(track, lastPositionOf(track.id));
  return (
    <button
      type="button"
      onClick={() => {
        const starting = current?.id !== track.id;
        play(track);
        if (starting) setOrigin({ trackId: track.id, kind: "surah", name: SURAH_NAMES[KAHF - 1] });
      }}
      aria-label={`${playing ? "Pause" : partway ? "Resume" : "Play"} Al-Kahf, ${track.reciterName}${label ? `, ${label}` : ""}`}
      className={pill}
    >
      <ReciterAvatar name={track.reciterName} src={track.reciterPhotoUrl} priority className="h-11 w-11 shrink-0 rounded-full text-sm" />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[16px] font-bold tracking-tight">
          {playing ? "Al-Kahf" : `${partway ? "Resume" : "Play"} Al-Kahf`}
        </span>
        <span className="mt-0.5 block truncate text-[12.5px] text-[#a9b6c4] tabular-nums">
          {track.reciterName}
          {label ? ` · ${label}` : ""}
        </span>
      </span>
      <span className={playCircle}>
        {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
      </span>
    </button>
  );
}
