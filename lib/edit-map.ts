/**
 * The non-destructive edit model, as pure data.
 *
 * Deliberately free of Node imports so the editor in the browser and the
 * renderer on the server work from the same definitions — lib/audio-edit.ts
 * spawns ffmpeg, so importing that from a component would drag child_process
 * into the client bundle.
 *
 * A recording is a row of segments laid end to end, each either kept or
 * discarded. Trimming an intro is discarding the first segment; cutting a cough
 * out of the middle is splitting either side of it and discarding what's
 * between. One idea covers both, which is why there are no separate trim
 * points any more.
 *
 * Every offset is seconds in the **original** audio, so edits never compound:
 * each save re-derives the output from the untouched source.
 */

export type Segment = {
  start: number;
  end: number;
  /** False means this stretch is dropped from the rendered audio. */
  keep: boolean;
};

export type EditMap = {
  version: 2;
  segments: Segment[];
  /**
   * Length of the original the offsets refer to.
   *
   * Recorded so resetting doesn't have to pull a 50 MB file back out of storage
   * purely to measure it.
   */
  sourceDurationSeconds: number | null;
};

/** Shorter than this isn't worth keeping as its own piece. */
export const MIN_SEGMENT_SECONDS = 0.25;

export const EMPTY_EDIT_MAP: EditMap = {
  version: 2,
  segments: [],
  sourceDurationSeconds: null,
};

/** One segment covering everything — an untouched recording. */
export function wholeTrack(durationSeconds: number): Segment[] {
  return [{ start: 0, end: durationSeconds, keep: true }];
}

/** True when the map would leave the audio exactly as it is. */
export function isNoOp(map: EditMap): boolean {
  return map.segments.length === 0 || map.segments.every((s) => s.keep);
}

const finite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/**
 * Converts the original trim-plus-cuts shape into segments.
 *
 * Version 1 stored `{ trimStart, trimEnd, cuts[] }`. Both describe the same
 * thing, so old records are read forward rather than migrated — a track edited
 * before this change opens with its edits intact.
 */
function segmentsFromV1(
  trimStart: number | null,
  trimEnd: number | null,
  cuts: { start: number; end: number }[],
  durationSeconds: number | null,
): Segment[] {
  const total = durationSeconds ?? trimEnd ?? 0;
  if (total <= 0) return [];

  // Every boundary the old shape implies, in order.
  const points = new Set<number>([0, total]);
  if (trimStart) points.add(trimStart);
  if (trimEnd) points.add(trimEnd);
  for (const cut of cuts) {
    points.add(cut.start);
    points.add(cut.end);
  }

  const sorted = [...points]
    .filter((p) => p >= 0 && p <= total)
    .sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (end - start < 1e-6) continue;

    const middle = (start + end) / 2;
    const trimmedOff =
      (trimStart !== null && middle < trimStart) ||
      (trimEnd !== null && middle > trimEnd);
    const cutOut = cuts.some((c) => middle > c.start && middle < c.end);

    segments.push({ start, end, keep: !trimmedOff && !cutOut });
  }
  return segments;
}

/**
 * Reads an edit map back out of the database.
 *
 * Anything malformed becomes an empty map rather than an error: a bad value in
 * this column should cost the edits, not make the track unopenable.
 */
export function parseEditMap(value: unknown): EditMap {
  if (!value || typeof value !== "object") return EMPTY_EDIT_MAP;

  const raw = value as Record<string, unknown>;
  const sourceDurationSeconds = finite(raw.sourceDurationSeconds);

  if (raw.version === 2 && Array.isArray(raw.segments)) {
    const segments = (raw.segments as Record<string, unknown>[])
      .map((s) => ({
        start: finite(s?.start) ?? -1,
        end: finite(s?.end) ?? -1,
        keep: s?.keep !== false,
      }))
      .filter((s) => s.start >= 0 && s.end > s.start);
    return { version: 2, segments, sourceDurationSeconds };
  }

  // Version 1, or something close enough to it.
  const cuts = Array.isArray(raw.cuts)
    ? (raw.cuts as Record<string, unknown>[])
        .map((c) => ({ start: finite(c?.start) ?? -1, end: finite(c?.end) ?? -1 }))
        .filter((c) => c.start >= 0 && c.end > c.start)
    : [];

  return {
    version: 2,
    segments: segmentsFromV1(
      finite(raw.trimStart),
      finite(raw.trimEnd),
      cuts,
      sourceDurationSeconds,
    ),
    sourceDurationSeconds,
  };
}

