/**
 * Short passages for Discover's swipe feed, cut out of a recitation's
 * measured ayah timeline. Pure and free of Node imports: the feed's server
 * side (lib/clip-feed.ts) and `pnpm test:clips` both read it.
 *
 * A clip is not a file. It is a start and an end inside a recitation the
 * library already stores, which is what lets the feed exist at no cost in
 * storage or processing: the phone plays the same audio from `startSeconds`
 * and goes back at `endSeconds`.
 *
 * **A clip begins and ends on an ayah, and never holds anything but the
 * surah.** Three things can sit between two ayat of a timeline that are not
 * recitation of it — a rakah's rukuh and sujood, an Al-Fatihah, the reciter
 * going back — and all three show the same way: the next line does not follow
 * on in number, or does not follow on in time. So a clip is only ever a run
 * of ayat n, n+1, n+2 with no more than MAX_JOIN_SECONDS between one's end
 * and the next's start, and a run is broken anywhere else. The cost is a
 * shorter clip at a break; the alternative is a clip looping through dhikr.
 */

export type ClipAyah = {
  /** Ayah number; 0 is the Basmala's own line and is never part of a clip. */
  ayah: number;
  startSeconds: number;
  endSeconds: number;
};

export type Clip = {
  ayahFrom: number;
  ayahTo: number;
  startSeconds: number;
  endSeconds: number;
};

/** Long enough to settle into; the owner asked for 30 to 60 seconds. */
export const CLIP_TARGET_SECONDS = 30;
export const CLIP_MAX_SECONDS = 60;
/**
 * A passage shorter than this is not offered: under ten seconds a loop reads
 * as a stutter. A whole short surah is the exception (Al-Kawthar runs about
 * fifteen seconds, Al-Ikhlas ten) and is covered by being at least this long.
 */
export const CLIP_MIN_SECONDS = 10;
/**
 * One long ayah stands alone up to this. Ayat al-Kursi runs 60 to 110 seconds
 * by reciter and is exactly what a feed like this should hold; Al-Baqarah 282
 * runs four minutes and more, which is a recitation, not a clip.
 */
export const CLIP_LONE_AYAH_MAX_SECONDS = 120;
/**
 * The longest breath between two ayat of one clip. A reciter's pause between
 * ayat measured 0.5 to 3s across the library's timelines; the shortest thing
 * that is not a pause — an aameen, a takbir — begins around 5.
 */
export const MAX_JOIN_SECONDS = 4;

/**
 * Every clip a timeline holds, in recited order. `ayat` is the timeline as
 * the phone will play it: edited time, cut ayat already dropped.
 */
export function makeClips(ayat: ClipAyah[]): Clip[] {
  const clips: Clip[] = [];
  for (const run of runsOf(ayat)) clips.push(...cutRun(run));
  return clips;
}

/**
 * A run's leftover shorter than this joins the clip before it rather than
 * standing alone: four ten-second ayat are one clip of forty, not thirty and
 * a ten-second stub.
 */
const TAIL_JOINS_UNDER_SECONDS = 20;

/** Stretches of ayat that follow on, in number and in time. */
function runsOf(ayat: ClipAyah[]): ClipAyah[][] {
  const runs: ClipAyah[][] = [];
  let run: ClipAyah[] = [];
  for (const a of ayat) {
    const sound = a.ayah > 0 && a.endSeconds > a.startSeconds;
    const prev = run[run.length - 1];
    const follows =
      prev !== undefined &&
      a.ayah === prev.ayah + 1 &&
      a.startSeconds >= prev.endSeconds - 0.05 &&
      a.startSeconds - prev.endSeconds <= MAX_JOIN_SECONDS;
    if (sound && follows) {
      run.push(a);
      continue;
    }
    if (run.length) runs.push(run);
    run = sound ? [a] : [];
  }
  if (run.length) runs.push(run);
  return runs;
}

const length = (ayat: ClipAyah[]) => (ayat.length ? ayat[ayat.length - 1].endSeconds - ayat[0].startSeconds : 0);

/**
 * One run into clips: ayat are added until the clip reaches the target, and
 * one more is taken only while that keeps it under the maximum. A tail too
 * short to stand alone joins the clip before it when the two still make a
 * reasonable clip, and is dropped otherwise.
 */
function cutRun(run: ClipAyah[]): Clip[] {
  const pieces: ClipAyah[][] = [];
  let piece: ClipAyah[] = [];
  for (const a of run) {
    const alone = a.endSeconds - a.startSeconds;
    if (alone > CLIP_MAX_SECONDS) {
      // A long ayah is never joined to its neighbours, and ends whatever was
      // being gathered before it.
      if (piece.length) pieces.push(piece);
      piece = [];
      if (alone <= CLIP_LONE_AYAH_MAX_SECONDS) pieces.push([a]);
      else pieces.push([]); // a break: what follows must not join what came before
      continue;
    }
    if (piece.length && length([...piece, a]) > CLIP_MAX_SECONDS) {
      pieces.push(piece);
      piece = [];
    }
    piece.push(a);
    if (length(piece) >= CLIP_TARGET_SECONDS) {
      pieces.push(piece);
      piece = [];
    }
  }
  if (piece.length) pieces.push(piece);

  const out: ClipAyah[][] = [];
  for (const p of pieces) {
    const prev = out[out.length - 1];
    const joins =
      p.length > 0 &&
      length(p) < TAIL_JOINS_UNDER_SECONDS &&
      prev !== undefined &&
      prev.length > 0 &&
      prev[prev.length - 1].ayah + 1 === p[0].ayah &&
      length([...prev, ...p]) <= CLIP_MAX_SECONDS + CLIP_MIN_SECONDS;
    if (joins) prev.push(...p);
    else out.push([...p]);
  }
  return out
    .filter((p) => p.length > 0 && length(p) >= CLIP_MIN_SECONDS)
    .map((p) => ({
      ayahFrom: p[0].ayah,
      ayahTo: p[p.length - 1].ayah,
      startSeconds: p[0].startSeconds,
      endSeconds: p[p.length - 1].endSeconds,
    }));
}

/** The clip holding `ayah`, else the first one after it, else the first. */
export function clipFor(clips: Clip[], ayah: number): Clip | undefined {
  return (
    clips.find((c) => ayah >= c.ayahFrom && ayah <= c.ayahTo) ?? clips.find((c) => c.ayahFrom > ayah) ?? clips[0]
  );
}

/**
 * How much more or less often a reciter turns up, from what the feed has
 * quietly seen (the owner's pick: no buttons). A clip heard through counts
 * for its reciter and one swiped past in its first seconds counts against.
 * Bounded both ways so that no reciter is ever shut out by a bad afternoon —
 * a quarter as often at worst — and none takes the feed over.
 */
export function tasteWeight(heard: number, skipped: number): number {
  return Math.min(3, Math.max(0.25, (2 + heard) / (2 + skipped)));
}
