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
import { findPartialAyat, heardWhole, recitedWhole, type PartialAyat } from "../lib/partial-ayat";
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

// 8b. A source cut off mid-word (Dec 16 2026): Ahmad's TikTok of An-Nazi'at,
// filed 79:20-33, ends 1.1s into 79:34 ("فإذا ج…") at full voice. One token,
// five letters, too short to spell as a fragment, so it was left in. Real
// words and loudness of that file.
{
  const raw = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "partial-ayat-naziat-cut-off-tail.json"), "utf8")) as CtcWord[];
  const env = Float64Array.from(JSON.parse(readFileSync(path.join(__dirname, "fixtures", "partial-ayat-naziat-cut-off-tail.env.json"), "utf8")) as number[]);
  const r = findPartialAyat(wordsForCheck(raw), 79, env, all);
  check("naziat: 79:34 cut off mid-word at the file's end comes off", show(r).replace(/@[\d.]+/, "@t").replace(/, unsure$/, ""), "no head, tail 34→33 @t");
  const at = r.tail?.startSeconds ?? 0;
  // 79:33's "-kum" hums on to 52.36 (low band only); the "f" of 79:34 starts at 52.38.
  check("naziat: the cut keeps 79:33's last hum and starts at 79:34's \"f\"", `${at.toFixed(2)} ${at >= 52.36 && at <= 52.44}`, `${at.toFixed(2)} true`);
  // (The head's "unsure" is 79:20 read whole but unplaced: nothing cut there.)
  // The same words ending in quiet: a word heard and then silence is a
  // word, not a cut-off one, and stays as before.
  const quiet = Float64Array.from(env, (v, k) => (k >= 5240 ? -80 : v));
  check("naziat: the same token ending in quiet is left alone", show(findPartialAyat(wordsForCheck(raw), 79, quiet, all)).replace(/, unsure$/, ""), "no head, no tail");
  // Nor is a cut-off word that doesn't open the next ayah (a "sadaqa…" left in).
  const other = raw.map((w) => (w.start > 52.3 ? { ...w, text: "صدقالله" } : w));
  check("naziat: a cut-off word that isn't 79:34's opening is left alone", show(findPartialAyat(wordsForCheck(other), 79, env, all)).replace(/, unsure$/, ""), "no head, no tail");
  // 8c. Is 79:33 itself whole? Whisper split its last word ("ولأن آمكم")
  // and never placed it, so the timeline stopped at 32 (Dec 16 2026). The
  // CTC words place "لكم" and "ولأنعامكم" and hold "فسعى" where "متاعا" was
  // said; the kept audio ends at the 52.39 cut.
  const keptTo = (end: number) => (t: number) => t < end;
  const whole = (ws: CtcWord[], a: number, e: ArrayLike<number>, end = 52.39) =>
    String(recitedWhole(wordsForCheck(ws), 79, a, e, keptTo(end)).whole);
  check("naziat: 79:33 is recited whole before the cut", whole(raw, 33, env), "true");
  check("naziat: 79:34, cut off and cut away, is not", whole(raw, 34, env, 53.5), "false");
  // The cut a word early: 79:33's last word runs past what is heard.
  check("naziat: 79:33 with the kept audio ending inside its last word is not", whole(raw, 33, env, 51.5), "false");
  // Nothing said where "متاعا" goes: no token, and the voice down there.
  const hush = Float64Array.from(env, (v, k) => (k >= 4880 && k < 4996 ? -80 : v));
  const gap = raw.filter((w) => !(w.start > 49 && w.start < 49.9));
  check("naziat: 79:33 with nothing heard before \"لكم\" is not", whole(gap, 33, hush), "false");
  // A clip opening on 79:33's last two words: nothing before it ends 79:32.
  check("naziat: 79:33 at a clip's head, its opening unheard, is not", String(recitedWhole(wordsForCheck(raw), 79, 33, env, (t) => t >= 49.9 && t < 52.39).whole), "false");
  // A short next ayah said nearly whole as one fused token, a letter short,
  // at an abrupt end: not a cut-off opening to cut, but unsure.
  // Built from 112:1-3, then all of 112:4's letters but one as one token.
  const ikhlas = said([{ text: ayah(112, 1).slice(4) }, { text: ayah(112, 2) }, { text: ayah(112, 3) }, { text: [ayah(112, 4).join("").slice(0, -1)] }]);
  const endAt = ikhlas[ikhlas.length - 1].end + 0.1;
  const loud = new Float64Array(Math.round(endAt * 100)).fill(-20);
  check("ikhlas: 112:4 nearly whole at an abrupt end is not cut", show(findPartialAyat(wordsForCheck(ikhlas), 112, loud, all)).replace(/, unsure$/, ""), "no head, no tail");
}

