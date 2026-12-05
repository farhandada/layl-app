/**
 * Discover's clips (lib/clips.ts): cut on ayah boundaries, never across a
 * break, within the lengths asked for.
 *
 *   pnpm test:clips
 */
import {
  CLIP_EARLIEST_SECONDS,
  CLIP_LONE_AYAH_MAX_SECONDS,
  CLIP_MAX_SECONDS,
  CLIP_MIN_SECONDS,
  MAX_JOIN_SECONDS,
  LONG_AYAH_LETTERS,
  SHORT_AYAH_LETTERS,
  lengthWeight,
  wordWeight,
  makeClipsWithLit,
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

// Forty ayat of eight seconds each, no pause that stands out: every clip
// runs to where it has settled, and every ayah is used once.
{
  const t = timeline(Array.from({ length: 40 }, (_, i) => [i + 1, 8] as [number, number]));
  const clips = makeClips(t);
  const lens = clips.map((c) => c.endSeconds - c.startSeconds);
  check("steady ayat: every clip is 45-120s", lens.every((l) => l >= CLIP_EARLIEST_SECONDS && l <= CLIP_MAX_SECONDS), lens.map((l) => l.toFixed(0)).join(","));
  check("steady ayat: clips follow on with none skipped", clips.every((c, i) => i === 0 || c.ayahFrom === clips[i - 1].ayahTo + 1) && clips[0].ayahFrom === 1 && clips[clips.length - 1].ayahTo === 40, show(clips));
  check("a clip's edges are ayah edges", clips.every((c) => t.some((a) => a.startSeconds === c.startSeconds) && t.some((a) => a.endSeconds === c.endSeconds)));
}

// A clip ends where the reciter pauses, once it is long enough to: ayat of
// ten seconds with a 2.5s breath after the sixth (60s in) and nothing else
// over 0.8s. The first clip ends there, not at the fifth or the eighth.
{
  const rows: [number, number, number?][] = Array.from({ length: 16 }, (_, i) => [i + 1, 10, i === 6 ? 2.5 : 0.8]);
  const clips = makeClips(timeline(rows));
  check("a clip ends at the reciter's pause", clips[0].ayahTo === 6, show(clips));
  // The same breath after the third ayah (30s in) is too early to end on.
  const early = makeClips(timeline(Array.from({ length: 16 }, (_, i) => [i + 1, 10, i === 3 ? 2.5 : 0.8] as [number, number, number])));
  check("…but not before it has run 45s", early[0].ayahTo > 3, show(early));
}

// The Basmala's line (ayah 0) is never in a clip.
{
  const clips = makeClips(timeline([[0, 5], [1, 12], [2, 12], [3, 12]]));
  check("the Basmala is left out", clips.length === 1 && clips[0].ayahFrom === 1, show(clips));
}

// A rakah break: ayat 1-4, a minute of dhikr, ayat 5-8. No clip spans it.
{
  const t = timeline([[1, 10], [2, 10], [3, 10], [4, 10], [5, 10, 60], [6, 10], [7, 10], [8, 10]]);
  const clips = makeClips(t);
  check("no clip spans a rakah break", clips.every((c) => !(c.ayahFrom <= 4 && c.ayahTo >= 5)), show(clips));
  check("both sides of the break still make clips", clips.length === 2 && clips[0].ayahTo === 4 && clips[1].ayahFrom === 5, show(clips));
}

// The join bound, swept: a pause up to MAX_JOIN_SECONDS joins, past it breaks.
for (const gap of [1, MAX_JOIN_SECONDS, MAX_JOIN_SECONDS + 0.5, 12]) {
  const clips = makeClips(timeline([[1, 12], [2, 12], [3, 12, gap], [4, 12]]));
  const spans = clips.some((c) => c.ayahFrom <= 2 && c.ayahTo >= 3);
  check(`a ${gap}s pause ${gap <= MAX_JOIN_SECONDS ? "joins" : "breaks"}`, spans === gap <= MAX_JOIN_SECONDS, show(clips));
}

// A reciter going back (1-5, then 1-5 again): no clip runs 5 into 1.
{
  const t = timeline([[1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8]]);
  const clips = makeClips(t);
  check("going back starts a new clip", clips.every((c) => c.ayahFrom <= c.ayahTo) && clips.length === 2, show(clips));
}

// A dropped ayah (3 missing): 2 and 4 are never in one clip.
{
  const clips = makeClips(timeline([[1, 15], [2, 15], [4, 15], [5, 15]]));
  check("a missing ayah breaks the run", clips.every((c) => !(c.ayahFrom <= 2 && c.ayahTo >= 4)), show(clips));
}

// One long ayah stands alone; one too long is not a clip, and nothing joins across it.
{
  const clips = makeClips(timeline([[254, 20], [255, 95], [256, 25], [257, 30]]));
  check("Ayat al-Kursi at 95s is in a clip, whole", clips.some((c) => c.ayahFrom <= 255 && c.ayahTo >= 255) && clips.every((c) => c.endSeconds - c.startSeconds <= CLIP_MAX_SECONDS), show(clips));
  const long = makeClips(timeline([[281, 20], [282, CLIP_LONE_AYAH_MAX_SECONDS + 100], [283, 40]]));
  check("a four-minute ayah is not a clip", long.every((c) => !(c.ayahFrom <= 282 && c.ayahTo >= 282)), show(long));
}

// Lengths, over a thousand random timelines.
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let worstShort = Infinity, worstLong = 0, mid = 0, total = 0, badEdges = 0, overlaps = 0;
  for (let n = 0; n < 1000; n++) {
    const rows: [number, number, number][] = [];
    const count = 3 + Math.floor(rnd() * 60);
    for (let i = 0; i < count; i++) rows.push([i + 1, 2 + rnd() * rnd() * 70, rnd() < 0.05 ? 5 + rnd() * 50 : 0.3 + rnd() * 2]);
    const t = timeline(rows);
    const clips = makeClips(t);
    for (const [i, c] of clips.entries()) {
      const l = c.endSeconds - c.startSeconds;
      total++;
      worstShort = Math.min(worstShort, l);
      worstLong = Math.max(worstLong, l);
      if (l >= CLIP_EARLIEST_SECONDS && l <= CLIP_MAX_SECONDS) mid++;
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
  check("random timelines: none under the minimum", worstShort >= CLIP_MIN_SECONDS, worstShort.toFixed(1));
  check("random timelines: none over two minutes", worstLong <= CLIP_MAX_SECONDS && CLIP_LONE_AYAH_MAX_SECONDS <= CLIP_MAX_SECONDS, worstLong.toFixed(1));
  check("random timelines: edges on ayat, no break inside, no overlap", badEdges === 0 && overlaps === 0, `${badEdges} ${overlaps}`);
  check("random timelines: most clips are 45-120s", mid / total > 0.6, `${mid} of ${total}`);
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

{
  // Twelve ten-second ayat, one breath apart; ayat 4 and 10 light whole.
  // Cut as usual (1-8, 9-12) each passage holds one; inside the lit
  // stretch between them a passage follows along all the way.
  const ayat = Array.from({ length: 12 }, (_, i) => ({ ayah: i + 1, startSeconds: i * 11, endSeconds: i * 11 + 10 }));
  const lit = (a: { ayah: number }) => a.ayah !== 4 && a.ayah !== 10;
  const plain = makeClips(ayat);
  const both = makeClipsWithLit(ayat, lit);
  const allLit = (c: { ayahFrom: number; ayahTo: number }) => [4, 10].every((x) => c.ayahFrom > x || c.ayahTo < x);
  check("every passage cut as usual is still offered", plain.every((c) => both.some((d) => d.ayahFrom === c.ayahFrom && d.ayahTo === c.ayahTo)));
  check("a passage lit all the way is added", !plain.some(allLit) && both.some((c) => allLit(c) && c.ayahFrom === 5),
    both.map((c) => `${c.ayahFrom}-${c.ayahTo}`).join(" "));
  check("none offered twice", new Set(both.map((c) => `${c.ayahFrom}-${c.ayahTo}`)).size === both.length);
  check("every ayah lit: nothing added", makeClipsWithLit(ayat, () => true).length === plain.length);
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
