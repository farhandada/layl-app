/**
 * Covers `findFatihahRecitations` without audio, on transcripts built from the
 * corpus: which stretches of a recording are Al-Fatihah, and — as important —
 * which are not.
 *
 * The finder decides what the cleanup sheet offers to delete with its box
 * already ticked, so both directions are a real failure. A Fatihah missed is
 * one left in the track; a surah's own words taken for Al-Fatihah is
 * recitation cut out. The negatives here are the phrases the two share.
 *
 * What it cannot cover is whisper: a transcript with a Fatihah's opening lost
 * at a window seam, or its times running early. For that, run the finder over
 * a real Taraweeh recording — measured on the six-rakah Al-Baqarah it finds 6
 * of 6, and 1 of 1 in an Ash-Shu'ara that has one between ayat 48 and 49.
 */
import type { TranscriptSegment } from "@/lib/detect-audio";
import { FATIHAH_ALONE_WORDS_AROUND, findFatihahRecitations, rakahFatihahs } from "@/lib/detect-boundaries";
import { loadBySurah } from "@/lib/quran-corpus";

const bySurah = loadBySurah();
const text = (surah: number, from: number, to: number) =>
  bySurah
    .get(surah)!
    .filter((a) => a.ayah >= from && a.ayah <= to)
    .map((a) => a.words.join(" "));

/** Ayat laid end to end as thirty-second lines, ten words to five seconds. */
function transcript(...parts: string[][]): { segments: TranscriptSegment[]; starts: number[] } {
  const words: { word: string; t: number }[] = [];
  const starts: number[] = [];
  let t = 0;
  for (const part of parts) {
    starts.push(t);
    for (const ayah of part) for (const word of ayah.split(" ")) {
      words.push({ word, t });
      t += 0.5;
    }
    t += 3; // the pause between one recitation and the next
  }
  const segments: TranscriptSegment[] = [];
  for (const w of words) {
    const last = segments[segments.length - 1];
    if (last && w.t < last.startSeconds + 30) {
      last.text += ` ${w.word}`;
      last.endSeconds = w.t + 0.5;
    } else {
      segments.push({ startSeconds: w.t, endSeconds: w.t + 0.5, text: w.word });
    }
  }
  return { segments, starts };
}

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok || !detail ? "" : `\n        ${detail}`}`);
}
const show = (r: { startSeconds: number; endSeconds: number }[]) =>
  r.map((x) => `${x.startSeconds.toFixed(1)}-${x.endSeconds.toFixed(1)}`).join(" ") || "none";

const FATIHAH = text(1, 1, 7);

// A Taraweeh recording, three rakahs: every Fatihah, each where it is.
{
  const { segments, starts } = transcript(FATIHAH, text(2, 1, 10), FATIHAH, text(2, 11, 20), FATIHAH, text(2, 21, 29));
  const found = findFatihahRecitations(segments);
  check("finds every Fatihah of three rakahs", found.length === 3, show(found));
  check(
    "each within five seconds of where it was put",
    found.length === 3 && [0, 2, 4].every((p, i) => Math.abs(found[i].startSeconds - starts[p]) <= 5),
    `${show(found)} against ${[0, 2, 4].map((p) => starts[p].toFixed(1)).join(" ")}`,
  );
  check(
    "none reaches into the surah after it",
    found.length === 3 && [1, 3, 5].every((p, i) => found[i].endSeconds <= starts[p] + 5),
    `${show(found)} against ${[1, 3, 5].map((p) => starts[p].toFixed(1)).join(" ")}`,
  );
}

// Recited without its Basmala, as most imams do aloud.
{
  const { segments } = transcript(text(1, 2, 7), text(36, 1, 12));
  check("finds one recited from al-hamdu", findFatihahRecitations(segments).length === 1);
}

// Al-Fatihah on its own is a recitation of Al-Fatihah.
{
  const { segments } = transcript(FATIHAH);
  check("finds it when it is the whole recording", findFatihahRecitations(segments).length === 1);
}

// The phrases other surahs share with it. Each of these scored 1.000 as a
// *line* of Al-Fatihah under the finder this replaced; none is a recitation.
for (const [surah, from, to, why] of [
  [2, 160, 166, "Al-Baqarah 163 ends ar-rahman ar-raheem"],
  [37, 171, 182, "As-Saffat closes on al-hamdu lillahi rabbi l-alameen"],
  [39, 70, 75, "Az-Zumar closes on the same"],
  [6, 40, 48, "Al-An'am 45 has it mid-passage"],
  [10, 7, 12, "Yunus 10 has it as the people of Paradise's call"],
  [59, 18, 24, "Al-Hashr 22 has ar-rahman ar-raheem"],
  [27, 26, 33, "An-Naml 30 quotes the Basmala itself"],
  [26, 1, 60, "a long surah with none in it"],
] as const) {
  const { segments } = transcript(text(surah, from, to));
  const found = findFatihahRecitations(segments);
  check(`none in ${surah}:${from}-${to} (${why})`, found.length === 0, show(found));
}

// A transcript's damage — one word in six gone — must not hide one.
{
  let n = 0;
  const thin = (ayat: string[]) => ayat.map((a) => a.split(" ").filter(() => ++n % 6 !== 0).join(" "));
  const { segments } = transcript(thin(FATIHAH), thin(text(18, 1, 10)), thin(FATIHAH), thin(text(18, 11, 20)));
  check("finds both through a damaged transcript", findFatihahRecitations(segments).length === 2, show(findFatihahRecitations(segments)));
}

check("an empty transcript has none", findFatihahRecitations([]).length === 0);

// ---- which Fatihahs are a rakah's (rakahFatihahs) ----------------------------
// The owner, Nov 22 2026: take a Fatihah out only when it is surely a rakah's.
{
  // One word a second, everywhere but inside the Fatihahs given.
  const wordsAround = (from: number, to: number, fatihahs: { startSeconds: number; endSeconds: number }[]) =>
    Array.from({ length: to - from }, (_, i) => ({ startSeconds: from + i, endSeconds: from + i + 0.6 })).filter(
      (w) => !fatihahs.some((f) => w.startSeconds >= f.startSeconds && w.startSeconds < f.endSeconds),
    );
  const at = (a: number, b: number) => ({ startSeconds: a, endSeconds: b });
  const opening = [at(0, 40)];
  check("a lone Al-Fatihah at the very start stays (a reel of Al-Fatihah then At-Tin)",
    rakahFatihahs(opening, wordsAround(0, 200, opening)).length === 0);
  const ending = [at(160, 200)];
  check("a lone Al-Fatihah at the very end stays", rakahFatihahs(ending, wordsAround(0, 200, ending)).length === 0);
  const middle = [at(375, 422)];
  check("a lone Al-Fatihah between two ayat of the surah goes (the Ash-Shu'ara Taraweeh)",
    rakahFatihahs(middle, wordsAround(0, 773, middle)).length === 1);
  const thin = [at(FATIHAH_ALONE_WORDS_AROUND - 5, FATIHAH_ALONE_WORDS_AROUND + 35)];
  check("…but not with only a few words of the surah before it",
    rakahFatihahs(thin, wordsAround(0, 300, thin)).length === 0);
  const two = [at(0, 70), at(231, 291)];
  check("two in one recording is a prayer: both go, the one at the start too",
    rakahFatihahs(two, wordsAround(0, 400, two)).length === 2);
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
