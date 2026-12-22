/** The flattened shape the player and track lists work with. */
export type PlayerTrack = {
  id: string;
  title: string;
  audioUrl: string;
  coverUrl: string | null;
  /**
   * A signed address for the lock screen's picture — see lib/artwork-url.ts.
   * Optional because queues and recents saved on the phone before it existed
   * are still read; they fall back to the app icon until refreshed.
   */
  artworkUrl?: string | null;
  durationSeconds: number;
  surahName: string | null;
  surahNumber: number | null;
  /** Both null means the whole surah. */
  ayahStart: number | null;
  ayahEnd: number | null;
  reciterId: string;
  reciterName: string;
  /** Used as player artwork when the track itself has no cover. */
  reciterPhotoUrl: string | null;
  /** Seconds of dead air removed from the start, if any. */
  trimOffsetSeconds: number | null;
  /**
   * Measured loudness in LUFS, or null when it was never measured.
   *
   * The player levels against this so tracks don't jump in volume between
   * queue entries. Null has to mean "play it as it is" rather than a guessed
   * level — see gainDbFor in lib/audio-loudness.ts.
   */
  loudnessLufs: number | null;
  /** True peak in dBTP; caps how far a quiet track may be lifted. */
  truePeakDb: number | null;
  /** Whether an untouched original is being kept, so edits can be undone. */
  hasEdits: boolean;
  /**
   * Held out of the library until someone confirms it (publishedAt null).
   * Optional so queues saved on the phone before it existed still load.
   */
  isDraft?: boolean;
  /**
   * When it went into the library (ms), and whether this listener has
   * played it: together they decide the row's "New" (lib/new-track.ts).
   * Optional so rows saved on the phone before they existed still load.
   */
  publishedAtMs?: number | null;
  heardByYou?: boolean;
  /**
   * The untouched download, when one is being kept.
   *
   * The editor works entirely against this: its waveform, its timestamps and
   * its edit map all describe the original, so it has to play the original too.
   * Using audioUrl there desyncs the playhead from the audio the moment a track
   * has been edited once.
   */
  originalAudioUrl: string | null;
  /** Stored edit map, unparsed. Read with parseEditMap from lib/edit-map.ts. */
  editMap: unknown;
  /** How the surah/ayah was determined, and how much to trust it. */
  detectionMethod: "title" | "audio" | "ocr" | "manual" | null;
  detectionConfidence: number | null;
  needsReview: boolean;
  /** Where listening stopped last time, for "Continue listening". */
  resumePositionSeconds?: number | null;
  isFavorite?: boolean;
};

export type ReciterSummary = {
  id: string;
  name: string;
  bio: string | null;
  photoUrl: string | null;
  trackCount: number;
};

/**
 * The title as it should read in the library: "Maryam (16-33)".
 *
 * Composed at render time rather than baked into `title` when the track is
 * created, so the two stay independently editable — changing the ayah range in
 * the edit dialog reflows the label without anyone having to rewrite the title,
 * and the title never drifts out of step with the range it claims.
 *
 * A whole surah is written without a range. "Maryam (1-98)" is the same
 * recording as "Maryam" and only adds noise; the parentheses are there to tell
 * two partial recordings of one surah apart, which is a job they can't do when
 * every track has them.
 */
export function trackDisplayTitle(track: {
  title: string;
  ayahStart: number | null;
  ayahEnd: number | null;
}): string {
  const { title, ayahStart, ayahEnd } = track;

  // Either end may be the one that's set: normalizeAyahRange fills both from a
  // single entry, but a track edited by hand can still arrive half-filled.
  const start = ayahStart ?? ayahEnd;
  const end = ayahEnd ?? ayahStart;
  if (start === null || end === null) return title;

  return start === end ? `${title} (${start})` : `${title} (${start}-${end})`;
}

/** Formats seconds as m:ss (or h:mm:ss past an hour). */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";

  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** One ayah searched for, and the recitations that can open on it. */
export type VerseMatch = {
  surah: number;
  ayah: number;
  name: string;
  tracks: PlayerTrack[];
  /** Where each recitation starts the ayah, by track id. */
  starts: Record<string, number>;
};

/** A surah a search matched, with how many recitations of it there are. */
export type SurahMatch = { number: number; name: string; arabic: string; count: number };

/** One of Library's own things: a playlist, or a reciter you follow. */
export type LibraryItem = {
  kind: "playlist" | "reciter";
  id: string;
  name: string;
  href: string;
  imageUrl: string | null;
  /** A playlist's first few pictures, each different, for its cover. */
  covers?: string[];
  /** Recitations in a playlist, or by a reciter. */
  count: number;
  /** Milliseconds; what "Recents" sorts by, newest first. */
  recent: number;
};

/** A reciter Library offers to follow. */
export type ReciterSuggestion = { id: string; name: string; photoUrl: string | null };
