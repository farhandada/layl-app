/**
 * Covers `detectAyahRange` with passages whose answer is known because they
 * were cut straight out of the corpus.
 *
 * No audio and no model: this asks the one question the matcher alone can get
 * wrong — given text that *is* the passage, does it say where the passage is.
 * That is the test the previous matcher failed (74 of 81 on exact text, with 6
 * wrong ranges at confidence 1.000), and it failed it invisibly, because every
 * measurement before it went through a transcript and the transcript took the
 * blame.
 *
 * Four kinds of case, each failing differently:
 *
 *   exact      the passage word for word. Must come back as itself.
 *   misheard   the same passage with words dropped, doubled and mangled the
 *              way a transcript does it. The surah must hold and the range
 *              stay within an ayah at each end.
 *   ambiguous  text that sits in more than one place. Naming one confidently
 *              is the failure; the right answer is a score under the bar.
 *   not Qur'an Arabic that is not recitation. Must be nothing at all.
 *
 * Deterministic: the passages are drawn from a seeded generator, so a failure
 * is the same failure on the next run.
 */
import { detectAyahRange } from "@/lib/detect-ayah";
import { AUTO_APPLY_CONFIDENCE } from "@/lib/detect-chain";
import { loadBySurah } from "@/lib/quran-corpus";

const bySurah = loadBySurah();

