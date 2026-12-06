/**
 * Discover's clips (lib/clips.ts): whole sections of the Qur'an and nothing
 * less, never across a break, within the lengths asked for.
 *
 *   pnpm test:clips
 */
import {
  CLIP_EARLIEST_SECONDS,
  CLIP_MAX_SECONDS,
  CLIP_SECTION_MAX_SECONDS,
  LONG_RUN_FLOOR,
  runWeight,
  CLIP_MIN_SECONDS,
  MAX_JOIN_SECONDS,
  LONG_AYAH_LETTERS,
  SHORT_AYAH_LETTERS,
  lengthWeight,
  wordWeight,
  WORDS_UNLIT_FLOOR,
  makeClips,
  pickWeighted,
  tasteWeight,
  noneBackToBack,
  type ClipAyah,
  themeWeight,
  THEME_WEIGHT_MAX,
  THEME_WEIGHT_MIN,
} from "../lib/clips";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}

/** A timeline from [ayah, seconds long, pause before it] triples. */
function timeline(rows: [number, number, number?][]): ClipAyah[] {
  let t = 0;
  return rows.map(([ayah, long, gap = 0.8]) => {
    t += gap;
    const a = { ayah, startSeconds: t, endSeconds: t + long };
    t += long;
    return a;
  });
}
const show = (cs: { ayahFrom: number; ayahTo: number }[]) => cs.map((c) => `${c.ayahFrom}-${c.ayahTo}`).join(" ");

/** Section ends for a surah of `last` ayat cut every `every`. */
const every = (n: number, last: number) => {
  const ends: number[] = [];
  for (let e = n; e < last; e += n) ends.push(e);
  return [...ends, last];
};
const lengthOf = (c: { startSeconds: number; endSeconds: number }) => c.endSeconds - c.startSeconds;

// The owner, Dec 6 2026: "the ayahs have to connect and make sense, or else
// just don't put it." Forty ayat of eight seconds, a section every five
// (44s each): a clip is whole sections, joined until it has run 45s.
{
  const t = timeline(Array.from({ length: 40 }, (_, i) => [i + 1, 8] as [number, number]));
  const ends = every(5, 40);
  const clips = makeClips(t, ends);
  check("every clip opens on a section's first ayah", clips.length > 0 && clips.every((c) => c.ayahFrom === 1 || ends.includes(c.ayahFrom - 1)), show(clips));
  check("every clip closes on a section's last ayah", clips.every((c) => ends.includes(c.ayahTo)), show(clips));
  check("short sections join until 45s", show(clips) === "1-10 11-20 21-30 31-40", show(clips));
  check("every clip is within two minutes", clips.every((c) => lengthOf(c) >= CLIP_EARLIEST_SECONDS && lengthOf(c) <= CLIP_MAX_SECONDS));
  check("a clip's edges are ayah edges", clips.every((c) => t.some((a) => a.startSeconds === c.startSeconds) && t.some((a) => a.endSeconds === c.endSeconds)));
  check("with no sections known there is no clip", makeClips(t, []).length === 0);
}

// A reciter's long pause is no longer a place to end: ten-second ayat with a
// 2.5s breath after the sixth, sections ending at 8 and 16. The old cutter
// ended the first clip at 6, in the middle of the section.
{
  const rows: [number, number, number?][] = Array.from({ length: 16 }, (_, i) => [i + 1, 10, i === 6 ? 2.5 : 0.8]);
  const clips = makeClips(timeline(rows), [8, 16]);
  check("a clip ends at the section's end, not at a pause inside it", show(clips) === "1-8 9-16", show(clips));
}

// Al-Ma'un is one section: "woe to those who pray" (107:4) is never offered
// without 107:5 and what follows. However the seven ayat are timed, the
// only clip is the whole surah.
{
  const clips = makeClips(timeline([[1, 6], [2, 5], [3, 6], [4, 4], [5, 6], [6, 4], [7, 4]]), [7]);
  check("Al-Ma'un is offered whole or not at all", show(clips) === "1-7", show(clips));
  // The same surah in a recording that stops after ayah 4: nothing.
  check("a recording ending on 107:4 gives no clip", makeClips(timeline([[1, 6], [2, 5], [3, 6], [4, 4]]), [7]).length === 0);
}

