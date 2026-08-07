/**
 * Cutting one recording into several tracks.
 *
 * A single upload often runs through more than one surah. This slices it at
 * chosen points so each surah becomes its own track, playable and labelled on
 * its own.
 *
 * Every cut is `-c copy`: no re-encoding, so the audio is bit-identical to the
 * source and slicing a 40-minute recording takes about a second. It also means
 * cuts land on an mp3 frame boundary (~26ms) rather than exactly where asked,
 * which is far finer than the pauses being aimed at.
 *
 * Node runtime only.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { findSilences, probeDuration, type Silence } from "@/lib/audio-trim";

const execFileAsync = promisify(execFile);

// Same override as lib/extract.ts and lib/audio-trim.ts.
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

/**
 * Shorter than this isn't a surah, it's a slip of the mouse. Also stops a cut
 * landing so close to the start or end that it produces an empty file.
 */
export const MIN_SEGMENT_SECONDS = 5;

/**
 * How far a cut may be moved to land on a pause.
 *
 * Wide enough to absorb the drift in a transcript timestamp, narrow enough that
 * it can't wander into the middle of a neighbouring ayah.
 */
const SNAP_WINDOW_SECONDS = 15;

const SLICE_TIMEOUT_MS = 5 * 60_000;

/** One piece of the original, in seconds from the start of the source. */
export type SegmentBounds = {
  startSeconds: number;
  /** Null on the final segment, which runs to the end of the file. */
  endSeconds: number | null;
};

/**
 * Turns a list of cut points into the segments they imply.
 *
 * Cuts are sorted and cleaned up rather than trusted: they arrive from a user
 * dragging a playhead or from transcript timestamps, so duplicates, out-of-range
 * values and cuts a fraction of a second apart all have to be expected.
 * Returns a single whole-file segment when nothing usable is left.
 */
export function planSegments(
  cuts: number[],
  durationSeconds: number,
): SegmentBounds[] {
  const usable = [...new Set(cuts)]
    .filter((c) => Number.isFinite(c))
    .map((c) => Number(c.toFixed(3)))
    .filter(
      (c) =>
        c >= MIN_SEGMENT_SECONDS &&
        c <= durationSeconds - MIN_SEGMENT_SECONDS,
    )
    .sort((a, b) => a - b);

  // Drop any cut that would leave too short a piece behind the previous one.
  const spaced: number[] = [];
  for (const cut of usable) {
    const previous = spaced[spaced.length - 1] ?? 0;
    if (cut - previous >= MIN_SEGMENT_SECONDS) spaced.push(cut);
  }

  const starts = [0, ...spaced];
  return starts.map((startSeconds, i) => ({
    startSeconds,
    endSeconds: starts[i + 1] ?? null,
  }));
}

export type Snapped = {
  atSeconds: number;
  /** Whether a pause was found to move onto. */
  snapped: boolean;
};

/** Distance from a point to a silent stretch; 0 when the point is inside it. */
function distanceTo(silence: Silence, atSeconds: number): number {
  const end = silence.end ?? silence.start;
  if (atSeconds < silence.start) return silence.start - atSeconds;
  if (atSeconds > end) return atSeconds - end;
  return 0;
}

/**
 * Moves a cut onto the nearest pause, if one is close enough.
 *
 * A reciter always pauses between surahs, so the honest cut point is the middle
 * of that pause rather than wherever the request happened to land — this is what
 * keeps a slice from clipping the last syllable of one surah or the Bismillah of
 * the next. Returns the original point unchanged when nothing is near.
 */
export function snapToSilence(
  silences: Silence[],
  atSeconds: number,
  windowSeconds: number = SNAP_WINDOW_SECONDS,
): Snapped {
  let best: Silence | null = null;
  let bestDistance = Infinity;

  for (const silence of silences) {
    // A trailing silence has no end; cutting into it gains nothing.
    if (silence.end === null) continue;

    const distance = distanceTo(silence, atSeconds);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = silence;
    }
  }

  if (!best || bestDistance > windowSeconds) {
    return { atSeconds, snapped: false };
  }

  const middle = (best.start + (best.end ?? best.start)) / 2;
  return { atSeconds: Number(middle.toFixed(3)), snapped: true };
}

/**
 * Snaps every cut in one pass.
 *
 * silencedetect decodes the whole file, so it runs once here rather than once
 * per cut. Falls back to the requested points if the analysis fails — a cut in
 * roughly the right place beats no split at all.
 */
export async function snapCuts(
  filePath: string,
  cuts: number[],
): Promise<Snapped[]> {
  const silences = await findSilences(filePath);
  if (!silences || silences.length === 0) {
    return cuts.map((atSeconds) => ({ atSeconds, snapped: false }));
  }
  return cuts.map((cut) => snapToSilence(silences, cut));
}

/**
 * Writes one segment out.
 *
 * `-ss` goes before `-i` so ffmpeg seeks rather than decoding up to the start,
 * and the length is given as `-t` (a duration) rather than `-to` (a timestamp):
 * with fast seek, `-to` is measured from the new start, which silently produces
 * the wrong end.
 */
export async function sliceToFile(
  inputPath: string,
  outputPath: string,
  startSeconds: number,
  /** Null runs to the end of the file. */
  durationSeconds: number | null,
): Promise<void> {
  await execFileAsync(
    FFMPEG,
    [
      "-hide_banner",
      "-nostats",
      "-y",
      "-ss",
      String(startSeconds),
      "-i",
      inputPath,
      ...(durationSeconds !== null ? ["-t", String(durationSeconds)] : []),
      "-c",
      "copy",
      outputPath,
    ],
    { timeout: SLICE_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
  );
}

export type SlicedSegment = SegmentBounds & {
  filePath: string;
  /** Measured from the written file, not assumed from the bounds. */
  durationSeconds: number;
};

/**
 * Writes every segment into `workDir` and measures what actually came out.
 *
 * The durations are probed rather than calculated because `-c copy` lands on
 * frame boundaries, so a segment is never exactly the requested length.
 */
export async function sliceSegments(
  inputPath: string,
  segments: SegmentBounds[],
  workDir: string,
): Promise<SlicedSegment[]> {
  const sliced: SlicedSegment[] = [];

  for (const [i, segment] of segments.entries()) {
    const filePath = path.join(workDir, `segment-${i}.mp3`);
    const duration =
      segment.endSeconds === null
        ? null
        : segment.endSeconds - segment.startSeconds;

    await sliceToFile(inputPath, filePath, segment.startSeconds, duration);

    sliced.push({
      ...segment,
      filePath,
      durationSeconds: Math.round(await probeDuration(filePath)),
    });
  }

  return sliced;
}
