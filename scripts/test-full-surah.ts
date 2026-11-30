/**
 * Which recitations a reciter's page calls "FULL SURAH" (isWholeSurah,
 * lib/surahs.ts), and which it leaves unmarked.
 *
 *   pnpm test:full-surah
 *
 * The label is a claim about the recording, so the misses matter more than
 * the hits: a passage, an untagged recitation or a surah number that isn't
 * one must never be called whole (a wrong label is worse than no label).
 */
import { isWholeSurah } from "../lib/surahs";

let failed = 0;
function check(label: string, got: boolean, want: boolean) {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}: ${got ? "full" : "not full"}`);
}

check("Al-Mulk, no range", isWholeSurah(67, null, null), true);
check("Al-Mulk 1-30, typed out", isWholeSurah(67, 1, 30), true);
check("Al-Mulk from 1, no end", isWholeSurah(67, 1, null), true);
check("Al-Baqarah 1-53", isWholeSurah(2, 1, 53), false);
check("Al-Baqarah 255-286, to the end but not from the start", isWholeSurah(2, 255, 286), false);
check("Al-Mulk 1-29, one ayah short", isWholeSurah(67, 1, 29), false);
check("Al-Mulk from ayah 2", isWholeSurah(67, 2, null), false);
check("no surah tagged", isWholeSurah(null, null, null), false);
check("surah 0", isWholeSurah(0, null, null), false);
check("surah 115", isWholeSurah(115, null, null), false);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
