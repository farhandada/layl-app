import type { PlayerTrack } from "@/lib/types";

/**
 * What comes after `track` in its reciter's recitations, in Qur'an order:
 * later surahs, and later parts of the same surah where a long one is split
 * (Al-Baqarah 1-53, then 54-…). Sorted here rather than trusted from the
 * server, which orders a surah's parts by title, and "(100-" sorts before
 * "(54-". A track with no surah has no "next", so nothing follows it.
 *
 * What a tap on Home or a surah page queues behind the recitation it starts,
 * the way an album carries on — the owner's pick (Nov 2026) over stopping, or
 * over moving on to the next half-finished recitation.
 */
export function followingSurahs(track: PlayerTrack, tracks: PlayerTrack[]): PlayerTrack[] {
  const surah = track.surahNumber;
  if (!surah) return [];
  const end = track.ayahEnd ?? Infinity;
  return tracks
    .filter(
      (t) =>
        t.id !== track.id &&
        t.surahNumber !== null &&
        (t.surahNumber > surah || (t.surahNumber === surah && (t.ayahStart ?? 0) > end)),
    )
    .sort((a, b) => a.surahNumber! - b.surahNumber! || (a.ayahStart ?? 0) - (b.ayahStart ?? 0));
}
