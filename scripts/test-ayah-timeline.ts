/**
 * Covers the follow-along timeline: how long a highlight lasts, and which ayah
 * is lit at a given moment.
 *
 * These are the rules a change breaks silently. Alignment quality has its own
 * test and shows up as an obviously wrong ayah; these two show up as a
 * highlight that lingers a few seconds too long, or lights the ayah before the
 * one you tapped — wrong in a way you notice on the fourth read-through and
 * can't reproduce on demand. Both cases here are regressions that actually
 * happened, and both were found on a real recording rather than in this file.
 *
 * Synthetic transcript segments throughout: what's under test is the timeline
 * that comes out of a match, not the matching.
 */
import { alignAyat, withMeasuredTimes } from "../lib/ayah-align";
import { activeAyahIndex } from "../lib/ayah-timeline";
import { ayahOwnText, loadBySurah } from "../lib/quran-corpus";
import type { TranscriptSegment } from "../lib/detect-audio";

let failures = 0;

function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) {
    console.log(`        got  ${JSON.stringify(got)}`);
    console.log(`        want ${JSON.stringify(want)}`);
  }
}

/** A transcript line reciting a run of ayat of `surah`, verbatim. */
function line(
  surah: number,
  from: number,
  to: number,
  startSeconds: number,
  endSeconds: number,
): TranscriptSegment {
  const ayat = loadBySurah().get(surah)!;
  const text = ayat
    .filter((a) => a.ayah >= from && a.ayah <= to)
    .map((a) => a.text)
    .join(" ");
  return { startSeconds, endSeconds, text };
}

// ---------------------------------------------------------------------------
// 1. The Fatihah hold. Two stretches of Al-Baqarah with a minute between them
//    that belongs to no ayah of it — a rakah boundary. The last ayah before
//    the break must NOT stay highlighted across it.
//
//    This is the regression: an ayah's end used to be set to wherever the next
//    matched ayah began, so on the six-rakah Taraweeh recording ayah 10 was
//    highlighted for 90 seconds, ayah 27 for 96.5 and ayah 16 for 80.7 — each
//    of them across a whole Al-Fatihah.
// ---------------------------------------------------------------------------
{
  const aligned = alignAyat(
    [
      line(2, 2, 5, 0, 40),
      // 60 seconds of something that isn't Al-Baqarah, leaving no trace.
      line(2, 6, 9, 100, 140),
    ],
    2,
  )!;

  // The last ayah of the first stretch must end shortly after that stretch
  // does (40s), not carry on to where the next one starts (100s). Asserted on
  // the end rather than the span, because the span also contains the ayah's
  // own recitation, which is not what the bound is about.
  const five = aligned.timings.find((t) => t.ayah === 5)!;
  check(
    "rakah break: the ayah before it ends with it, not at the next stretch",
    Math.round(five.endSeconds) <= 45,
    true,
  );
  check(
    "rakah break: nothing is highlighted in the middle of it",
    activeAyahIndex(aligned.timings, 70),
    -1,
  );
  check(
    "rakah break: the recitation is picked back up after it",
    aligned.timings[activeAyahIndex(aligned.timings, 120)].ayah >= 6,
    true,
  );
}

// ---------------------------------------------------------------------------
// 2. Consecutive ayat still join up. The bound above must not reintroduce a
//    highlight that blinks off between every ayah — whisper's last matched
//    word of an ayah lands a beat before the next ayah's first.
// ---------------------------------------------------------------------------
{
  const aligned = alignAyat(
    [line(2, 2, 5, 0, 40), line(2, 6, 9, 41, 80)],
    2,
  )!;

  const gaps = [];
  for (let i = 1; i < aligned.timings.length; i++) {
    const g = aligned.timings[i].startSeconds - aligned.timings[i - 1].endSeconds;
    if (g > 0.001) gaps.push([aligned.timings[i - 1].ayah, +g.toFixed(2)]);
  }
  check("continuous recitation: no gaps between consecutive ayat", gaps, []);
}

