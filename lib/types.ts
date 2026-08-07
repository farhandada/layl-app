/** The flattened shape the player and track lists work with. */
export type PlayerTrack = {
  id: string;
  title: string;
  audioUrl: string;
  coverUrl: string | null;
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
  /** Whether an untouched original is being kept, so edits can be undone. */
  hasEdits: boolean;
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
