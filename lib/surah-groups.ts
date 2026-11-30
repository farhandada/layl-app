/**
 * Which rows of a reciter's list are one surah in several recordings, so they
 * read as one block: the number once, no line between them (TrackList's
 * `numberOnce`; the owner's pick, look 3 of mockups/reciter-page/quiet.png,
 * Nov 30 2026: "2 Al-Baqarah" three rows running was the thing in the way).
 *
 * A run is neighbours in the list, not every recording of the surah: the
 * list arrives in the Qur'an's order (TRACK_ORDER, lib/queries.ts).
 *
 * A row still waiting for review is never in a run, and ends one: its surah
 * is a guess, and joining it to the rows above would show the guess as
 * fact. A wrong label is worse than no label.
 */
export type SurahRun = { start: number; size: number };

export function surahRuns(
  tracks: { surahNumber: number | null; needsReview?: boolean | null }[],
): Map<number, SurahRun> {
  const runs = new Map<number, SurahRun>();
  let start = 0;
  for (let i = 1; i <= tracks.length; i++) {
    const a = tracks[start];
    const b = tracks[i];
    const same = b && a.surahNumber !== null && !a.needsReview && !b.needsReview && b.surahNumber === a.surahNumber;
    if (same) continue;
    if (i - start >= 2) {
      const run = { start, size: i - start };
      for (let j = start; j < i; j++) runs.set(j, run);
    }
    start = i;
  }
  return runs;
}