// An excerpt that opens mid-section (ayat 4-12 of sections 1-6, 7-12): the
// part of the first section is not offered; the whole second one is.
{
  const clips = makeClips(timeline(Array.from({ length: 9 }, (_, i) => [i + 4, 10] as [number, number])), [6, 12]);
  check("a section only partly recited is not offered", show(clips) === "7-12", show(clips));
}

// One ayah is a clip only where it is a section by itself.
{
  const t = timeline([[1, 20], [2, 20], [3, 20], [4, 20]]);
  check("one ayah alone, cut from its section: never", makeClips(t, [4]).every((c) => c.ayahFrom !== c.ayahTo) && show(makeClips(t, [4])) === "1-4");
  check("one ayah that is its own section may stand", makeClips(timeline([[1, 50], [2, 50]]), [1, 2]).some((c) => c.ayahFrom === 1 && c.ayahTo === 1));
}

// The Basmala's line (ayah 0) is never in a clip.
{
  const clips = makeClips(timeline([[0, 5], [1, 12], [2, 12], [3, 12]]), [3]);
  check("the Basmala is left out", clips.length === 1 && clips[0].ayahFrom === 1 && clips[0].ayahTo === 3, show(clips));
}

// A rakah break: ayat 1-4, a minute of dhikr, ayat 5-8.
{
  const t = timeline([[1, 10], [2, 10], [3, 10], [4, 10], [5, 10, 60], [6, 10], [7, 10], [8, 10]]);
  const clips = makeClips(t, [4, 8]);
  check("both sides of a rakah break make clips, none spanning it", show(clips) === "1-4 5-8", show(clips));
  // The same break inside a section: that section is not a clip at all.
  check("a section broken by a rakah is not offered", makeClips(t, [8]).length === 0);
}

// The join bound, swept: a pause up to MAX_JOIN_SECONDS inside a section
// keeps it whole; past it the section is broken and not offered.
for (const gap of [1, MAX_JOIN_SECONDS, MAX_JOIN_SECONDS + 0.5, 12]) {
  const clips = makeClips(timeline([[1, 12], [2, 12], [3, 12, gap], [4, 12]]), [4]);
  check(`a ${gap}s pause ${gap <= MAX_JOIN_SECONDS ? "joins" : "breaks"}`, (clips.length === 1) === gap <= MAX_JOIN_SECONDS, show(clips));
}

// A reciter going back (1-5, then 1-5 again): each pass is a clip of its own.
{
  const t = timeline([[1, 10], [2, 10], [3, 10], [4, 10], [5, 10], [1, 10], [2, 10], [3, 10], [4, 10], [5, 10]]);
  const clips = makeClips(t, [5]);
  check("going back starts a new clip", clips.length === 2 && clips.every((c) => c.ayahFrom === 1 && c.ayahTo === 5), show(clips));
}

// A dropped ayah (3 missing) breaks its section.
{
  check("a missing ayah leaves its section out", makeClips(timeline([[1, 15], [2, 15], [4, 15], [5, 15]]), [5]).length === 0);
  check("…and the sections around it still stand", show(makeClips(timeline([[1, 15], [2, 15], [4, 15], [5, 15], [6, 15], [7, 15], [8, 15]]), [2, 5, 8])) === "1-2 6-8");
}

// One section alone may run past two minutes, to CLIP_SECTION_MAX_SECONDS,
// so that it is offered whole rather than not at all; nothing is joined to
// it, and one longer still is left out, in whole and in part.
{
  // 251-253 are missing, so only what is whole counts: 254-257, then 258.
  const t = timeline([[249, 30], [250, 25], [254, 20, 1], [255, 95], [256, 25], [257, 30], [258, 50]]);
  const clips = makeClips(t, [248, 253, 257, 258]);
  check("Ayat al-Kursi's section at 172s is offered, whole and alone", show(clips) === "254-257 258-258", show(clips));
  const long = makeClips(timeline([[1, 30], [2, 30], [3, 30], [4, 60], [5, 60], [6, 70], [7, 50]]), [3, 6, 7]);
  check("a section past three minutes is not offered, in whole or in part", show(long) === "1-3 7-7" && CLIP_SECTION_MAX_SECONDS === 180, show(long));
  // Two sections of 70s: joined they would run 141s, so each stands alone.
  const two = makeClips(timeline([[1, 35], [2, 35], [3, 35], [4, 35]]), [2, 4]);
  check("nothing is joined past two minutes", show(two) === "1-2 3-4", show(two));
  // A short section before a long one is not joined to it.
  const mixed = makeClips(timeline([[1, 20], [2, 70], [3, 70]]), [1, 3]);
  check("a long section stands alone", show(mixed) === "1-1 2-3", show(mixed));
}

