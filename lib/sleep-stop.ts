/**
 * Where the sleep timer stops: between two ayat, never in the middle of one.
 *
 * Until Nov 30 2026 "30 minutes" paused at 30:00 wherever the reciter was,
 * usually mid-ayah — the same thing the cut gate refuses to do to a stored
 * file, done to someone falling asleep. The owner chose a revamp over
 * deleting it: when the time is up, the ayah under way finishes and playback
 * stops in the pause after it.
 *
 * Pure, so it can be tested without audio (`pnpm test:sleep-stop`). Times are
 * edited time, as `/api/tracks/[id]/ayat` returns them.
 *
 * A stretch the timeline doesn't account for is treated as recitation. The
 * gaps in production timelines held an ayah recited a second time more often
 * than silence (lib/gap-skip.ts, Nov 21 2026: twelve of twelve heard between
 * two ayat), so a gap is only a place to stop just after a timed ayah ends —
 * deeper in, it may be a repeat, and the player waits for the next timed end.
 */

export type SleepAyah = { startSeconds: number; endSeconds: number };

export type SleepStop =
  /** In the pause after an ayah (or before anything has begun): stop now. */
  | { kind: "now" }
  /** An ayah is under way: stop at this time, inside the pause after it. */
  | { kind: "at"; seconds: number }
  /** Nothing timed is left to finish on: let the recitation end. */
  | { kind: "end" };

/**
 * Ayat closer than this are said in one breath (the reciter running on
 * without a waqf). There is no pause between them to stop in, so they are
 * finished together.
 */
export const RUN_ON_SECONDS = 0.15;

/**
 * How far into the pause the stop lands: half of it, at most this. Measured
 * ends can come a little before the last letter's tail fades, and murattal
 * reciters pause 0.5-1.5s between ayat, so 0.4s is past the tail and well
 * before the next ayah's first sound.
 */
export const STOP_INTO_PAUSE_SECONDS = 0.4;

/**
 * Within this of a timed end, the player is in that ayah's pause and can stop
 * at once. Later in a gap it can't know what is being said (see above).
 * Safari's timeupdate comes every quarter second or so; this is two of them
 * past the stop point, so a check that misses the exact moment still lands.
 */
export const JUST_ENDED_SECONDS = 0.9;

type Run = { start: number; end: number };

/** The ayat as stretches of continuous recitation, in order. */
function runsOf(ayat: SleepAyah[]): Run[] {
  const sorted = ayat
    .filter((a) => Number.isFinite(a.startSeconds) && Number.isFinite(a.endSeconds) && a.endSeconds > a.startSeconds)
    .sort((a, b) => a.startSeconds - b.startSeconds);
  const runs: Run[] = [];
  for (const a of sorted) {
    const last = runs[runs.length - 1];
    // Overlapping (a repeat timed as its own pass) or run on: one stretch.
    if (last && a.startSeconds - last.end < RUN_ON_SECONDS) {
      last.end = Math.max(last.end, a.endSeconds);
    } else {
      runs.push({ start: a.startSeconds, end: a.endSeconds });
    }
  }
  return runs;
}

function stopAfter(run: Run, next: Run | undefined): number {
  const pause = next ? next.start - run.end : Infinity;
  return run.end + Math.min(STOP_INTO_PAUSE_SECONDS, pause / 2);
}

/**
 * Where to stop, for a timer that has run out at `time`. Null when there is
 * no timeline to go by: the caller stops on the clock, as before.
 */
export function sleepStop(ayat: SleepAyah[] | null, time: number): SleepStop | null {
  if (!ayat) return null;
  const runs = runsOf(ayat);
  if (runs.length === 0) return null;

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    const prev = runs[i - 1];
    if (time < run.start) {
      // Before the first timed ayah: the opening (isti'adha, an untimed
      // Basmala) is not an ayah, and nothing of the surah has begun.
      if (!prev) return { kind: "now" };
      if (time - prev.end <= JUST_ENDED_SECONDS) return { kind: "now" };
      // Deep in an untimed stretch: maybe a repeat. Finish the next one.
      return { kind: "at", seconds: stopAfter(run, runs[i + 1]) };
    }
    if (time < run.end) return { kind: "at", seconds: stopAfter(run, runs[i + 1]) };
  }

  const last = runs[runs.length - 1];
  return time - last.end <= JUST_ENDED_SECONDS ? { kind: "now" } : { kind: "end" };
}
