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
 * Highest a boosted track may peak, in dBTP.
 *
 * Loudness and headroom are different measurements and a track can be low on
 * one while being high on the other. Maher's Al-Fatihah measures -19.51 LUFS,
 * which asks for +3.51 dB, but it already peaks at -3.05 dBFS — applying the
 * full lift would put it at +0.46 and clip. Levelling on loudness alone
 * distorts exactly the quiet tracks it is trying to rescue.
 */
export const PEAK_CEILING_DBTP = -1;

/**
 * How much to lift or cut a track at playback, in dB.
 *
 * Null loudness has to read as "leave it alone" rather than "assume it's
 * quiet": a track played at a guessed gain is worse than one played as it
 * arrived, and most of this library was never measured.
 *
 * A lift is capped at the headroom the recording actually has. Cuts are left
 * alone — turning a track down can't clip it — and the cap only ever shrinks a
 * boost toward zero, never flips it into an attenuation the loudness didn't
 * ask for. With no peak measurement the track is boosted not at all rather
 * than blindly, since a clipped track sounds worse than an uneven one.
 */
export function gainDbFor(
  loudnessLufs: number | null | undefined,
  truePeakDb?: number | null,
): number {
  if (loudnessLufs === null || loudnessLufs === undefined) return 0;

  const wanted = Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, TARGET_LUFS - loudnessLufs));
  if (wanted <= 0) return Number(wanted.toFixed(2));

  if (truePeakDb === null || truePeakDb === undefined) return 0;
  const headroom = Math.max(0, PEAK_CEILING_DBTP - truePeakDb);
  return Number(Math.min(wanted, headroom).toFixed(2));
}

/** dB to the linear multiplier a gain node wants. 0 dB is 1, unchanged. */
export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * The gain actually applied at playback, which is never a lift.
 *
 * Boosting above unity needs a Web Audio gain node, and on iOS routing the
 * audio element through an AudioContext ends background playback: the context
 * is suspended the moment Safari is backgrounded or the screen locks, and a
 * suspended context outputs silence. On a library used almost entirely from a
 * phone, audio that stops at the lock screen is a worse failure than a quiet
 * track, so the element's own `volume` does the levelling instead — and that
 * can only attenuate.
 *
 * Most of what levelling was for survives: the loud studio downloads still come
 * down toward TARGET_LUFS, which is what made them jarring next to everything
 * else. A soft phone capture now plays at its own level rather than being
 * lifted to meet them. Same direction as Spotify's normalisation, which pulls
 * loud masters down rather than pushing quiet ones up.
 */
export function playbackGainDb(
  loudnessLufs: number | null | undefined,
  truePeakDb?: number | null,
): number {
  return Math.min(0, gainDbFor(loudnessLufs, truePeakDb));
}

/**
 * What to assign to HTMLMediaElement.volume for a track: 0–1, where 1 is the
 * file's own level. Unmeasured tracks land on exactly 1 and play untouched.
 */
export function playbackVolumeFor(
  loudnessLufs: number | null | undefined,
  truePeakDb?: number | null,
): number {
  return dbToLinear(playbackGainDb(loudnessLufs, truePeakDb));
}
