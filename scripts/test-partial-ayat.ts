/**
 * Covers lib/partial-ayat.ts (an ayah only partly recited at a clip's edge)
 * and the matching guard in lib/ayah-align.ts (such an ayah is never lit).
 *
 * The first case is the owner's reel, Dec 1 2026: Abdullah Abualnaja,
 * Al-Baqarah filed 26-27, opening on the last five words of 2:26. Its words
 * are the CTC measurement of that file. The rest are built from the corpus
 * with times laid out at a steady pace, one shape each.
 *
 *   pnpm test:partial-ayat
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { alignAyat } from "../lib/ayah-align";
import { wordsForCheck } from "../lib/cut-check";
import type { CtcWord } from "../lib/measured-words";
import { findPartialAyat, type PartialAyat } from "../lib/partial-ayat";
import { loadBySurah } from "../lib/quran-corpus";

let fail = 0;
function check(label: string, got: string, want: string) {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(58)} ${got}${ok ? "" : `   want: ${want}`}`);
}

const show = (r: PartialAyat) =>
  [
    r.head ? `head ${r.head.ayah}→${r.head.keptAyah} @${r.head.endSeconds.toFixed(2)}` : "no head",
    r.tail ? `tail ${r.tail.ayah}→${r.tail.keptAyah} @${r.tail.startSeconds.toFixed(2)}` : "no tail",
    r.noWholeAyah ? "no whole ayah" : "",
    r.unsure.length ? "unsure" : "",
  ].filter(Boolean).join(", ");

/** Words as the CTC model would give them: 0.6s each, 0.1s apart, a 0.8s breath between ayat. */
function said(pieces: { text: string[]; pauseBefore?: number }[]): CtcWord[] {
  const out: CtcWord[] = [];
  let t = 0.5;
  for (const p of pieces) {
    t += p.pauseBefore ?? 0.8;
    for (const w of p.text) {
      out.push({ text: w, start: t, end: t + 0.6 });
      t += 0.7;
    }
  }
  return out;
}
const ayah = (s: number, a: number) => loadBySurah().get(s)![a - 1].words;
const all = () => true;
const run = (raw: CtcWord[], surah: number) => findPartialAyat(wordsForCheck(raw), surah, null, all);

// 1. The reel.
const reel = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "partial-ayat-baqarah-26-27.json"), "utf8")) as CtcWord[];
check("the reel: 2:26's last five words come off", show(run(reel, 2)), "head 26→27 @6.63, no tail");

// 2. A whole ayah after something that is not an ayah's tail (an isti'adha) stays.
check(
  "an isti'adha before a whole ayah is left alone",
  show(run(said([{ text: ["اعوذ", "بالله", "من", "الشيطان", "الرجيم"] }, { text: ayah(2, 27) }, { text: ayah(2, 28) }]), 2)),
  "no head, no tail",
);

// 3. Whole ayat, start to end.
check("whole ayat 27-28 are left alone", show(run(said([{ text: ayah(2, 27) }, { text: ayah(2, 28) }]), 2)), "no head, no tail");

// 4. Opening inside an ayah the matcher places: 2:255 from its twelfth word.
const kursi = ayah(2, 255);
check(
  "opening at 2:255 word 12, nothing before it, is cut to 2:256",
  show(run(said([{ text: kursi.slice(11) }, { text: ayah(2, 256) }]), 2)).replace(/@[\d.]+/, "@t"),
  "head 255→256 @t, no tail",
);

// 5. Ending inside an ayah: 2:256 whole, then the first five words of 2:257.
check(
  "ending at 2:257 word 5 is cut back to the end of 2:256",
  show(run(said([{ text: ayah(2, 255) }, { text: ayah(2, 256) }, { text: ayah(2, 257).slice(0, 5) }]), 2)).replace(/@[\d.]+/, "@t"),
  "no head, tail 257→256 @t",
);

// 6. One fragment and nothing whole: 2:255 from word 12 to its end.
check(
  "2:255 from word 12, alone, holds no whole ayah",
  show(run(said([{ text: kursi.slice(11) }]), 2)),
  "no head, no tail, no whole ayah, unsure",
);

// 7. The Basmala is not part of ayah 1 here, though the corpus writes it in.
const own1 = (s: number) => ayah(s, 1).slice(4);
check(
  "Bismillah then all of 109:1 is whole",
  show(run(said([{ text: ["بسم", "الله", "الرحمن", "الرحيم"] }, { text: own1(109) }, { text: ayah(109, 2) }, { text: ayah(109, 3) }]), 109)),
  "no head, no tail",
);
check(
  "a Basmala whose first word went unheard is not a partial 37:1",
  show(run(said([{ text: ["الله", "الرحمن", "الرحيم"] }, { text: own1(37) }, { text: ayah(37, 2) }, { text: ayah(37, 3) }, { text: ayah(37, 4) }]), 37)),
  "no head, no tail",
);
// The library's own openings (90s measured, Dec 1 2026), each read as a
// partial ayah 1 before the Basmala was taken out of it: As-Saffat would have
// lost 37:1 whole.
for (const [file, surah] of [["saffat", 37], ["kafirun", 109], ["mulk", 67]] as const) {
  const raw = JSON.parse(readFileSync(path.join(__dirname, "fixtures", `partial-ayat-${file}-basmala-head.json`), "utf8")) as CtcWord[];
  check(`${file}: a real opening on the Basmala is whole`, show(run(raw, surah)).replace(/, no tail$/, "").replace(/^no head.*/, "no head"), "no head");
}
// 8. One word is not a fragment.
check(
  "a lone word before an ayah's opening is left alone",
  show(run(said([{ text: ["الحكيم"] }, { text: ayah(31, 10) }, { text: ayah(31, 11) }]), 31)),
  "no head, no tail",
);

// ---- ayah-align: an excerpt opening inside an ayah never lights it.
const lines = (words: string[][], from = 0) => {
  let t = from;
  return words.map((ws) => {
    const seg = { startSeconds: t, endSeconds: t + ws.length * 0.7, text: ws.join(" ") };
    t = seg.endSeconds + 0.5;
    return seg;
  });
};
const chunk = (ws: string[], n = 6) => Array.from({ length: Math.ceil(ws.length / n) }, (_, i) => ws.slice(i * n, i * n + n));
{
  const tail26 = ayah(2, 26).slice(-8);
  const a = alignAyat(lines([...chunk(tail26), ...chunk(ayah(2, 27)), ...chunk(ayah(2, 28))]), 2, { startAyah: 26 });
  check("excerpt filed 26-28, opening on 2:26's last 8 words: lit", a ? a.timings.map((t) => t.ayah).join(",") : "none", "27,28");
  const b = alignAyat(lines([...chunk(ayah(2, 26)), ...chunk(ayah(2, 27))]), 2, { startAyah: 26 });
  check("excerpt opening on all of 2:26: lit", b ? b.timings.map((t) => t.ayah).join(",") : "none", "26,27");
  const c = alignAyat(lines([...chunk(ayah(2, 27)), ...chunk(ayah(2, 28)), ...chunk(ayah(2, 29).slice(0, 6))]), 2, { startAyah: 27 });
  check("excerpt ending on 2:29's first 6 words: lit", c ? c.timings.map((t) => t.ayah).join(",") : "none", "27,28");
}

console.log(fail ? `\n${fail} FAILING` : "\nall partial-ayat checks passed");
process.exit(fail ? 1 : 0);
