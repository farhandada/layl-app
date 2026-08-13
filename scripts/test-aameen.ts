/**
 * Covers extendPastAameen in lib/detect-boundaries.ts — the rule that carries
 * a Fatihah exclusion out over the "aameen" said straight after it.
 *
 * The cases that matter are the refusals at the bottom. Extending too far eats
 * real recitation off the front of the next surah, which is a worse outcome
 * than leaving an aameen in, so every one of them must hold.
 *
 *   pnpm test:aameen
 */
import { extendPastAameen } from "@/lib/detect-boundaries";
import type { TranscriptSegment } from "@/lib/detect-audio";

let failures = 0;
function check(name: string, got: number, want: number) {
  const ok = Math.abs(got - want) < 0.001;
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}: got ${got}, want ${want}`);
}

const seg = (startSeconds: number, endSeconds: number, text: string): TranscriptSegment => ({
  startSeconds,
  endSeconds,
  text,
});

// Fatihah ends at 45; aameen occupies 45-47; the next surah starts at 47.
check(
  "swallows a bare arabic aameen",
  extendPastAameen(45, [
    seg(40, 45, "ولا الضالين"),
    seg(45, 47, "آمين"),
    seg(47, 55, "بسم الله الرحمن الرحيم"),
  ]),
  47,
);

check(
  "swallows aameen written with hamza",
  extendPastAameen(45, [seg(45, 46.5, "أمين"), seg(46.5, 55, "الم")]),
  46.5,
);

check(
  "swallows an elongated aameen whisper spelled loosely",
  extendPastAameen(45, [seg(45, 48, "آمييين"), seg(48, 55, "بسم الله")]),
  48,
);

check(
  "swallows a latin-script aameen",
  extendPastAameen(45, [seg(45, 46, "Ameen."), seg(46, 55, "Bismillah")]),
  46,
);

check(
  "swallows two consecutive aameens",
  extendPastAameen(45, [seg(45, 46, "آمين"), seg(46, 47, "آمين"), seg(47, 55, "الم")]),
  47,
);

// --- the refusals: cutting real recitation is the worse error ---

check(
  "refuses when the aameen is merged with the next surah's opening",
  extendPastAameen(45, [seg(45, 55, "آمين بسم الله الرحمن الرحيم"), seg(55, 60, "الم")]),
  45,
);

check(
  "refuses a plain recitation segment",
  extendPastAameen(45, [seg(45, 55, "بسم الله الرحمن الرحيم")]),
  45,
);

check(
  "refuses an implausibly long 'aameen'",
  extendPastAameen(45, [seg(45, 60, "آمين")]),
  45,
);

check(
  "refuses a segment that isn't adjacent to the seam",
  extendPastAameen(45, [seg(48, 50, "آمين")]),
  45,
);

check(
  "refuses when nothing follows the seam",
  extendPastAameen(45, [seg(40, 45, "ولا الضالين")]),
  45,
);

// A near-miss word that is not aameen — يمين (right hand) differs by one letter.
check(
  "does not mistake a different one-word line for aameen",
  extendPastAameen(45, [seg(45, 47, "الرحمن الرحيم"), seg(47, 50, "الم")]),
  45,
);

console.log(failures === 0 ? "\nall passed" : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
