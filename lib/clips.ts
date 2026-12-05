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

/**
 * How long a clip runs. The first cut was 30 to 60 seconds, the owner's own
 * figure; after an afternoon with it they asked for longer, "up to two
 * minutes, depending on what's best for that particular one" (Nov 2026). So
 * the length is not a number but a place to stop: no clip ends before
 * CLIP_EARLIEST_SECONDS; from there it ends at the reciter's first real pause
 * (`notablePause`), which is where a passage breathes; with no such pause it
 * ends at the first ayah past CLIP_SETTLED_SECONDS; and it never passes
 * CLIP_MAX_SECONDS.
 */
export const CLIP_EARLIEST_SECONDS = 45;
export const CLIP_SETTLED_SECONDS = 80;
export const CLIP_MAX_SECONDS = 120;
/**
 * A passage shorter than this is not offered: under ten seconds a loop reads
 * as a stutter. A whole short surah is the exception (Al-Kawthar runs about
 * fifteen seconds, Al-Ikhlas ten) and is covered by being at least this long.
 */
export const CLIP_MIN_SECONDS = 10;
/**
 * One ayah longer than a clip may be is not a clip. Ayat al-Kursi runs 60 to
 * 110 seconds by reciter and is exactly what a feed like this should hold;
 * Al-Baqarah 282 runs four minutes and more, which is a recitation.
 */
export const CLIP_LONE_AYAH_MAX_SECONDS = CLIP_MAX_SECONDS;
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
 * Every clip a timeline holds, and also those cut inside its stretches of
 * ayat lit word by word: the same rules (makeClips), run over only the ayat
 * `lit` says light word by word, so a stretch of them cut through by an ayah
 * lit whole still yields passages that follow along all the way. The owner,
 * Dec 5 2026, wants Discover word by word "100%"; measured on production
 * that day, with wordWeight, the passages drawn lit word by word throughout
 * went from 47% to 89%, and recordings holding one from 1,024 to 1,579 of
 * 1,655. Every passage makeClips cuts is still offered, so nothing leaves
 * the feed; a passage cut both ways is offered once.
 */
