/**
 * The loudness numbers, split out so the player can import them.
 *
 * lib/audio-loudness.ts does the measuring and spawns ffmpeg, which makes it
 * server-only; this half is arithmetic and runs anywhere. Same division as
 * lib/edit-map.ts and lib/audio-edit.ts, and for the same reason.
 */

/**
 * What everything is levelled to, in LUFS.
 *
 * Apple Music's figure rather than Spotify's -14. Recitation is spoken-word
 * dynamics rather than mastered music, and the quieter target leaves room to
 * lift a soft phone capture without pulling the loud studio downloads down to
 * meet it. Measured across this library: -17.96 on an Abdulbasit download,
 * -13.23 on a Yasser Al-Dosari one, so even the seeded recitations sit nearly
 * 5 dB apart and the target has to land between them.
 */
export const TARGET_LUFS = -16;

/**
 * Gain is clamped so one bad measurement can't blow out the speakers.
 *
 * A near-silent recording measures very low and would otherwise ask for +40 dB,
 * which amplifies its hiss rather than its recitation. Beyond about 12 dB there
 * is nothing worth recovering.
 */
export const MAX_GAIN_DB = 12;
export const MIN_GAIN_DB = -12;

/**
 * How much to lift or cut a track at playback, in dB.
 *
 * Null loudness has to read as "leave it alone" rather than "assume it's
 * quiet": a track played at a guessed gain is worse than one played as it
 * arrived, and most of this library was never measured.
 */
export function gainDbFor(loudnessLufs: number | null | undefined): number {
  if (loudnessLufs === null || loudnessLufs === undefined) return 0;
  const raw = TARGET_LUFS - loudnessLufs;
  return Number(Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, raw)).toFixed(2));
}

/** dB to the linear multiplier a gain node wants. 0 dB is 1, unchanged. */
export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}
