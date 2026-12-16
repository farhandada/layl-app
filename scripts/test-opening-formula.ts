/**
 * Covers `basmalaHeard` (lib/detect-audio.ts): whether a recording opens on
 * the Basmala, which decides whether forced alignment gets a line for it.
 *
 * Each case is what the two models wrote for a real opening on Dec 16 2026:
 * the general `small` over the first 12s (openingFormula's first line) and
 * the Qur'an fine-tune's first alignment line. Ahmad's Al-Bayyinah had no
 * Basmala line, and forced alignment timed ayah 1 from 3.17s, inside
 * "ar-rahim", when "lam yakun" starts at 6.0s.
 *
 *   pnpm test:opening-formula
 */
import { basmalaHeard, opensOnFormula } from "../lib/detect-audio";

let fail = 0;
function check(label: string, got: boolean, want: boolean) {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(64)} ${got}${ok ? "" : `   want: ${want}`}`);
}

/** The general model's first line as openingFormula reports it (none of these read as the Basmala alone). */
const general = (line: string) => ({ heard: false, endsAt: 0, opensOnFormula: opensOnFormula(line) });

check(
  "Al-Bayyinah: general half-heard, fine-tune reads it: said",
  basmalaHeard(general("بسم الله ورحماً وحيم"), "لِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيم لَمْ"),
  true,
);
check(
  "An-Naba: general half-heard, fine-tune reads it: said",
  basmalaHeard(general("بسم الله وحمانا مهيم"), "بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ أَمَّ"),
  true,
);
check(
  "Al-Isra: general looped, fine-tune opens on the ayah: as before",
  basmalaHeard(general("بسم الله الرحمن الرحمن الرحمن الرحمن الرحمن الرحمن الرحمن"), "صُبْحَانَ الَّذِي يَصْرَى لِعَبْدِهِمْ لَيْلًا"),
  false,
);
check(
  "an isti'adha the fine-tune misreads as the formula: not said",
  basmalaHeard(general("أعوذ بالله من الشيطان الرجيم"), "بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ"),
  false,
);
check(
  "\"bismillah\" opening a talk, the fine-tune hearing no formula: not said",
  basmalaHeard(general("بسم الله والصلاة والسلام على رسول الله"), "وَالصَّلَاةُ وَالسَّلَامُ عَلَى"),
  false,
);
check("no alignment transcript (a refine): as before", basmalaHeard(general("بسم الله ورحماً وحيم"), null), false);
check(
  "the general model alone, as before",
  basmalaHeard({ heard: true, endsAt: 4.2, opensOnFormula: true }, null),
  true,
);
check("a line opening on bismillah opens on the formula", opensOnFormula("بسم الله ورحماً وحيم"), true);
check("a line opening on the ayah does not", opensOnFormula("لم يكن الذين كفروا"), false);

console.log(fail ? `\n${fail} FAILING` : "\nall opening-formula checks passed");
process.exit(fail ? 1 : 0);
