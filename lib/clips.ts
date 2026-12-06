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
 * **A clip is whole sections of the Qur'an, or it is not offered.** The
 * owner, Dec 6 2026: "the ayahs have to make sense… we can't just do one ayah
 * and it's out of context… the ayahs have to connect and make sense, or else
 * just don't put it." Until then a clip was cut by the clock and the
 * reciter's breath, and measured on production that day only 13.6% of what
 * the feed drew began and ended where a thought does; 17.8% was a single
 * ayah lifted out of its passage. So a clip now opens on the first ayah of a
 * ruku' section and closes on the last ayah of one (lib/quran-sections.ts,
 * the published division the sleep timer already stops on), every ayah
 * between recited, and a section that can't be offered whole is not offered
 * in part. Which ayat may stand without their neighbours is not ours to
 * guess; the mushaf's own sections are the one answer we hold.
 *
 * **And it never holds anything but the surah.** Three things can sit
 * between two ayat of a timeline that are not recitation of it — a rakah's
 * rukuh and sujood, an Al-Fatihah, the reciter going back — and all three
 * show the same way: the next line does not follow on in number, or does not
 * follow on in time. So a clip is only ever a run of ayat n, n+1, n+2 with no
 * more than MAX_JOIN_SECONDS between one's end and the next's start; a
 * section broken by any of them is not a clip.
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
 * minutes, depending on what's best for that particular one" (Nov 2026).
 * Where it ends is a section's end and nowhere else: sections that follow on
 * are joined until the clip has run CLIP_EARLIEST_SECONDS, and never past
 * CLIP_MAX_SECONDS.
 *
 * **One section alone may run to CLIP_SECTION_MAX_SECONDS.** With two
 * minutes as the only limit (the first day of whole sections, Dec 6 2026)
 * a section runs a median 154s, so 26% of those recited unbroken fitted:
 * 653 of 1,655 recordings held no passage and six surahs none in any
 * recording (49, 52, 67, 80, 83, 89). Asked whether to keep two minutes or
 * let a section run, the owner left it to "whatever we can to get the
 * absolute best result". Measured over production at three limits:
 *
 *   one section up to   recordings with a passage   surahs with none   drawn over 2 min   mean drawn
 *   120s                1,002                       6                  0%                 ~90s
 *   180s                1,363                       0                  43%                104s
 *   240s                1,436                       0                  50%                116s
 *   300s                1,454                       0                  52%                121s
 *
 * Three minutes is where every surah is back; past it each minute buys
 * about 5% more recordings and makes half the feed longer than the owner's
 * own two minutes. Nothing is ever joined past two minutes: the extra is
 * only what it takes to finish a section already begun, and inside a
 * recording a passage within two minutes still comes up more (runWeight).
 */
export const CLIP_EARLIEST_SECONDS = 45;
export const CLIP_MAX_SECONDS = 120;
export const CLIP_SECTION_MAX_SECONDS = 180;
/**
 * A passage shorter than this is not offered: under ten seconds a loop reads
 * as a stutter. A whole short surah is the exception (Al-Kawthar runs about
 * fifteen seconds, Al-Ikhlas ten) and is covered by being at least this long.
 */
export const CLIP_MIN_SECONDS = 10;
/**
 * The longest breath between two ayat of one clip. A reciter's pause between
 * ayat measured 0.5 to 3s across the library's timelines; the shortest thing
 * that is not a pause — an aameen, a takbir — begins around 5.
 */
export const MAX_JOIN_SECONDS = 4;

/**
 * Every clip a timeline holds, in recited order. `ayat` is the timeline as
 * the phone will play it: edited time, cut ayat already dropped.
 * `sectionEnds` is the surah's section ends, ascending
 * (`sectionEnds(surah)`, lib/quran-sections.ts; passed in because this file
 * stays free of Node). With none there is nothing to cut on, and no clip.
 *
 * There was a second cutter here (makeClipsWithLit, Dec 5 2026) that also cut
 * inside stretches of ayat lit word by word, to raise how much of the feed
 * follows along all the way. It made passages out of whichever ayat happened
 * to have measured words — most of the lone ayat above — and is gone: word by
 * word is a weight among whole passages (wordWeight), never a place to cut.
 */
export function makeClips(ayat: ClipAyah[], sectionEnds: number[]): Clip[] {
  const clips: Clip[] = [];
  for (const run of runsOf(ayat)) clips.push(...cutRun(run, sectionEnds));
  return clips;
}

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

/** The sections a run holds from first ayah to last, in order. */
function wholeSections(run: ClipAyah[], sectionEnds: number[]): ClipAyah[][] {
  const first = run[0].ayah;
  const last = run[run.length - 1].ayah;
  const sections: ClipAyah[][] = [];
  let from = 1;
  for (const end of sectionEnds) {
    if (from >= first && end <= last && end >= from) sections.push(run.slice(from - first, end - first + 1));
    from = end + 1;
  }
  return sections;
}

/**
 * One run into clips: its whole sections, each joined to the next until the
 * clip has run CLIP_EARLIEST_SECONDS. A section over two minutes stands
 * alone, up to CLIP_SECTION_MAX_SECONDS; one longer still is left out, and
 * nothing joins across either.
 */
function cutRun(run: ClipAyah[], sectionEnds: number[]): Clip[] {
  const pieces: ClipAyah[][] = [];
  let piece: ClipAyah[] = [];
  const close = () => {
    if (piece.length && length(piece) >= CLIP_MIN_SECONDS) pieces.push(piece);
    piece = [];
  };
  for (const section of wholeSections(run, sectionEnds)) {
    if (length(section) > CLIP_MAX_SECONDS) {
      close();
      if (length(section) <= CLIP_SECTION_MAX_SECONDS) pieces.push(section);
      continue;
    }
    if (piece.length && length([...piece, ...section]) > CLIP_MAX_SECONDS) close();
    piece.push(...section);
    if (length(piece) >= CLIP_EARLIEST_SECONDS) close();
  }
  close();
  return pieces.map((p) => ({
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
 * leaves the feed because its words haven't passed yet. It is also the only
 * thing word by word does to the feed: no passage is cut to suit it
 * (makeClips).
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

/**
 * How often a passage comes up, by how long it runs: in full up to two
 * minutes, easing to LONG_RUN_FLOOR at CLIP_SECTION_MAX_SECONDS. The feed is
 * the page people flick through and two minutes was the owner's figure; a
 * longer passage is offered because its section needs the time, not because
 * long is wanted. A weight and never a bar: a recording whose sections all
 * run long still gives one.
 */
export const LONG_RUN_FLOOR = 0.3;
export function runWeight(seconds: number): number {
  if (seconds <= CLIP_MAX_SECONDS) return 1;
  const over = (seconds - CLIP_MAX_SECONDS) / (CLIP_SECTION_MAX_SECONDS - CLIP_MAX_SECONDS);
  return LONG_RUN_FLOOR + (1 - LONG_RUN_FLOOR) * Math.max(0, 1 - over);
}
