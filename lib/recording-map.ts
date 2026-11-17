import type { AyahTiming, TimingMethod } from "@/lib/ayah-timeline";
import { MEASURED_METHODS } from "@/lib/ayah-timeline";
import { MIN_SEGMENT_SECONDS, type Segment } from "@/lib/edit-map";

/**
 * A recording as the Review screen shows it: a run of pieces that covers it
 * end to end, each one either recitation of the surah (with its ayat) or
 * something that isn't, and each one kept or cut.
 *
 * Built from what is already stored rather than from a fresh transcription.
 * The trim sheet used to transcribe the whole recording on open before it
 * could suggest anything — on the e2-micro that is minutes, and in testing a
 * 13-minute recording was still "Listening for what isn't the surah…" after
 * three — while the import had already measured every ayah's start and end
 * (`Track.ayahTimings`, forced alignment or the publisher's own timing). The
 * stretches no ayah accounts for are exactly the Al-Fatihahs, rukuh and dhikr
 * the cleanup was hunting for.
 *
 * Pure and client-safe, so the screen can rebuild it as edges move and
 * `pnpm test:recording-map` can hold the rules.
 */

/**
 * Silence between ayat shorter than this is the reciter breathing, not
 * something else happening. Measured on the stored timelines: a held mujawwad
 * ending and the next ayah's start sit under four seconds apart; the Fatihah
 * in the Ash-Shu'ara recording is a 44-second gap and a rukuh is longer still.
 */
export const JOIN_GAP_SECONDS = 6;

/**
 * A gap this long, between ayat that were *measured*, is offered already
 * ticked to cut. Shorter ones — an "aameen", a long pause — and every gap in a
 * whisper-timed timeline, whose edges can sit seconds off, arrive unticked.
 * Same rule as lib/track-cleanup.ts: leaving dhikr in is an annoyance,
 * deleting recitation that merely timed badly is not.
 */
export const SUGGEST_CUT_SECONDS = 20;

export type PieceKind =
  /** Ayat of the surah were measured here. */
  | "surah"
  /** No ayah accounts for this stretch. */
  | "other"
  /** Already cut, by an earlier save or the import's own cleanup. */
  | "cut";

export type Piece = {
  start: number;
  end: number;
  kind: PieceKind;
  /** Whether it will be cut on save. */
  cut: boolean;
  /** Lowest and highest numbered ayah that starts in this piece, if any. */
  ayahFrom: number | null;
  ayahTo: number | null;
};

export type MapInput = {
  durationSeconds: number;
  /** Original offsets, as stored. Empty when the track was never aligned. */
  timings: AyahTiming[];
  method: TimingMethod | null;
  /** The stored edit, in original offsets. */
  segments: Segment[];
};

type Range = { start: number; end: number };

/** Stretches the ayat cover, with breaths between them joined. */
function heardRanges(timings: AyahTiming[], duration: number): Range[] {
  const sorted = [...timings]
    .filter((t) => t.endSeconds > t.startSeconds)
    .sort((a, b) => a.startSeconds - b.startSeconds);
  const out: Range[] = [];
  for (const t of sorted) {
    const start = Math.max(0, t.startSeconds);
    const end = Math.min(duration, t.endSeconds);
    const last = out[out.length - 1];
    if (last && start - last.end < JOIN_GAP_SECONDS) last.end = Math.max(last.end, end);
    else out.push({ start, end });
  }
  // A short lead-in or tail belongs to the recitation beside it.
  if (out.length) {
    if (out[0].start < JOIN_GAP_SECONDS) out[0].start = 0;
    const tail = out[out.length - 1];
    if (duration - tail.end < JOIN_GAP_SECONDS) tail.end = duration;
  }
  return out;
}

/** `ranges` minus `holes`, both sorted. */
function subtract(ranges: Range[], holes: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of ranges) {
    let pieces: Range[] = [{ ...r }];
    for (const h of holes) {
      pieces = pieces.flatMap((p) => {
        if (h.end <= p.start || h.start >= p.end) return [p];
        const left = { start: p.start, end: h.start };
        const right = { start: h.end, end: p.end };
        return [left, right].filter((x) => x.end - x.start > MIN_SEGMENT_SECONDS);
      });
    }
    out.push(...pieces);
  }
  return out;
}