export function makeClipsWithLit<A extends ClipAyah>(ayat: A[], lit: (a: A) => boolean): Clip[] {
  const clips = makeClips(ayat);
  const same = (c: Clip, d: Clip) => c.ayahFrom === d.ayahFrom && c.ayahTo === d.ayahTo;
  const more = makeClips(ayat.filter((a) => a.ayah > 0 && lit(a))).filter((c) => !clips.some((d) => same(c, d)));
  return [...clips, ...more];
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
 * The pause that counts as one, for this run: clearly longer than the
 * reciter's usual breath between ayat, and never under a second. Timelines
 * fetched from mp3quran run each ayah up to the next with no gap at all, so
 * for those nothing is notable and CLIP_SETTLED_SECONDS decides.
 */
function notablePause(run: ClipAyah[]): number {
  const gaps = run.slice(1).map((a, i) => a.startSeconds - run[i].endSeconds).sort((x, y) => x - y);
  const usual = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  return Math.max(1, usual * 1.8);
}

/**
 * One run into clips — see CLIP_EARLIEST_SECONDS for where each one ends. A
 * tail too short to stand alone joins the clip before it when the two still
 * make a reasonable clip, and is dropped otherwise.
 */
function cutRun(run: ClipAyah[]): Clip[] {
  const pieces: ClipAyah[][] = [];
  const pause = notablePause(run);
  let piece: ClipAyah[] = [];
  for (const [i, a] of run.entries()) {
    const alone = a.endSeconds - a.startSeconds;
    if (alone > CLIP_LONE_AYAH_MAX_SECONDS) {
      // Too long to be a clip, and a break: what follows must not join what
      // came before it.
      if (piece.length) pieces.push(piece);
      pieces.push([]);
      piece = [];
      continue;
    }
    if (piece.length && length([...piece, a]) > CLIP_MAX_SECONDS) {
      pieces.push(piece);
      piece = [];
    }
    piece.push(a);
    const next = run[i + 1];
    const breath = next ? next.startSeconds - a.endSeconds : Infinity;
    const long = length(piece);
    if (long >= CLIP_SETTLED_SECONDS || (long >= CLIP_EARLIEST_SECONDS && breath >= pause)) {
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
      length([...prev, ...p]) <= CLIP_MAX_SECONDS;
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

/**
 * How long an ayah may be, in letters as stored (marks included), before a
 * passage holding it comes up less. The same two lengths the slide sizes its
 * Arabic by (`oneSize`, components/discover-feed.tsx): up to SHORT it is
 * drawn at one of the two large sizes in at most three lines; past LONG it
 * is small text filling the screen. Of the Qur'an's 6,236 ayat, 76% are
 * within SHORT and 96% within LONG (counted over data/quran-uthmani.txt,
 * Dec 4 2026).
 */
export const SHORT_AYAH_LETTERS = 150;
export const LONG_AYAH_LETTERS = 280;

/**
 * How often a passage comes up, by its longest ayah. The owner, Dec 4 2026:
 * "shorter ayas predominantly", since a long ayah is a screen of small text
 * and this is the page people flick through. A weight and never a bar: a
 * recitation whose passages are an even mix of short and middling shows a
 * short one five times in six, and Ayat al-Kursi still turns up — no part
 * of the Qur'an is kept out of the feed for its length.
 */
export function lengthWeight(longestAyahLetters: number): number {
  if (longestAyahLetters <= SHORT_AYAH_LETTERS) return 1;
  if (longestAyahLetters <= LONG_AYAH_LETTERS) return 0.2;
  return 0.04;
}

/**
 * How often a passage comes up, by how many of its ayat light word by word.
 * The owner, Dec 5 2026, asked "yes" to favouring passages that follow
 * along all the way: a passage that opens on an ayah lit whole (every word
 * white) and then one lit word by word reads as white, then grey, then the
 * glow. Measured on production that day, inside each recording: 31% of
 * what was drawn lit word by word throughout; with this weight, 45%.
 * A weight and never a bar, as lengthWeight: a passage with no measured
 * words still turns up (a twentieth as often), so no part of the Qur'an
 * leaves the feed because its words haven't passed yet.
 */
export const WORDS_UNLIT_FLOOR = 0.05;
export function wordWeight(litAyat: number, ayat: number): number {
  if (ayat === 0 || litAyat >= ayat) return 1;
  return WORDS_UNLIT_FLOOR + 0.2 * (litAyat / ayat);
}

/**
 * One of `items`, each as likely as its weight. `at` is a number in [0, 1),
 * passed in so a test can walk the whole range.
 */
export function pickWeighted<T>(items: T[], weight: (item: T) => number, at: number): T | undefined {
  const weights = items.map(weight);
  let left = at * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) if ((left -= weights[i]) < 0) return items[i];
  return items[items.length - 1];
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

/**
 * How much more or less often a theme of the Qur'an turns up for one
 * listener (lib/quran-themes.ts), from what the feed saw of them alone. The
 * owner, Dec 4 2026: if they "stay long, like it", curate not only by
 * reciter but by "a theme of the Quran… they would get something similar".
 * A like counts double a passage heard through; one swiped past in its
 * first seconds counts against.
 *
 * Bounded more tightly than a reciter's weight, and on purpose: this
 * favours, it never hides. At worst a theme comes up half as often, so no
 * part of the Qur'an leaves anyone's feed for a few skips — a listener is
 * not to be steered off its warnings because they swiped — and at most
 * twice as often, so the feed does not narrow to one subject either. A
 * passage with no theme is always 1.
 */
export const THEME_WEIGHT_MIN = 0.5;
export const THEME_WEIGHT_MAX = 2;
export function themeWeight(heard: number, skipped: number, liked: number): number {
  return Math.min(THEME_WEIGHT_MAX, Math.max(THEME_WEIGHT_MIN, (3 + heard + 2 * liked) / (3 + skipped)));
}

/**
 * Moves a passage on wherever it would follow one by the same reciter, as
 * Instagram never plays one creator twice running. Leaves the order alone
 * where it can't help it (a library with one reciter).
 */
export function noneBackToBack<T>(items: T[], voice: (item: T) => string): T[] {
  const out: T[] = [];
  const left = [...items];
  while (left.length) {
    const prev = out.length ? voice(out[out.length - 1]) : null;
    const i = left.findIndex((x) => voice(x) !== prev);
    out.push(left.splice(i === -1 ? 0 : i, 1)[0]);
  }
  return out;
}
