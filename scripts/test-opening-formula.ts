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
import { readFileSync } from "node:fs";
import path from "node:path";
import { alignAyat, measuredPaceFits } from "../lib/ayah-align";
import { basmalaHeard, opensOnFormula, type TranscriptSegment } from "../lib/detect-audio";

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
check(
  "a refine: no transcript, the stored timeline's Basmala row stands in",
  basmalaHeard(general("بسم الله ورحماً وحيم"), null, true),
  true,
);
check("a refine with a stored Basmala, the general model hearing none: not said", basmalaHeard(general("لم يكن الذين"), null, true), false);

// Why the line matters. Al-Bayyinah's whisper transcript (the fine-tune,
// Dec 16 2026) puts ayah 1 at 3.49s, inside the formula: without a Basmala
// line that early seed let forced alignment lay "lam yakun" over "ar-rahim".
{
  const segments = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "align-bayyinah-whisper.json"), "utf8")) as TranscriptSegment[];
  const a = alignAyat(segments, 98, { startAyah: null });
  const first = a?.timings[0];
  check("Al-Bayyinah: whisper seeds ayah 1 inside the Basmala (before 5.25s)", !!first && first.ayah === 1 && first.startSeconds < 5.25, true);
  check("Al-Bayyinah: the fine-tune's first line is the second witness", basmalaHeard(general("بسم الله ورحماً وحيم"), segments[0].text), true);
}

// The pace a Basmala heard on the second witness is held to (20 letters).
check("Al-Bayyinah's Basmala, 1.70 to 6.02, median 4.5: kept", measuredPaceFits(20, 4.32, 4.5, 4), true);
check("Ash-Shu'ara's absent one, 0.00 to 1.22, median 4.5: withdrawn", measuredPaceFits(20, 1.22, 4.5, 4), false);
check("a short clip (no median): 4.32s kept", measuredPaceFits(20, 4.32, null, 4), true);
check("a short clip (no median): 1.22s withdrawn", measuredPaceFits(20, 1.22, null, 4), false);
check("nothing measured: withdrawn", measuredPaceFits(20, 0, 4.5, 4), false);
check("a line opening on bismillah opens on the formula", opensOnFormula("بسم الله ورحماً وحيم"), true);
check("a line opening on the ayah does not", opensOnFormula("لم يكن الذين كفروا"), false);

console.log(fail ? `\n${fail} FAILING` : "\nall opening-formula checks passed");
process.exit(fail ? 1 : 0);
