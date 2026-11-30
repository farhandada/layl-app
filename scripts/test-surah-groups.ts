/** pnpm test:surah-groups — which rows of a reciter's list are one surah (lib/surah-groups.ts). */
import { surahRuns } from "../lib/surah-groups";

let failed = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
}
const t = (surahNumber: number | null, needsReview = false) => ({ surahNumber, needsReview });
const shape = (rows: ReturnType<typeof t>[]) => {
  const runs = surahRuns(rows);
  return rows.map((_, i) => (runs.get(i) ? `${runs.get(i)!.start}+${runs.get(i)!.size}` : "-"));
};

// Youssef Gebril, as live Nov 30 2026: 2, 2, 2, 3, 4, 4, 6, 6, 7.
check("neighbours of one surah are a run; a lone surah is not",
  shape([t(2), t(2), t(2), t(3), t(4), t(4), t(6), t(6), t(7)]),
  ["0+3", "0+3", "0+3", "-", "4+2", "4+2", "6+2", "6+2", "-"]);
check("a run at the very end", shape([t(1), t(2), t(2)]), ["-", "1+2", "1+2"]);
check("untagged rows never group", shape([t(null), t(null), t(5)]), ["-", "-", "-"]);
check("a guess is not joined to a surah, and ends the run",
  shape([t(2), t(2, true), t(2), t(2)]), ["-", "-", "2+2", "2+2"]);
check("a guess first does not start one", shape([t(2, true), t(2)]), ["-", "-"]);
check("empty", shape([]), []);

if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
