/**
 * Ayat said again that the timeline misses (lib/missed-passes.ts), from
 * corpus text with no audio and no model.
 *
 * Mostly the refusals: a refrain that reads as several ayat, an ayah from
 * elsewhere in the surah, two words that happen to line up, words inside a
 * confirmed break. Lighting the wrong ayah is worse than the dark it fills.
 */
import { arabicWords } from "../lib/arabic";
import { ayahWords } from "../lib/read-along";
import { confirmsPass, passCandidates, withPasses, type HeardWord } from "../lib/missed-passes";
import { loadBySurah } from "../lib/quran-corpus";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok ? "" : ` — ${detail}`}`);
}
const a = (ayah: number, start: number, end: number) => ({ ayah, startSeconds: start, endSeconds: end, confidence: 1 });
const show = (list: { ayah: number; startSeconds: number; endSeconds: number }[]) =>
  list.map((p) => `${p.ayah}@${p.startSeconds.toFixed(1)}-${p.endSeconds.toFixed(1)}`).join(", ") || "none";

/** An ayah's words as the CTC model would hand them back: one per 0.6s from `at`. */
function said(surah: number, ayah: number, at: number, drop: (i: number) => boolean = () => false): HeardWord[] {
  const text = loadBySurah().get(surah)!.find((x) => x.ayah === ayah)!.text;
  return arabicWords(text)
    .map((w, i) => ({ text: w, startSeconds: at + i * 0.6, endSeconds: at + i * 0.6 + 0.5, i }))
    .filter((w) => !drop(w.i))
    .map(({ text: t, startSeconds, endSeconds }) => ({ text: t, startSeconds, endSeconds }));
}

// Al-Hashr: Maher Al Meaqli recites 21 twice.
{
  const text = ayahWords(59);
  const timings = [a(20, 0, 10), a(21, 10, 20), a(22, 34, 45)];
  const got = passCandidates(said(59, 21, 21), timings, text, [], 45);
  check("an ayah said again in the gap after it is found", got.length === 1 && got[0].ayah === 21 && got[0].startSeconds >= 20 && got[0].endSeconds <= 34, show(got));
  check("an empty gap holds nothing", passCandidates([], timings, text, [], 45).length === 0);
  check(
    "a gap under four seconds is not looked in",
    passCandidates(said(59, 21, 20.2), [a(20, 0, 10), a(21, 10, 20), a(22, 23.5, 30)], text, [], 30).length === 0,
  );
  const damaged = passCandidates(said(59, 21, 21, (i) => i % 5 === 2), timings, text, [], 45);
  check("one word in five lost: still found", damaged.length === 1 && damaged[0].ayah === 21, show(damaged));
  const two = passCandidates(said(59, 21, 21, (i) => i > 1), timings, text, [], 45);
  check("two words of a long ayah are not enough", two.length === 0, show(two));
  check(
    "an ayah from elsewhere in the surah is not looked for",
    passCandidates(said(59, 5, 21), timings, text, [], 45).length === 0,
  );
  check(
    "words inside a confirmed break are the break's",
    passCandidates(said(59, 21, 21), timings, text, [{ startSeconds: 20, endSeconds: 34 }], 45).length === 0,
  );
  const both = passCandidates([...said(59, 20, 21), ...said(59, 21, 40)], [a(20, 0, 10), a(21, 10, 20), a(22, 70, 80)], text, [], 80);
  check("two ayat gone back over: both", both.length === 2 && both[0].ayah === 20 && both[1].ayah === 21, show(both));
  const ending = passCandidates(said(59, 24, 52), [a(23, 30, 40), a(24, 40, 51)], text, [], 75);
  check("the last ayah said again after it", ending.length === 1 && ending[0].ayah === 24, show(ending));
}

// Ar-Rahman: "فبأي آلاء ربكما تكذبان" is 13, 16, 18, 21 … word for word.
{
  const text = ayahWords(55);
  const got = passCandidates(said(55, 16, 30), [a(16, 10, 15), a(17, 15, 28), a(18, 40, 44)], text, [], 44);
  check("a refrain that reads as several nearby ayat names none", got.length === 0, show(got));
}

// The second opinion.
{
  const text = ayahWords(59);
  const pass = { ayah: 21, startSeconds: 21, endSeconds: 33 };
  const own = loadBySurah().get(59)!.find((x) => x.ayah === 21)!.text;
  const next = loadBySurah().get(59)!.find((x) => x.ayah === 22)!.text;
  check("whisper hearing the same ayah confirms it", confirmsPass(own, pass, text));
  check("whisper hearing the next ayah does not", !confirmsPass(next, pass, text));
  check("whisper hearing nothing does not", !confirmsPass("", pass, text));
  check("whisper hearing a few of its words does not", !confirmsPass(arabicWords(own).slice(0, 2).join(" "), pass, text));
}

// Served.
{
  const timings = [a(10, 238, 298), a(11, 298.1, 303.5), a(12, 303.5, 314.1)];
  const joined = withPasses(timings, [{ ayah: 11, startSeconds: 291.09, endSeconds: 297 }]);
  check(
    "a pass running into its own ayah's late start moves the start (Al-Baqarah 11)",
    joined.length === 3 && joined[1].ayah === 11 && joined[1].startSeconds === 291.09 && joined[1].endSeconds === 303.5,
    show(joined),
  );
  const apart = withPasses([a(20, 0, 10), a(21, 10, 20), a(22, 34, 45)], [{ ayah: 21, startSeconds: 22, endSeconds: 32 }]);
  check(
    "a pass apart from its ayah is a second recitation, in time order",
    apart.map((t) => t.ayah).join(",") === "20,21,21,22" && apart[2].startSeconds === 22,
    show(apart),
  );
  check("no passes leaves the timeline as it is", withPasses(timings, null) === timings);
}

if (failures) {
  console.error(`\n${failures} missed-pass check(s) failed`);
  process.exit(1);
}
console.log("\nall missed-pass checks passed");