// A passage within two minutes comes up more than one that runs over.
{
  check("up to two minutes counts in full", runWeight(30) === 1 && runWeight(CLIP_MAX_SECONDS) === 1);
  check("at the limit, the floor, never nothing", runWeight(CLIP_SECTION_MAX_SECONDS) === LONG_RUN_FLOOR && LONG_RUN_FLOOR > 0);
  check("longer, rarer", runWeight(130) > runWeight(170) && runWeight(130) < 1);
}

// Lengths and edges, over a thousand random timelines with random sections.
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let worstShort = Infinity, worstLong = 0, total = 0, badEdges = 0, overlaps = 0, offSection = 0;
  for (let n = 0; n < 1000; n++) {
    const rows: [number, number, number][] = [];
    const count = 3 + Math.floor(rnd() * 60);
    for (let i = 0; i < count; i++) rows.push([i + 1, 2 + rnd() * rnd() * 30, rnd() < 0.05 ? 5 + rnd() * 50 : 0.3 + rnd() * 2]);
    const ends: number[] = [];
    for (let e = 1 + Math.floor(rnd() * 8); e < count; e += 1 + Math.floor(rnd() * 8)) ends.push(e);
    ends.push(count);
    const t = timeline(rows);
    const clips = makeClips(t, ends);
    for (const [i, c] of clips.entries()) {
      const l = lengthOf(c);
      total++;
      worstShort = Math.min(worstShort, l);
      worstLong = Math.max(worstLong, l);
      if (!(c.ayahFrom === 1 || ends.includes(c.ayahFrom - 1)) || !ends.includes(c.ayahTo)) offSection++;
      const first = t.find((a) => a.ayah === c.ayahFrom)!;
      const last = t.find((a) => a.ayah === c.ayahTo)!;
      if (first.startSeconds !== c.startSeconds || last.endSeconds !== c.endSeconds) badEdges++;
      if (i > 0 && c.startSeconds < clips[i - 1].endSeconds) overlaps++;
      for (let a = c.ayahFrom; a < c.ayahTo; a++) {
        const x = t.find((r) => r.ayah === a)!, y = t.find((r) => r.ayah === a + 1)!;
        if (y.startSeconds - x.endSeconds > MAX_JOIN_SECONDS) badEdges++;
      }
    }
  }
  check("random timelines: clips are cut", total > 1000, `${total}`);
  check("random timelines: every clip is whole sections", offSection === 0, `${offSection} of ${total}`);
  check("random timelines: none under the minimum", worstShort >= CLIP_MIN_SECONDS, worstShort.toFixed(1));
  check("random timelines: none over three minutes", worstLong <= CLIP_SECTION_MAX_SECONDS, worstLong.toFixed(1));
  check("random timelines: edges on ayat, no break inside, no overlap", badEdges === 0 && overlaps === 0, `${badEdges} ${overlaps}`);
}

// Taste: bounded, and even at nothing seen.
// Instagram's rule, Nov 24 2026: never one reciter twice running.
const voices = (xs: string[]) => noneBackToBack(xs, (x) => x[0]).join(" ");
check("no reciter twice running", voices(["a1", "a2", "b1", "c1", "b2"]) === "a1 b1 a2 c1 b2", voices(["a1", "a2", "b1", "c1", "b2"]));
check("keeps every passage", noneBackToBack(["a1", "a2", "a3", "b1"], (x) => x[0]).length === 4);
check("one reciter alone is left as it is", voices(["a1", "a2", "a3"]) === "a1 a2 a3");
const many = Array.from({ length: 40 }, (_, i) => `${"abcde"[i % 3 === 0 ? 0 : i % 5]}${i}`);
const ordered = noneBackToBack(many, (x) => x[0]);
check("a long mixed page has no neighbours by one reciter", ordered.every((x, i) => i === 0 || x[0] !== ordered[i - 1][0]), ordered.join(" "));
check("taste is 1 with nothing seen", tasteWeight(0, 0) === 1);
check("taste never shuts a reciter out", tasteWeight(0, 500) === 0.25);
check("taste never lets one take over", tasteWeight(500, 0) === 3);
check("heard raises, skipped lowers", tasteWeight(4, 0) > 1 && tasteWeight(0, 4) < 1);

