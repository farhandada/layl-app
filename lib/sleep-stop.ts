/**
 * Where the sleep timer stops, once its time is up: inside the next measured
 * quiet after a section's last ayah (lib/sleep-stops.ts measures them, at
 * home, and `/ayat` serves them in edited time). Never inside an ayah, never
 * on one that needs the next to be read rightly.
 *
 * Until Nov 30 2026 "30 minutes" paused at 30:00 wherever the reciter was,
 * usually mid-ayah. The owner asked for a revamp; the first version stopped
 * after the ayah under way, and they raised the bar the same evening: it
 * must finish "at an ayah that's permissible to finish at" — a section end
 * (lib/quran-sections.ts). Where that is in the audio is measured, not
 * guessed (lib/sleep-stops.ts says why a guess fails four times in ten).
 *
 * **Where it can't be shown safe, it doesn't stop early**: a recording not
 * yet measured, or with no measured stop left, plays to its end.
 *
 * Pure, so it can be tested without audio (`pnpm test:sleep-stop`).
 */

/** A measured quiet after a section's last ayah, in edited time. */
export type SleepStopStretch = { fromSeconds: number; toSeconds: number };

export type SleepStop =
  /** Inside a stop's quiet: stop now. */
  | { kind: "now" }
  /** Play on to this time, inside the next stop's quiet. */
  | { kind: "at"; seconds: number }
  /** No stop ahead: let the recitation end. */
  | { kind: "end" };

/**
 * How far into a stretch to aim. The phone's timer is a few tens of ms late
 * at worst; the stretch is a quarter second at least, already held off the
 * last letter's tail and the next breath (lib/sleep-stops.ts).
 */
export const AIM_INTO_SECONDS = 0.1;

export function sleepStop(stops: SleepStopStretch[] | null, time: number): SleepStop {
  if (!stops || stops.length === 0) return { kind: "end" };
  const sorted = stops
    .filter((s) => Number.isFinite(s.fromSeconds) && Number.isFinite(s.toSeconds) && s.toSeconds > s.fromSeconds)
    .sort((a, b) => a.fromSeconds - b.fromSeconds);
  for (const s of sorted) {
    if (time >= s.fromSeconds && time < s.toSeconds) return { kind: "now" };
    if (s.fromSeconds > time) {
      return { kind: "at", seconds: s.fromSeconds + Math.min(AIM_INTO_SECONDS, (s.toSeconds - s.fromSeconds) / 2) };
    }
  }
  return { kind: "end" };
}
