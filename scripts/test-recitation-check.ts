/**
 * Runs the recitation gate over labelled recordings and reports where it lands.
 *
 * Point it at a directory holding audio files named `P_*` (Qur'an recitation,
 * expected to pass) and `N_*` (anything else, expected to be turned away):
 *
 *   pnpm test:recitation /path/to/clips
 *
 * Exits non-zero on any misclassification, and prints every score either way so
 * the margin is visible rather than asserted. The threshold in
 * lib/recitation-check.ts was set from a run of this over 20 clips; re-run it
 * before changing that number.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { probeDuration } from "@/lib/audio-trim";
import { isUnchecked, verifyRecitation } from "@/lib/detect-audio";
import { MIN_RECITATION_COVERAGE } from "@/lib/recitation-check";

const AUDIO = /\.(mp3|m4a|aac|ogg|opus|wav|webm)$/i;

async function main() {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: pnpm test:recitation <directory of P_*/N_* audio>");
    process.exit(2);
  }

  const files = readdirSync(dir).filter((f) => AUDIO.test(f)).sort();
  if (files.length === 0) {
    console.error(`no audio files in ${dir}`);
    process.exit(2);
  }

  console.log(
    `threshold ${MIN_RECITATION_COVERAGE}\n\n` +
      ["file", "expect", "got", "coverage", "pairs", ""].map((h) => h.padEnd(11)).join(""),
  );

  let failures = 0;
  const passing: number[] = [];
  const rejected: number[] = [];

  for (const file of files) {
    const full = path.join(dir, file);
    const expectPass = file.startsWith("P_");

    const duration = await probeDuration(full);
    const result = await verifyRecitation(full, duration);

    // Not a misclassification — the gate never got to have an opinion — so it
    // stops the run rather than counting as a failure, and says why.
    if (isUnchecked(result)) {
      console.error(`${file}: could not be checked — ${result.message}`);
      process.exit(2);
    }

    const correct = result.ok === expectPass;
    if (!correct) failures++;
    (result.ok ? passing : rejected).push(result.coverage);

    console.log(
      [
        file.replace(/\.[^.]+$/, "").slice(0, 22).padEnd(24),
        expectPass ? "quran" : "not",
        result.ok ? "quran" : result.reason === "nothing-to-judge" ? "unclear" : "not",
        result.coverage.toFixed(3),
        String(result.pairs),
        correct ? "" : "  <-- WRONG",
      ]
        .map((c, i) => (i === 0 ? c : c.padEnd(11)))
        .join(""),
    );
  }

  const lowestAccepted = passing.length ? Math.min(...passing) : NaN;
  const highestRejected = rejected.length ? Math.max(...rejected) : NaN;
  console.log(
    `\nlowest accepted ${lowestAccepted.toFixed(3)} · ` +
      `highest rejected ${highestRejected.toFixed(3)} · ` +
      `margin ${(lowestAccepted - highestRejected).toFixed(3)}`,
  );

  if (failures > 0) {
    console.error(`\n${failures} misclassified`);
    process.exit(1);
  }
  console.log("\nall clips classified correctly");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
