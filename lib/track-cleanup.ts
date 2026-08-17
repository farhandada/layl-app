/**
 * Working out what in a recording isn't the surah, so it can be taken out.
 *
 * A Taraweeh recording is not a recitation of one surah with an intro in front
 * of it. It is a rakah at a time: Al-Fatihah, part of the surah, rukuh and
 * sujood, Al-Fatihah again, the next part of the surah. Filed under the surah,
 * everything else in it is padding — and the lead-in suggestion this replaces
 * only ever offered to cut the *first* Fatihah, which on a three-rakah
 * recording leaves two more in.
 *
 * What comes out is a list of candidate pieces, each with a default. The
 * defaults are the whole argument of this file, so they're spelled out on each
 * rule below. Nothing here decides anything on its own: the sheet shows the
 * list, the pieces are toggled, and only then does `applyCleanup` touch the
 * edit map — through the same `splitAt`/`excludeWhere` every hand edit uses,
 * so a cleanup and a manual delete leave the same shape behind and one undo
 * takes the whole thing back.
 *
 * Pure and client-importable, like lib/edit-map.ts: the route that produces
 * its input pulls in whisper and Prisma.
 */
import { excludeWhere, splitAt, type Segment } from "@/lib/edit-map";
import { FATIHAH_SURAH_NUMBER, MAX_FATIHAH_SECONDS } from "@/lib/surahs";

/** A stretch of the original offered up for removal. */
export type CleanupPiece = {
  /** Seconds in the original, like everything else stored or drawn. */
  start: number;
  end: number;
  kind: "fatihah" | "long-fatihah" | "other-surah" | "unidentified" | "gap";
  /** What to call it in the list. */
  label: string;
  /** Ticked when the sheet opens. See each rule for why. */
  removeByDefault: boolean;
};

export type CleanupSection = {
  surahNumber: number;
  surahName: string;
  startSeconds: number;
  /** Null on the final section, which runs to the end of the recording. */
  endSeconds: number | null;
  confidence: number;
};

/**
 * Shortest quiet stretch offered as its own piece.
 *
 * Measured on the 27-minute Taraweeh recording this was built against, which
 * has 29 quiet stretches of 2s or more. Almost all of them are the breath
 * between two ayat — 2 to 5 seconds — and cutting those would not tidy the
 * recitation, it would rush it. The pauses that are actually a rakah changing
 * hands sit clear of that band: 12.1s at 0:57, 8.1s at 22:32, 6.5s at 7:31,
 * 6.2s at 27:04. Six sits in the gap, and takes all four.
 *
 * Anything shorter isn't listed at all rather than listed and left unticked: a
 * review sheet with 25 rows of breathing on it is one nobody reads.
 */
export const MIN_GAP_SECONDS = 6;

/**
 * How close a gap has to sit to a piece's edge to be swallowed by it.
 *
 * A Fatihah's boundary is a transcript timestamp, so it lands just inside the
 * silence either side rather than on it. Left alone that leaves a second or
 * two of dead air at the join, which is the seam you'd hear.
 */
const ABSORB_TOLERANCE_SECONDS = 0.5;

/** A hole shorter than this is boundary drift between two sections, not a gap. */
const MIN_HOLE_SECONDS = 3;

const overlaps = (a: CleanupPiece, b: { start: number; end: number }) =>
  a.start < b.end && b.start < a.end;

/**
 * Everything in the recording that isn't the surah it's filed under.
 *
 * `sections` and `fatihahRanges` come from the same detection the import form
 * uses; `gaps` from the silence scan. `surahNumber` is what the track claims
 * to be — with none, only Fatihah and the gaps can be reasoned about, since
 * "not the surah" has no meaning yet.
 */
