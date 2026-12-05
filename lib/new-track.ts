/**
 * Which rows say "New" (the owner's pick, 1 of the Dec 5 2026 sketches:
 * green "New" at the end of the grey line, beside where "Full surah" sits).
 *
 * New means it went into the library in the last three days and *you*
 * haven't played it — the way a podcast app marks an unplayed episode.
 * Counted from `publishedAt`, not `createdAt`: an import is a draft until
 * someone reviews it, often for days, and counting from its creation it
 * would have been "new" while nobody could see it and old once they could.
 *
 * Played is the listener's own TrackState row (lib/queries.ts), never
 * anyone else's.
 *
 * A list where many rows are new marks none: a full mushaf goes live in
 * one go (Hassan Saleh's 114, Dec 4 2026) and "New" on every row of his
 * page tells nobody anything. Home's Recently added shows four, so a batch
 * still says New there.
 *
 * Client-safe: TrackList asks it with the phone's clock, so a row saved on
 * the phone (Search's recents) stops saying New on time too.
 */
import type { PlayerTrack } from "./types";

export const NEW_FOR_MS = 3 * 24 * 60 * 60 * 1000;

/** More new rows than this in one list and none of them is marked. */
export const MAX_NEW_MARKS = 5;

type Row = Pick<PlayerTrack, "id" | "publishedAtMs" | "heardByYou" | "isDraft">;

export function isNewTrack(track: Row, now: number): boolean {
  if (track.isDraft || track.heardByYou !== false) return false;
  const at = track.publishedAtMs;
  if (typeof at !== "number") return false;
  return now - at >= 0 ? now - at < NEW_FOR_MS : true;
}

export function newMarks(tracks: Row[], now: number): Set<string> {
  const ids = new Set(tracks.filter((t) => isNewTrack(t, now)).map((t) => t.id));
  return ids.size > MAX_NEW_MARKS ? new Set() : ids;
}

/**
 * A page made of several short lists (a reciter's Popular over their full
 * list) is judged as a whole: each list alone held few enough to mark, and
 * Hassan Saleh's page said New on all of Popular the day his 133 went live.
 */
export function tooManyNew(tracks: Row[], now = Date.now()): boolean {
  return tracks.filter((t) => isNewTrack(t, now)).length > MAX_NEW_MARKS;
}
