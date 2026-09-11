/**
 * What an uploaded file is allowed to be, in one place.
 *
 * Imported by the Add form as well as the upload route: the form checks these
 * before sending so a rejection costs a moment rather than the minutes it takes
 * to push a 300MB file up and be told no. The server checks them again, because
 * the form's copy is a courtesy and not the rule.
 *
 * Client-safe on purpose — no node imports here.
 */

/**
 * Longest recording that may be uploaded.
 *
 * A ceiling, not a measurement: it exists to keep a stray file — a podcast, a
 * whole channel archive — from becoming hours of storage and transcode before
 * anyone notices.
 *
 * Raised from one hour in Aug 2026. The old bound was reasoned from the longest
 * recording already in the library (58 minutes) rather than from the thing
 * people actually record on a phone: Taraweeh with twenty rakah and witr runs
 * past two hours, and qiyam in the last ten nights longer still. An hour
 * refused exactly that, and the refusal told you to "add it with a link
 * instead" — advice that means nothing for audio you recorded yourself, which
 * has no link. Three hours clears a full night with room.
 *
 * What actually bounds the cost is MAX_UPLOAD_BYTES below and the recitation
 * gate, which samples three minutes regardless of length. Transcription is the
 * other cost and it is linear and backgrounded: measured at ~1.2s per minute of
 * audio on an M4, so a two-and-a-half hour recording is about three minutes of
 * analysis while the form stays usable.
 *
 * Link imports are deliberately not capped by this at all.
 */
export const MAX_UPLOAD_SECONDS = 3 * 60 * 60;

/** Largest file the upload route will accept, in bytes. */
export const MAX_UPLOAD_BYTES = 300 * 1024 * 1024;

export const ALLOWED_UPLOAD_EXTENSIONS = [
  ".mp3",
  ".m4a",
  ".aac",
  ".ogg",
  ".opus",
  ".wav",
] as const;

/**
 * Video containers the upload route will also take, purely as a carrier for
 * audio it doesn't otherwise have a way to reach.
 *
 * The one real source: some recitation only plays back inside another app
 * with no way to save the audio out of it, so the only way to capture it is a
 * phone screen recording — video nobody wants, audio nobody has another way
 * to get. The route extracts the audio track and throws the rest away before
 * anything is stored; see extractAudioTrack in lib/video-audio.ts.
 */
export const ALLOWED_UPLOAD_VIDEO_EXTENSIONS = [".mov", ".mp4", ".m4v"] as const;

/** "1h 5m", for telling someone how far over the limit they are. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total - hours * 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

/**
 * The message shown when a recording runs past the limit.
 *
 * No longer suggests adding it with a link: at three hours the file in hand is
 * almost certainly one somebody recorded themselves, and there is no link to
 * offer. Splitting it is the advice that can actually be followed.
 */
export function tooLongMessage(seconds: number): string {
  return `This recording is ${formatDuration(seconds)}. Uploads can't be longer than ${formatDuration(
    MAX_UPLOAD_SECONDS,
  )} — split it into parts and add them one at a time.`;
}