export function planCleanup({
  sections,
  fatihahRanges,
  gaps,
  durationSeconds,
  surahNumber,
}: {
  sections: CleanupSection[];
  /** Trusted Al-Fatihah occurrences, already extended past the aameen. */
  fatihahRanges: { startSeconds: number; endSeconds: number }[];
  gaps: { start: number; end: number }[];
  durationSeconds: number;
  surahNumber: number | null;
}): CleanupPiece[] {
  const pieces: CleanupPiece[] = [];

  // 1. Al-Fatihah, every time it's recited. Ticked: it opens a rakah rather
  //    than being part of what the recording is, and that is exactly as true
  //    the third time as the first. The same rule groupContinuations applies
  //    when splitting — unless it's all there is, which a track filed as
  //    Al-Fatihah says, and then there is nothing to clean up.
  //
  //    Except when it's too long to be one. `findFatihahRecitations` already
  //    refuses to report a span over the bound, so this should never fire —
  //    it is here because these ranges arrive over the network and the cost
  //    of trusting a bad one is deleted recitation, not a bad label. The case
  //    that motivated the bound was a mislabelled 155-second "Fatihah" whose
  //    tail was 93 seconds of Al-Baqarah 2:25-27.
  if (surahNumber !== FATIHAH_SURAH_NUMBER) {
    for (const range of fatihahRanges) {
      const tooLong = range.endSeconds - range.startSeconds > MAX_FATIHAH_SECONDS;
      pieces.push({
        start: range.startSeconds,
        end: range.endSeconds,
        kind: tooLong ? "long-fatihah" : "fatihah",
        label: "Al-Fatihah",
        removeByDefault: !tooLong,
      });
    }
  }

  // 2. A different surah, confidently identified. Listed but *not* ticked: a
  //    second surah is a reason to split the recording into two tracks, not
  //    to throw one of them away, and this is the one case where the piece
  //    removed would be real recitation.
  if (surahNumber !== null) {
    for (const section of sections) {
      // Fatihah is rule 1's business, with its own bound on the boundary.
      if (
        section.surahNumber === surahNumber ||
        section.surahNumber === FATIHAH_SURAH_NUMBER
      ) {
        continue;
      }
      const end = section.endSeconds ?? durationSeconds;
      if (end <= section.startSeconds) continue;
      pieces.push({
        start: section.startSeconds,
        end,
        kind: "other-surah",
        label: section.surahName,
        removeByDefault: false,
      });
    }
  }

  // 3. Stretches no section covers — takbir, dua, someone talking, or
  //    recitation the transcript mangled past recognition. Unticked, and that
  //    last possibility is the whole reason: this app's standing rule is that
  //    a confident guess is worse than leaving it alone, and here the guess
  //    would delete audio. Listed with its length so it's one tap when it is
  //    what it looks like.
  for (const hole of holesBetween(sections, durationSeconds)) {
    if (hole.end - hole.start < MIN_HOLE_SECONDS) continue;
    pieces.push({
      start: hole.start,
      end: hole.end,
      kind: "unidentified",
      label: "Not recitation",
      removeByDefault: false,
    });
  }

  const merged = mergeOverlapping(pieces);

  // 4. Silence. Ticked — a gap this long is demonstrably nothing being
  //    recited, so cutting it cannot cost a word.
  for (const gap of gaps) {
    const touching = merged.find(
      (p) =>
        overlaps(p, { start: gap.start, end: gap.end }) ||
        Math.abs(p.end - gap.start) <= ABSORB_TOLERANCE_SECONDS ||
        Math.abs(p.start - gap.end) <= ABSORB_TOLERANCE_SECONDS,
    );

    if (touching) {
      // Grown over the silence rather than listed beside it, so removing the
      // Fatihah doesn't leave the pause that followed it behind. Length isn't
      // checked here: a two-second pause is not worth a row of its own, but it
      // is worth not leaving at the seam of a cut that's happening anyway.
      touching.start = Math.min(touching.start, gap.start);
      touching.end = Math.max(touching.end, gap.end);
      continue;
    }

    if (gap.end - gap.start < MIN_GAP_SECONDS) continue;

    merged.push({
      start: gap.start,
      end: gap.end,
      kind: "gap",
      label: "Silence",
      removeByDefault: true,
    });
  }

  return mergeOverlapping(merged).map((p) => ({
    ...p,
    start: Math.max(0, p.start),
    end: Math.min(durationSeconds, p.end),
  }));
}