function ayatIn(timings: AyahTiming[], start: number, end: number) {
  const numbers = timings
    .filter((t) => t.ayah > 0 && t.startSeconds >= start - 0.5 && t.startSeconds < end)
    .map((t) => t.ayah);
  return numbers.length
    ? { ayahFrom: Math.min(...numbers), ayahTo: Math.max(...numbers) }
    : { ayahFrom: null, ayahTo: null };
}

/**
 * The pieces, in order, covering 0 to `durationSeconds` with no gaps.
 *
 * Cuts already saved keep their exact edges — they were placed on measured
 * pauses, or by hand, and the timeline's own gap can disagree with them by
 * seconds (the Ash-Shu'ara Fatihah: cut at 374.5–405.5, gap at 378.1–422.1).
 * Only what is left of a gap after the existing cuts is offered as new.
 */
export function buildRecordingMap(input: MapInput): Piece[] {
  const duration = input.durationSeconds;
  if (!(duration > 0)) return [];

  const cuts: Range[] = input.segments
    .filter((s) => !s.keep && s.end - s.start > MIN_SEGMENT_SECONDS)
    .map((s) => ({ start: Math.max(0, s.start), end: Math.min(duration, s.end) }))
    .sort((a, b) => a.start - b.start);

  const heard = heardRanges(input.timings, duration);
  const unheard = heard.length
    ? subtract([{ start: 0, end: duration }], heard)
    : [];

  const measured = input.method !== null && MEASURED_METHODS.includes(input.method);

  // Every boundary any of the three sources puts down, then one piece per
  // stretch between consecutive boundaries, classified by what covers it.
  const edges = new Set<number>([0, duration]);
  for (const r of [...cuts, ...unheard]) {
    edges.add(r.start);
    edges.add(r.end);
  }
  const sorted = [...edges].sort((a, b) => a - b);

  const raw: Piece[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (end - start < MIN_SEGMENT_SECONDS) continue;
    const mid = (start + end) / 2;
    const inCut = cuts.some((c) => mid >= c.start && mid < c.end);
    const inUnheard = unheard.some((u) => mid >= u.start && mid < u.end);
    const kind: PieceKind = inCut ? "cut" : inUnheard ? "other" : "surah";
    raw.push({
      start,
      end,
      kind,
      cut:
        kind === "cut" ||
        (kind === "other" && measured && end - start >= SUGGEST_CUT_SECONDS),
      ...ayatIn(input.timings, start, end),
    });
  }

  // Slivers left between a saved cut and a gap it nearly matched would be a
  // row nobody can act on: fold anything under the join gap into the piece
  // before it, which is the cut in the case that produces them.
  const out: Piece[] = [];
  for (const p of raw) {
    const prev = out[out.length - 1];
    const tiny = p.end - p.start < JOIN_GAP_SECONDS && p.kind !== "surah";
    // Never fold a cut into a piece that is kept: it would show as not cut,
    // and saving any other change would put the audio back.
    if (prev && tiny && prev.kind !== "surah" && !(p.cut && !prev.cut)) {
      prev.end = p.end;
      continue;
    }
    if (prev && prev.kind === p.kind && prev.cut === p.cut) {
      prev.end = p.end;
      prev.ayahFrom = minOf(prev.ayahFrom, p.ayahFrom);
      prev.ayahTo = maxOf(prev.ayahTo, p.ayahTo);
      continue;
    }
    out.push({ ...p });
  }
  return out;
}

const minOf = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : Math.min(a, b);
const maxOf = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : Math.max(a, b);

/** The edit to save: one segment per piece, kept unless it is cut. */
export function segmentsFromPieces(pieces: Piece[]): Segment[] {
  return pieces.map((p) => ({ start: p.start, end: p.end, keep: !p.cut }));
}

/**
 * Moves the edge between piece `index` and the one after it, keeping both at
 * least a second long. Returns the same array when nothing moved.
 */
export function moveEdge(pieces: Piece[], index: number, to: number): Piece[] {
  const a = pieces[index];
  const b = pieces[index + 1];
  if (!a || !b) return pieces;
  const at = Math.min(Math.max(to, a.start + 1), b.end - 1);
  if (Math.abs(at - a.end) < 1e-6) return pieces;
  const next = [...pieces];
  next[index] = { ...a, end: at };
  next[index + 1] = { ...b, start: at };
  return next;
}

/** Seconds that will play after saving. */
export function keptSeconds(pieces: Piece[]): number {
  return pieces.reduce((sum, p) => sum + (p.cut ? 0 : p.end - p.start), 0);
}