/** Sorts, clamps and drops slivers so callers can hand over anything. */
export function normalizeSegments(
  segments: Segment[],
  durationSeconds: number,
): Segment[] {
  return segments
    .map((s) => ({
      start: Math.max(0, Math.min(s.start, durationSeconds)),
      end: Math.max(0, Math.min(s.end, durationSeconds)),
      keep: s.keep,
    }))
    .filter((s) => s.end - s.start >= MIN_SEGMENT_SECONDS)
    .sort((a, b) => a.start - b.start);
}

/**
 * Splits whichever segment contains `at`, keeping both halves as they were.
 *
 * A split on its own changes nothing about the output — it only creates a
 * boundary so one side can be discarded afterwards.
 */
export function splitAt(segments: Segment[], at: number): Segment[] {
  const index = segments.findIndex((s) => at > s.start && at < s.end);
  if (index < 0) return segments;

  const target = segments[index];
  // Refuse a split that would leave a sliver on either side.
  if (
    at - target.start < MIN_SEGMENT_SECONDS ||
    target.end - at < MIN_SEGMENT_SECONDS
  ) {
    return segments;
  }

  return [
    ...segments.slice(0, index),
    { start: target.start, end: at, keep: target.keep },
    { start: at, end: target.end, keep: target.keep },
    ...segments.slice(index + 1),
  ];
}

/**
 * Removes the boundary at `at`, rejoining the segments either side.
 *
 * The result takes the keep flag of the earlier half, since that's the one the
 * user was looking at when they placed the split.
 */
export function removeSplitAt(segments: Segment[], at: number): Segment[] {
  const index = segments.findIndex((s, i) => i > 0 && Math.abs(s.start - at) < 1e-6);
  if (index <= 0) return segments;

  const before = segments[index - 1];
  const after = segments[index];

  return [
    ...segments.slice(0, index - 1),
    { start: before.start, end: after.end, keep: before.keep },
    ...segments.slice(index + 1),
  ];
}

/** Every split point, i.e. each boundary that isn't the start or the end. */
export function splitPoints(segments: Segment[]): number[] {
  return segments.slice(1).map((s) => s.start);
}

/**
 * The stretches of the original that survive, merged where they touch.
 *
 * Adjacent kept segments become one range so the renderer doesn't cut and
 * rejoin audio at a boundary that makes no difference to the output.
 */
export function keepRanges(
  map: EditMap,
  durationSeconds: number,
): { start: number; end: number }[] {
  const segments = normalizeSegments(
    map.segments.length > 0 ? map.segments : wholeTrack(durationSeconds),
    durationSeconds,
  );

  const ranges: { start: number; end: number }[] = [];
  for (const segment of segments) {
    if (!segment.keep) continue;

    const last = ranges[ranges.length - 1];
    if (last && segment.start - last.end < 1e-6) {
      last.end = segment.end;
    } else {
      ranges.push({ start: segment.start, end: segment.end });
    }
  }

  return ranges.filter((r) => r.end - r.start >= MIN_SEGMENT_SECONDS);
}

/** Total length the edit will produce. */
export function editedDuration(map: EditMap, durationSeconds: number): number {
  return keepRanges(map, durationSeconds).reduce(
    (total, r) => total + (r.end - r.start),
    0,
  );
}