let seed = 20261116;
function random(): number {
  // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (n: number) => Math.floor(random() * n);

function passage(surah: number, from: number, to: number): string[] {
  return bySurah
    .get(surah)!
    .filter((a) => a.ayah >= from && a.ayah <= to)
    .flatMap((a) => a.words);
}

/** Roughly what a transcript does to a passage: one word in five is wrong. */
function mishear(words: string[]): string[] {
  const out: string[] = [];
  for (const word of words) {
    const r = random();
    if (r < 0.07) continue; // dropped
    if (r < 0.1) out.push(word, word); // doubled
    else if (r < 0.2) out.push(word.slice(0, -1) + "ق"); // mangled
    else out.push(word);
  }
  return out;
}

let failures = 0;
function fail(message: string) {
  failures++;
  if (failures <= 25) console.log(`FAIL  ${message}`);
}

const CASES = 1500;
let exactRight = 0;
let exactHeld = 0;
let heardRight = 0;
let heardNear = 0;
let heardConfidentlyWrong = 0;
let tried = 0;

for (let n = 0; n < CASES; n++) {
  const surah = 1 + pick(114);
  const ayat = bySurah.get(surah)!;
  const from = 1 + pick(ayat.length);
  const to = Math.min(ayat.length, from + pick(25));
  const truth = passage(surah, from, to);
  // Under five words is under what any matcher could place; the app's own
  // floor refuses them and that is the right answer, not a miss.
  if (truth.length < 8) continue;
  const name = `${surah}:${from}-${to}`;

  const exact = detectAyahRange(truth.join(" "));
  const exactOk = exact?.surahNumber === surah && exact.ayahStart === from && exact.ayahEnd === to;
  if (exactOk) exactRight++;
  else if (!exact || exact.confidence < AUTO_APPLY_CONFIDENCE) exactHeld++;
  else {
    fail(
      `exact ${name} came back ${exact.surahNumber}:${exact.ayahStart}-${exact.ayahEnd} at ${exact.confidence}`,
    );
  }

  const heard = detectAyahRange(mishear(truth).join(" "));
  const near =
    heard?.surahNumber === surah &&
    Math.abs(heard.ayahStart - from) <= 1 &&
    Math.abs(heard.ayahEnd - to) <= 1;
  if (near) heardNear++;
  if (heard?.surahNumber === surah && heard.ayahStart === from && heard.ayahEnd === to) heardRight++;
  if (heard && !near && heard.confidence >= AUTO_APPLY_CONFIDENCE) {
    heardConfidentlyWrong++;
    console.log(
      `      misheard ${name} came back ${heard.surahNumber}:${heard.ayahStart}-${heard.ayahEnd} at ${heard.confidence}`,
    );
  }
  tried++;
}

console.log(`exact text:    ${exactRight} of ${tried} placed exactly, ${exactHeld} held for a person, ${tried - exactRight - exactHeld} wrong above the bar`);
console.log(`misheard text: ${heardNear} of ${tried} within an ayah (${heardRight} exactly), ${heardConfidentlyWrong} wrong above the bar`);

/*
 * Exact text has no excuse, so a single confident wrong answer fails above.
 * Misheard text is bounded rather than perfect, and the bounds are where it
 * stood when this was written — 1384 of 1395 within an ayah, one wrong above
 * the bar (Sad 63-78 read as 65-78: both opening ayat are short and the dice
 * took a word from each). With one word in five damaged, an ayah of three
 * words is sometimes simply not there to find. What must not happen is that
 * number drifting, which is what these two lines are for.
 */
if (heardNear / tried < 0.98) fail(`misheard text within an ayah fell to ${heardNear} of ${tried}`);
if (heardConfidentlyWrong > 3) fail(`${heardConfidentlyWrong} misheard passages were wrong above the bar`);

function check(name: string, ok: boolean, detail = "") {
  if (!ok) fail(`${name}${detail ? ` — ${detail}` : ""}`);
  else console.log(`ok    ${name}`);
}
const show = (d: ReturnType<typeof detectAyahRange>) =>
  d ? `${d.surahNumber}:${d.ayahStart}-${d.ayahEnd} at ${d.confidence}` : "nothing";

// The four the old matcher got wrong on the exact text. Named, because each is
// a different reason to follow the text in order.
for (const [surah, from, to, why] of [
  [79, 1, 24, "two-word ayat at the start"],
  [88, 1, 20, "two-word ayat in the middle"],
  [109, 5, 6, "ayah 5 is ayah 3 again"],
  [101, 9, 11, "opens like Al-Haqqah 3"],
  [114, 2, 6, "three two-word ayat in a row"],
] as const) {
  const d = detectAyahRange(passage(surah, from, to).join(" "));
  check(
    `${surah}:${from}-${to} (${why})`,
    d?.surahNumber === surah && d.ayahStart === from && d.ayahEnd === to,
    show(d),
  );
}

// A long recording goes through piece by piece; the answer must not depend on
// where the pieces happened to be cut.
{
  const d = detectAyahRange(passage(2, 1, 286).join(" "));
  check("all of Al-Baqarah, 6,000 words", d?.surahNumber === 2 && d.ayahStart === 1 && d.ayahEnd === 286, show(d));
}

// An isti'adha and a Basmala in front, "sadaqa Allahu al-azim" behind: what a
// reciter actually says around a passage. Neither may move the range.
{
  const text = `اعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم ${passage(36, 1, 12).join(" ")} صدق الله العظيم`;
  const d = detectAyahRange(text);
  check("a passage with the reciter's own opening and close", d?.surahNumber === 36 && d.ayahStart === 1 && d.ayahEnd === 12, show(d));
}

// A rakah as a reel has it: Al-Fatihah, then the surah. The Fatihah is not a
// rival reading and not evidence against the surah — a real reel of exactly
// this came back as At-Tin at 0.55 and went to Needs tagging.
{
  const alone = detectAyahRange(passage(95, 1, 8).join(" "));
  const d = detectAyahRange(`${passage(1, 2, 7).join(" ")} ${passage(95, 1, 8).join(" ")}`);
  check(
    "a Fatihah in front does not cost the surah its score",
    d?.surahNumber === 95 && d.ayahStart === 1 && d.ayahEnd === 8 && d.confidence === alone?.confidence,
    `${show(d)} against ${show(alone)} alone`,
  );
}

// Three short surahs recited together are neighbours in the text, so every
// word lines up — and no single label is right. Must not be applied unasked.
{
  const d = detectAyahRange(
    [passage(112, 1, 4), passage(113, 1, 5), passage(114, 1, 6)].map((w) => w.join(" ")).join(" "),
  );
  check("several surahs in a row are held for a person", !d || d.confidence < AUTO_APPLY_CONFIDENCE, show(d));
}

// Ar-Rahman's refrain is the same six words thirty-one times. On its own it
// names the surah and cannot say which ayah — it must not pretend to.
{
  const d = detectAyahRange(passage(55, 13, 13).join(" ") + " " + passage(55, 13, 13).join(" "));
  check("a refrain alone is not applied without asking", !d || d.confidence < AUTO_APPLY_CONFIDENCE, show(d));
}

// The dhikr of rukuh and sujood, as a Taraweeh recording has it between
// rakahs. The old matcher read stretches like this as "Sad 74".
{
  const d = detectAyahRange(
    "الله اكبر سبحان ربي العظيم سبحان ربي العظيم سبحان ربي العظيم سمع الله لمن حمده ربنا ولك الحمد الله اكبر سبحان ربي الاعلى سبحان ربي الاعلى سبحان ربي الاعلى الله اكبر",
  );
  check("the dhikr between rakahs is not a passage", !d || d.confidence < AUTO_APPLY_CONFIDENCE, show(d));
}

for (const [name, text] of [
  ["a news sentence", "اعلنت وزارة الصحة اليوم عن افتتاح مستشفى جديد في العاصمة بحضور عدد من المسؤولين"],
  ["a khutbah opening", "ايها الاخوة الكرام نتحدث اليوم عن فضل الصدقة واثرها في حياة المسلم وكيف يكون المسلم كريما"],
  ["English", "welcome back to the channel today we are going to talk about something different"],
] as const) {
  const d = detectAyahRange(text);
  check(`${name} is nothing`, d === null, show(d));
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