// 9. Heard last: whisper over what each cut would take, from the library's
// first dry-run (Dec 1 2026). Whole = not cut.
for (const [label, text, surah, a, want] of [
  ["13:7, nine words measured, heard whole", "وَيَضُولُ الَّذِينَ كَفَرُوا لَوْلَا أُنْزِلَ عَلَيْهِ آيَةٌ مِنْ رَبِّهِ إِنَّمَا أَنْتَ مُنْذِرُونَوَلِكُلِّ قَوْمٍ هَادٍ", 13, 7, true],
  ["109:1 after a takbir and Basmala, heard whole", "اللَّهُ أَكْثَرُ بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ قُلْ يَا أَيُّهَا الْكَافِرُونَ", 109, 1, true],
  ["39:73 without its first word: whole enough to keep", "الَّذِينَ اتَّقَوْا رَبَّهُمْ إِذَا الْجَنَّةُ مَرَى حَتَّى إِذَا جَاءُوهَا وَفُتِحَتْ أَبْوَابُهَا وَقَالَ لَهُمْ خَزَنَتُهَا سَلَامٌ عَلَيْكُمْ وَقَالَ لَهُمْ خَزَنُونَ وَقَالُوا الْحَمْسُ لِلَّهِ", 39, 73, true],
  ["6:159's second half is not whole", "إِنَّمَا أَمْرُهُمْ إِلَى اللَّهِ ثُمَّ يُنَبِّئُهُمْ بِمَا كَانُوا يَفْعَلُونَ", 6, 159, false],
  ["30:24's second half is not whole", "وَيُنَزِّلُ مِنَ السَّمَاءِ مَاءً فَيُحْيِي بِهِ الْأَرْضَ بَعْدَ مَوْتِهَا إِنَّ فِي ذَلِكَ لَآيَاتٍ لِقَوْمٍ يَعْقِلُونَ", 30, 24, false],
  ["19:52's last words are not whole", "قُلْ لِلْأَيْمَنِ وَقَرَّبَنَا أَوْ نَجِيًّا", 19, 52, false],
  ["16:120's first five words are not whole", "إِنَّ إِبْرَاهِيمَ كَانَ أُمَّةً قَانِتًا", 16, 120, false],
] as const) {
  const h = heardWhole(text, surah, a);
  check(`heard: ${label}`, `${h.whole}`, `${want}`);
}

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

// ---- ayah-align: why 79:33 needs recitedWhole at all. Ahmad's An-Nazi'at
// (filed 20-33), whisper's fine-tune transcript of Dec 16 2026: 79:33 came
// back "فسعل لكم ولأن آمكم", its last word split, no three words in a row,
// so the timeline stopped at 32.
{
  const segs = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "align-naziat-20-33-whisper.json"), "utf8"));
  const a = alignAyat(segs, 79, { startAyah: 20 });
  check("naziat: whisper's matcher ends at 79:32, 79:33 never matched", a ? `${a.firstAyah}-${a.lastAyah}` : "none", "20-32");
}

console.log(fail ? `\n${fail} FAILING` : "\nall partial-ayat checks passed");
process.exit(fail ? 1 : 0);
