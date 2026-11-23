"use client";

import TrackList from "@/components/track-list";
import { followingSurahs } from "@/lib/following-surahs";
import { usePlayer } from "@/components/player-provider";
import { SURAH_NAMES } from "@/lib/surahs";
import type { PlayerTrack } from "@/lib/types";

/**
 * A surah page's list. Its rows are one surah by every reciter, so "the rest
 * of this list" — what a list queues behind a tap everywhere else — was the
 * same surah ten times over: tap Abdulbasit's Al-Mulk and Abu Bakr's Al-Mulk
 * came next, then Al-Ajmy's (found Nov 2026). A tap plays that recitation
 * and then its reciter's next surahs, the way resuming from Home does.
 */
export default function SurahTrackList({ tracks }: { tracks: PlayerTrack[] }) {
  const { continueAfter, setOrigin, current } = usePlayer();
  return (
    <TrackList
      tracks={tracks}
      byReciter
      queueFor={(track) => [track]}
      onPlay={(track) => {
        // TrackList plays after this returns; a tap on the one already
        // loaded only pauses it, and its origin stands as it was.
        if (current?.id !== track.id && track.surahNumber) {
          queueMicrotask(() =>
            setOrigin({ trackId: track.id, kind: "surah", name: SURAH_NAMES[track.surahNumber! - 1] }),
          );
        }
        fetch(`/api/reciters/${track.reciterId}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { tracks: PlayerTrack[] } | null) => {
            if (data) continueAfter(track.id, followingSurahs(track, data.tracks));
          })
          .catch(() => {});
      }}
    />
  );
}
