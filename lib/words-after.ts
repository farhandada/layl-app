/**
 * Word by word for timelines a script has just rewritten.
 *
 * Words are keyed by the ayah start they were measured against
 * (lib/word-light.ts), so a script that moves starts or writes a new
 * timeline leaves those ayat lighting whole. Dec 4 2026: 85 of Hassan
 * Saleh's 114 came in through `ayat:published` and 44 recordings were
 * re-timed after their words, and nothing measured them again. Every script
 * that writes timings calls this with the rows it wrote; `words:measure`
 * with ids measures whatever of each lights whole.
 *
 * At home only (FORCED_ALIGN_PYTHON); without it, says what to run.
 */
import { spawnSync } from "node:child_process";

export function measureWordsAfter(ids: string[]): void {
  if (ids.length === 0) return;
  if (!process.env.FORCED_ALIGN_PYTHON) {
    console.log(
      `\nword by word: ${ids.length} timeline(s) rewritten light whole until measured — ` +
        `set FORCED_ALIGN_PYTHON and run: pnpm words:measure ${ids.join(" ")}`,
    );
    return;
  }
  console.log(`\nword by word for the ${ids.length} timeline(s) written:`);
  const run = spawnSync("pnpm", ["-s", "words:measure", ...ids], { stdio: "inherit", env: process.env });
  if (run.status !== 0) console.log(`measuring words failed; again: pnpm words:measure ${ids.join(" ")}`);
}
