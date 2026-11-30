/**
 * Does a rakah's break come out from just after its last word?
 *
 *   pnpm test:rukuh-cuts
 *
 * Real windows of Ahmed Ali's Taraweeh nights, measured Nov 29 2026, each a
 * join where the hand-run rukuh cut left the rukuh's "sami'a Allahu liman
 * hamidah" in: the break must start after the ayah has ended and before the
 * dhikr. The stretch is never heard here (`hearsSurah` says no): whether the
 * surah is in it is the pipeline's question, and the gate's.
 */
import fs from "node:fs";
import path from "node:path";
import { wordsForCheck } from "@/lib/cut-check";
import { rukuhCuts } from "@/lib/rukuh-cuts";
import { ENVELOPE_RATE } from "@/lib/audio-onset";

type Fixture = { from: number; words: { text: string; start: number; end: number }[]; env: number[] };
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failures++;
}

async function plan(name: string, surah: number, fatihah: { startSeconds: number; endSeconds: number }) {
  const fx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts/fixtures", name), "utf8")) as Fixture;
  const env = new Float64Array(Math.round(fx.from * ENVELOPE_RATE) + fx.env.length).fill(-100);
  env.set(fx.env, Math.round(fx.from * ENVELOPE_RATE));
  return rukuhCuts({
    fatihahs: [fatihah],
    words: wordsForCheck(fx.words),
    env,
    surah,
    durationSeconds: env.length / ENVELOPE_RATE + 1000, // no tail in these windows
    hearsSurah: async () => false,
  });
}

(async () => {
  // Al-Haqqah: "al-'azim", ten seconds of quiet and "sami'a" were one 13s
  // token, so by its end the break was over and nothing was extended.
  {
    const r = await plan("rukuh-haqqah-fused-sami.json", 69, { startSeconds: 450.31, endSeconds: 551.08 });
    const start = r.cuts[0].startSeconds;
    check("Al-Haqqah: the break starts after 'al-'azim' and before 'sami'a'", start > 437.5 && start < 448.3, start.toFixed(2));
  }
  // Ar-Rum: 30:32 ends at 171.6 and "sami'a" comes at 179.4, under the 12s
  // gap the first version asked for.
  {
    const r = await plan("rukuh-rum-sami.json", 30, { startSeconds: 182.47, endSeconds: 292.47 });
    const start = r.cuts[0].startSeconds;
    check("Ar-Rum: the break starts after 30:32 and before 'sami'a'", start > 171.6 && start < 179.3, start.toFixed(2));
    check("Ar-Rum: the Fatihah's own end is kept", Math.abs(r.cuts[0].endSeconds - 292.47) < 0.5, r.cuts[0].endSeconds.toFixed(2));
  }
  if (failures) {
    console.log(`\n${failures} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
})();