// ---------------------------------------------------------------------------
// 3. Ayat nobody heard get straight-lined across, and the ayah before them
//    must not also claim that stretch. It used to run all the way to the next
//    *matched* ayah, overlapping every ayah being filled in between — masked
//    in the view, because the lookup takes the last entry that has started,
//    and wrong in the stored data for anything else that reads it.
// ---------------------------------------------------------------------------
{
  // A line covering 2-5, then one covering 12-15: everything between was
  // recited but not transcribed, at a plausible pace.
  const aligned = alignAyat(
    [line(2, 2, 5, 0, 40), line(2, 12, 15, 60, 100)],
    2,
  )!;

  const overlaps = [];
  const sorted = [...aligned.timings].sort((a, b) => a.startSeconds - b.startSeconds);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startSeconds < sorted[i - 1].endSeconds - 0.001) {
      overlaps.push([sorted[i - 1].ayah, sorted[i].ayah]);
    }
  }
  check("interpolated ayat: no entry overlaps the next", overlaps, []);
  check(
    "interpolated ayat: the gap was actually filled",
    aligned.timings.some((t) => t.confidence < 1),
    true,
  );
}

// ---------------------------------------------------------------------------
// 4. The tap-to-seek boundary. `HTMLMediaElement.currentTime` does not read
//    back what you assign it — measured, setting 319.9704938271605 read back
//    as 319.970493, below the ayah's own start — so tapping an ayah lit the
//    one before it. The lookup has to tolerate landing a hair early.
// ---------------------------------------------------------------------------
{
  const timings = [
    { ayah: 41, startSeconds: 309.56, endSeconds: 319.9704938271605, confidence: 1 },
    { ayah: 42, startSeconds: 319.9704938271605, endSeconds: 325.13, confidence: 1 },
  ];

  check(
    "seeking to an ayah's start lights that ayah, not the one before",
    timings[activeAyahIndex(timings, 319.970493)].ayah,
    42,
  );
  check(
    "and an mp3 frame's worth early still does",
    timings[activeAyahIndex(timings, 319.9704938271605 - 0.026)].ayah,
    42,
  );
  check(
    "but a second early is still the previous ayah",
    timings[activeAyahIndex(timings, 318.97)].ayah,
    41,
  );
  check("before the first ayah, nothing", activeAyahIndex(timings, 10), -1);
  check("after the last, nothing", activeAyahIndex(timings, 400), -1);
}

// An excerpt from deep in a surah. The cursor used to start at word 0 for
// every recording, and a line is only searched for a few hundred words ahead
// of it, so An-Nisa 157-158 — thousands of words in — matched nothing at all.
{
  const clip = [line(4, 157, 157, 12, 48), line(4, 158, 158, 49, 60)];

  check("an excerpt far into a surah is not found from word 0", alignAyat(clip, 4), null);

  const hinted = alignAyat(clip, 4, { startAyah: 157 });
  check(
    "but is found from the ayah it is tagged as opening on",
    hinted && [hinted.firstAyah, hinted.lastAyah],
    [157, 158],
  );
  check(
    "a tag naming the wrong place still finds nothing",
    alignAyat(clip, 4, { startAyah: 20 }),
    null,
  );

  // Al-A'raf 86-89, tagged as opening on 86: nothing before the tag may be
  // placed, however well a stray line matches back there.
  const araf = alignAyat(
    [line(7, 86, 86, 0, 30), line(7, 87, 87, 30, 55), line(7, 85, 85, 56, 60)],
    7,
    { startAyah: 86 },
  )!;
  check(
    "nothing before a tagged opening is ever placed",
    araf.timings.filter((t) => t.ayah < 86).length,
    0,
  );
}