/**
 * The stretches between sections that no section claims.
 *
 * findSections drops anything it couldn't name, so its output doesn't tile the
 * recording — the holes it leaves are precisely the audio that matched nothing
 * in the corpus, which is what makes them worth surfacing.
 */
function holesBetween(
  sections: CleanupSection[],
  durationSeconds: number,
): { start: number; end: number }[] {
  const spans = sections
    .map((s) => ({ start: s.startSeconds, end: s.endSeconds ?? durationSeconds }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const holes: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) holes.push({ start: cursor, end: span.start });
    cursor = Math.max(cursor, span.end);
  }
  if (durationSeconds > cursor) holes.push({ start: cursor, end: durationSeconds });

  return holes;
}

/**
 * Joins pieces describing the same stretch, so the list has one row per thing.
 *
 * Merely *touching* is not enough unless the kind matches. Sections tile, so
 * an unidentified hole and the surah after it always share a boundary, and
 * folding them together turns two rows the user would answer differently into
 * one — in testing that swallowed a whole other surah and the silence past it
 * into a single "not recitation" row covering the back half of the recording.
 *
 * Where pieces do combine, the earlier one's kind and default win: a Fatihah a
 * gap grew into is still a Fatihah, and a ticked piece absorbing an unticked
 * one would silently arm a deletion the rules above deliberately left off.
 */
function mergeOverlapping(pieces: CleanupPiece[]): CleanupPiece[] {
  const sorted = [...pieces].sort((a, b) => a.start - b.start);
  const out: CleanupPiece[] = [];

  for (const piece of sorted) {
    const last = out[out.length - 1];
    const touches = last && piece.start <= last.end + 1e-6;
    const overlapping = last && piece.start < last.end - 1e-6;

    if (last && (overlapping || (touches && piece.kind === last.kind))) {
      last.end = Math.max(last.end, piece.end);
      continue;
    }
    out.push({ ...piece });
  }

  return out.filter((p) => p.end > p.start);
}

/**
 * Takes the chosen pieces out of the edit.
 *
 * Every boundary is split first and the exclusions applied afterwards, so a
 * piece is always bounded by real segment edges by the time `excludeWhere`
 * looks for it. Returns the original array when nothing changed, matching the
 * primitives it's built from — the reducer reads that to decide whether the
 * change earns an undo step.
 */
export function applyCleanup(
  segments: Segment[],
  pieces: CleanupPiece[],
): Segment[] {
  let next = segments;
  for (const piece of pieces) {
    next = splitAt(next, piece.start);
    next = splitAt(next, piece.end);
  }

  // Splitting on its own changes the output not at all, so whether anything
  // happened is whether an exclusion landed. excludeWhere returns the array it
  // was given when nothing matched, which is what makes that testable here.
  let changed = false;
  for (const piece of pieces) {
    const after = excludeWhere(
      next,
      (s) => s.start >= piece.start - 1e-6 && s.end <= piece.end + 1e-6,
    );
    if (after !== next) changed = true;
    next = after;
  }

  return changed ? next : segments;
}

/** Total length of the chosen pieces, for the "removes 4 pieces · 5:31" line. */
export function cleanupSeconds(pieces: CleanupPiece[]): number {
  return pieces.reduce((total, p) => total + (p.end - p.start), 0);
}

/**
 * Whether every one of these pieces is already out of the edit.
 *
 * Derived rather than remembered, so undo puts the offer back. Clearing a flag
 * when the cleanup was applied looked equivalent and wasn't: pressing undo
 * restored the audio but left the suggestion gone, and getting it back meant
 * reopening the sheet and waiting out another transcription.
 */
export function piecesRemoved(
  segments: Segment[],
  pieces: CleanupPiece[],
): boolean {
  if (pieces.length === 0) return false;

  return pieces.every((piece) =>
    segments.every(
      (s) => s.start >= piece.end || s.end <= piece.start || !s.keep,
    ),
  );
}