// Shorter ayat come up more, and nothing is kept out for its length (the
// owner, Dec 4 2026: "shorter ayas predominantly").
{
  check("an ayah at the short limit counts in full", lengthWeight(SHORT_AYAH_LETTERS) === 1);
  check("past it, a fifth", lengthWeight(SHORT_AYAH_LETTERS + 1) === 0.2);
  check(
    "past the long limit, rarely but not never",
    lengthWeight(LONG_AYAH_LETTERS + 1) > 0 && lengthWeight(LONG_AYAH_LETTERS + 1) < 0.1,
  );
  // A recitation with as many middling passages as short ones: walked across
  // the whole range, the short ones are five picks in six.
  const passages = [60, 200, 90, 240, 120, 180];
  let short = 0;
  const N = 6000;
  for (let i = 0; i < N; i++) {
    const got = pickWeighted(passages, lengthWeight, i / N)!;
    if (got <= SHORT_AYAH_LETTERS) short++;
  }
  check("an even mix shows a short passage five times in six", Math.abs(short / N - 5 / 6) < 0.01, `${(short / N).toFixed(3)}`);
  check("a recitation of only long ayat still gives a passage", pickWeighted([400, 500], lengthWeight, 0.99) === 500);
  check("the end of the range is the last item", pickWeighted([1, 2, 3], () => 1, 0.999999) === 3);
  check("nothing to pick from is undefined", pickWeighted([], () => 1, 0.5) === undefined);
}

{
  // A theme's weight for one listener: favoured, eased, never removed.
  check("no history: a theme counts as any other", themeWeight(0, 0, 0) === 1);
  check("a like counts double a passage heard through", themeWeight(0, 0, 1) === themeWeight(2, 0, 0));
  check("liked often: twice as often, no more", themeWeight(40, 0, 30) === THEME_WEIGHT_MAX && THEME_WEIGHT_MAX === 2);
  check("skipped every time: half as often, never gone", themeWeight(0, 500, 0) === THEME_WEIGHT_MIN && THEME_WEIGHT_MIN === 0.5);
  // Between a theme liked to the limit and one skipped to the limit, the
  // skipped one still gets one passage in five.
  let eased = 0;
  for (let i = 0; i < 1000; i++) {
    if (pickWeighted(["liked", "skipped"], (t) => (t === "liked" ? THEME_WEIGHT_MAX : THEME_WEIGHT_MIN), (i + 0.5) / 1000) === "skipped") eased++;
  }
  check("at the two limits the eased theme still comes up one in five", eased === 200, `${eased} of 1000`);
}

{
  check("every ayah lit word by word counts in full", wordWeight(6, 6) === 1);
  check("no ayat: counts in full", wordWeight(0, 0) === 1);
  check("none lit: rarer, never gone", wordWeight(0, 6) === WORDS_UNLIT_FLOOR && WORDS_UNLIT_FLOOR > 0);
  check("more lit, more often", wordWeight(5, 6) > wordWeight(1, 6) && wordWeight(5, 6) < 1);
  // A recitation with one passage lit all the way and three with none: the
  // lit one most of the time, the others still turn up.
  let unlit = 0;
  for (let i = 0; i < 1000; i++) {
    if (pickWeighted([[4, 4], [0, 4], [0, 4], [0, 4]], ([l, n]) => wordWeight(l, n), (i + 0.5) / 1000)![0] === 0) unlit++;
  }
  check("passages with no words still come up", unlit > 100 && unlit < 200, `${unlit} of 1000`);
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
