/**
 * Is there enough line-level signal to trim intro/outro talk?
 *
 * findSections demonstrably cannot (see test-intro-outro.ts): it absorbs talk
 * into the neighbouring surah. This asks the prior question — whether the
 * transcript distinguishes talk from recitation at all, line by line, the way
 * findFatihahRecitations reads it. Sweeps the coverage bar and prints where the
 * classification flips, rather than asserting a number.
 */
import { arabicWords } from "@/lib/arabic";
import { surahCoverage } from "@/lib/detect-boundaries";
import { transcribeWithTimestamps } from "@/lib/detect-audio";
import { quranCoverage } from "@/lib/recitation-check";

const TALK_ENDS = 47.67;
const TALK_STARTS = 467.67;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

async function main() {
  const transcript = await transcribeWithTimestamps("/tmp/qtest/talk-recit-talk.mp3");
  if (!transcript) throw new Error("no transcript");

  const rows = transcript.map((s) => {
    const words = arabicWords(s.text);
    return {
      start: s.startSeconds,
      end: s.endSeconds,
      talk: s.startSeconds < TALK_ENDS || s.startSeconds >= TALK_STARTS,
      words: words.length,
      // Against the surah actually being recited — what a trimmer would know.
      cov: surahCoverage(words, 26),
      // Against the whole corpus — what a trimmer would use if the surah is
      // not yet known, which is the honest case on a fresh import.
      any: quranCoverage(words).coverage,
      text: s.text.trim().slice(0, 48),
    };
  });

  console.log("every line, in order (T = truly talk):");
  for (const r of rows) {
    console.log(
      `  ${r.talk ? "T" : " "} ${fmt(r.start)}-${fmt(r.end)}  w=${String(r.words).padStart(3)}  surah26=${r.cov.toFixed(3)}  corpus=${r.any.toFixed(3)}  ${r.text}`,
    );
  }

  for (const [name, get] of [["surah-26 coverage", (r: typeof rows[0]) => r.cov], ["whole-corpus score", (r: typeof rows[0]) => r.any]] as const) {
    console.log(`\nsweep on ${name}: a line is "recitation" when score >= bar`);
    console.log("  bar    talk kept(FP)  recitation cut(FN)");
    for (const bar of [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6]) {
      const fp = rows.filter((r) => r.talk && get(r) >= bar).length;
      const fn = rows.filter((r) => !r.talk && get(r) < bar).length;
      console.log(`  ${bar.toFixed(2)}   ${String(fp).padStart(2)}/${rows.filter((r) => r.talk).length}          ${String(fn).padStart(2)}/${rows.filter((r) => !r.talk).length}`);
    }
  }
}

main();