// Where a measured ayah ends. The figures are the six-rakah Al-Baqarah's:
// ayah 10 is the last before a rukuh, its last character is at 234.9s, the
// note is held to a pause at 237.0s, and ayah 11 does not start until 298.1s.
{
  const at = (ayah: number, startSeconds: number) => ({
    ayah,
    startSeconds,
    endSeconds: startSeconds + 1,
    confidence: 0.6,
  });
  const seeds = [at(9, 205), at(10, 222), at(11, 297), at(12, 310)];
  const measured = new Map([
    [9, { startSeconds: 205.2, endSeconds: 219.4 }],
    [10, { startSeconds: 221.8, endSeconds: 234.9 }],
    [11, { startSeconds: 298.1, endSeconds: null }],
    [12, { startSeconds: 311.0, endSeconds: 320.2 }],
  ]);
  const silences = [
    { start: 219.6, end: 221.8 },
    { start: 237.0, end: 239.5 },
    { start: 330.0, end: 331.0 },
  ];
  const out = withMeasuredTimes(seeds, measured, silences);
  const end = (n: number) => out.find((t) => t.ayah === n)!.endSeconds;

  check("a breath between two ayat: the first runs to the second", end(9), 221.8);
  check("before a rukuh: ends at the pause after its last character", end(10), 237.0);
  check("an end that wasn't measured still runs to the next ayah", end(11), 311.0);
  check(
    "a pause too far off to be this ayah's is not waited for",
    end(12),
    320.2,
  );
  check(
    "and nothing is lit through the rukuh",
    activeAyahIndex(out, 260),
    -1,
  );
  check(
    "without the silence scan the last character is the end",
    withMeasuredTimes(seeds, measured).find((t) => t.ayah === 10)!.endSeconds,
    234.9,
  );
}

// ---------------------------------------------------------------------------
/** As `line`, but each ayah's own words: no Basmala run into ayah 1. */
function own(surah: number, from: number, to: number, startSeconds: number, endSeconds: number): TranscriptSegment {
  const text = loadBySurah().get(surah)!
    .filter((a) => a.ayah >= from && a.ayah <= to)
    .map((a) => ayahOwnText(surah, a.ayah, a.text))
    .join(" ");
  return { startSeconds, endSeconds, text };
}

// ---------------------------------------------------------------------------
// N. A reciter going back. Youssef Gebril's Al-Alaq is ayat 1-5, then 1-5
//    again, then on to the end; with every word of an ayah pooled, the second
//    recitation lit nothing (48s dark). Each recitation is now its own pass,
//    and an ayah heard twice is lit twice. Two lines per ayah run, as fine
//    transcripts give.
// ---------------------------------------------------------------------------
{
  const aligned = alignAyat(
    [
      own(96, 1, 2, 3, 12),
      own(96, 3, 3, 12, 20),
      own(96, 4, 5, 20, 38),
      own(96, 1, 2, 40, 50),
      own(96, 3, 3, 50, 58),
      own(96, 4, 5, 58, 76),
      own(96, 6, 7, 78, 92),
      own(96, 8, 9, 92, 104),
    ],
    96,
  )!;
  const order = aligned.timings.map((t) => t.ayah);
  check("ayat gone back over appear once per recitation, in recited order",
    order, [1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  check("the second recitation of ayah 1 is lit while it is recited",
    aligned.timings[activeAyahIndex(aligned.timings, 41)].ayah, 1);
  check("and ayah 3 again on its second time",
    aligned.timings[activeAyahIndex(aligned.timings, 53)].ayah, 3);
  check("the range is still 1-9, all heard", [aligned.firstAyah, aligned.lastAyah, aligned.coverage], [1, 9, 1]);
  check("starts never go backwards in time",
    aligned.timings.every((t, i, a) => i === 0 || t.startSeconds >= a[i - 1].startSeconds), true);

  // One misheard line that happens to match earlier text is not a repeat: it
  // is folded back, and the timeline is what it was before passes existed.
  const stray = alignAyat(
    [
      own(96, 1, 2, 3, 12),
      own(96, 3, 3, 12, 20),
      own(96, 4, 5, 20, 38),
      own(96, 1, 1, 40, 44),
      own(96, 6, 7, 44, 58),
      own(96, 8, 9, 58, 70),
    ],
    96,
  )!;
  check("a single stray line back does not start a repeat",
    stray.timings.map((t) => t.ayah), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
}

console.log(failures === 0 ? "\nall good" : `\n${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
