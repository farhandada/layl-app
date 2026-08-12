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
 * whole channel archive — from becoming an hour-plus of storage and transcode
 * before anyone notices. The longest genuine recording in the library is 58
 * minutes, so an hour clears real Taraweeh recordings with a little room.
 *
 * Link imports are deliberately not capped by this. They arrive already
 * identified and are the route a multi-hour recitation legitimately comes in
 * through.
 */
export const MAX_UPLOAD_SECONDS = 60 * 60;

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

/** "1h 5m", for telling someone how far over the limit they are. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total - hours * 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

/** The message shown when a recording runs past the limit. */
export function tooLongMessage(seconds: number): string {
  return `This recording is ${formatDuration(seconds)}. Uploads can't be longer than ${formatDuration(
    MAX_UPLOAD_SECONDS,
  )} — split it up, or add it with a link instead.`;
}
