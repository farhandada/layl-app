/**
 * Does the cut check catch the cuts that took recitation, and pass their fixes?
 *
 *   pnpm test:cut-check
 *
 * Every fixture is a real recording's measured words and loudness around a
 * cut that `pnpm cuts:check` found in production on Nov 29 2026 and that was
 * confirmed by transcribing the audio either side of it. Each is checked
 * twice: as it was stored (must be flagged, at the edge that was wrong) and
 * as it was fixed (that edge must come out clean). A check that only passed
 * the fixes would pass with the rule deleted; one that only failed the old
 * cuts could be flagging everything.
 */
import fs from "node:fs";
import path from "node:path";
import { checkCut, joinReadsWhole, wordsForCheck, type CutIssue } from "@/lib/cut-check";
import { ENVELOPE_RATE } from "@/lib/audio-onset";

type Fixture = { source: string; from: number; words: { text: string; start: number; end: number }[]; env: number[] };

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failures++;
}

function load(name: string) {
  const fx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts/fixtures", name), "utf8")) as Fixture;
  // The envelope in original offsets, silence before the window.
  const env = new Float64Array(Math.round(fx.from * ENVELOPE_RATE) + fx.env.length).fill(-100);
  env.set(fx.env, Math.round(fx.from * ENVELOPE_RATE));
  const words = wordsForCheck(fx.words);
  const duration = env.length / ENVELOPE_RATE;
  /** Every issue with each of `cuts`, the others cut too. */
  return (surah: number, cuts: { start: number; end: number }[]) => {
    const kept = (t: number) => !cuts.some((c) => t >= c.start && t < c.end);
    return cuts.map((c) => checkCut(c, words, surah, env, kept, duration));
  };
}

const show = (xs: CutIssue[]) => xs.map((i) => `${i.severity} ${i.kind}@${i.at.toFixed(2)}`).join(", ") || "none";
const hardAt = (xs: CutIssue[], at: number) => xs.some((i) => i.severity === "hard" && Math.abs(i.at - at) < 0.5);
const anyAt = (xs: CutIssue[], at: number) => xs.some((i) => Math.abs(i.at - at) < 0.5);

// Al-Anbiya: one cut held a whole rakah's recitation, ayat 36-44, between two
// rukuh-and-Fatihah stretches. Split in two, the ayat are kept.
{
  const run = load("cut-check-anbiya-36-44.json");
  const [old] = run(21, [{ start: 1369.09, end: 1810.3 }]);
  check("Al-Anbiya: the cut holding 36-44 is flagged", old.some((i) => i.kind === "surahInside" && i.severity === "hard"), show(old));
  const fixed = run(21, [{ start: 1369.09, end: 1485.3 }, { start: 1633.0, end: 1810.3 }]).flat();
  check("Al-Anbiya: split around 36-44, no recitation inside", !fixed.some((i) => i.kind === "surahInside" && i.severity === "hard"), show(fixed));
  check("Al-Anbiya: 36 opens and 44 ends whole", !fixed.some((i) => i.kind === "endsMidAyah" || i.kind === "resumesMidAyah"), show(fixed));
}

// Al-Ankabut: the cut ran on through "wa yasta'jilunaka", the first word of
// 29:53, fused by the CTC model onto the Fatihah's "ad-dallin".
{
  const run = load("cut-check-ankabut-53.json");
  const [old] = run(29, [{ start: 198.79, end: 301.32 }]);
  check("Al-Ankabut: the end inside 29:53 is flagged", hardAt(old, 301.32), show(old));
  const [fixed] = run(29, [{ start: 198.79, end: 299.15 }]);
  check("Al-Ankabut: ended at the quiet before 29:53, its edge is clean", !anyAt(fixed, 299.15), show(fixed));
}

// At-Tawbah: the same shape, "at-ta'ibun" of 9:112 fused onto "ad-dallin".
{
  const run = load("cut-check-tawbah-112.json");
  const [old] = run(9, [{ start: 896.81, end: 1008.2 }]);
  check("At-Tawbah: the end inside 9:112 is flagged", hardAt(old, 1008.2), show(old));
  const [fixed] = run(9, [{ start: 896.81, end: 1005.5 }]);
  check("At-Tawbah: ended before 9:112's first word, its edge is clean", !anyAt(fixed, 1005.5), show(fixed));
}

// Yunus: the cut started after the Basmala and "al-hamdu lillah", which were
// kept, in Gebril's unbroken voice; 10:10 itself ends on "al-hamdu lillahi
// rabbil 'alamin", so only the sound tells them apart.
{
  const run = load("cut-check-yunus-basmala.json");
  const [old] = run(10, [{ start: 383.37, end: 427.23 }]);
  check("Yunus: the start inside the Basmala is flagged", hardAt(old, 383.37), show(old));
  const [fixed] = run(10, [{ start: 376.9, end: 427.23 }]);
  check("Yunus: started at the pause after 10:10, its edge is clean", !anyAt(fixed, 376.9), show(fixed));
}

// Al-Ma'idah: a rukuh cut began at a breath inside 5:95, and its last four
// words, garbled past placing, went with it. The fading voice before the edge
// read as the missing words heard; only the tokens inside the cut tell.
{
  const run = load("cut-check-maidah-95.json");
  const [old] = run(5, [{ start: 509.09, end: 700.68 }]);
  check("Al-Ma'idah: the start inside 5:95 is flagged hard", hardAt(old, 509.09), show(old));
  const [fixed] = run(5, [{ start: 517.45, end: 700.68 }]);
  check("Al-Ma'idah: started after 'dhu-ntiqam', no ayah left short", !fixed.some((i) => i.kind === "endsMidAyah"), show(fixed));
}

// Hearing a join: what whisper wrote either side, against the corpus.
{
  const p = (surah: number, ayah: number) => ({ surah, ayah, firstOfAyah: false, lastOfAyah: true, nextWord: null, wordOfAyah: 0 });
  const yunus = joinReadsWhole("بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ الْحَمْدُ لِلَّهِ رَبِّ", null, p(10, 10), null);
  check("hearing: a Basmala kept before the cut does not read as 10:10's end", !yunus.beforeOk);
  const hajj = joinReadsWhole("الَّذِينَ كَفَرُوا وَبِئْسَ الْمَصِيرُ", "يَا أَيُّهَا النَّاسُ ضُرِبَ مَثَلٌ", p(22, 72), p(22, 73));
  check("hearing: 22:72 into 22:73, 'ya ayyuha' heard as two words", hajj.beforeOk && hajj.afterOk);
  const ankabut = joinReadsWhole(null, "بِالْعَذَابِ وَلَوْلَا أَجَلٌ مُسَمًّى", null, p(29, 53));
  check("hearing: 29:53 resumed at its second word does not read as its opening", !ankabut.afterOk);
  const tawbah = joinReadsWhole(null, "الْعَابِدُونَ الْحَامِدُونَ السَّائِحُونَ الرَّاكِعُونَ", null, { ...p(9, 112), firstOfAyah: true });
  check("hearing: 9:112 resumed at 'al-'abidun' does not read as 'at-ta'ibun'", !tawbah.afterOk);
  const tawbahWhole = joinReadsWhole(null, "التَّائِبُونَ الْعَابِدُونَ الْحَامِدُونَ", null, p(9, 112));
  check("hearing: 9:112 from 'at-ta'ibun' reads whole", tawbahWhole.afterOk);
}

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall passed");
