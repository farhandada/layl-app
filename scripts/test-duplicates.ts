/**
 * Covers `overlaps` in lib/duplicates.ts — when the Add form says "you already
 * have this". Wrong one way it nags about every new clip from a surah; wrong
 * the other it stays quiet while the same ayat are stored a third time.
 */
import { overlaps } from "@/lib/duplicates";

let failures = 0;
const p = (ayahStart: number | null, ayahEnd: number | null) => ({ ayahStart, ayahEnd });
for (const [a, b, expected, why] of [
  [p(32, 33), p(32, 33), true, "the same ayat"],
  [p(32, 33), p(30, 40), true, "a clip of a longer recording"],
  [p(30, 40), p(38, 45), true, "ranges that share an end"],
  [p(1, 10), p(11, 20), false, "the next ten ayat are new"],
  [p(11, 20), p(1, 10), false, "and in the other order"],
  [p(null, null), p(5, 9), false, "an excerpt is not his recording of the whole surah"],
  [p(5, 9), p(null, null), false, "and the other way round"],
  [p(null, null), p(null, null), true, "two full recitations"],
  [p(7, null), p(7, 7), true, "a single ayah, half-filled"],
  [p(7, null), p(8, 9), false, "a single ayah beside its neighbours"],
] as const) {
  const got = overlaps(a, b);
  if (got !== expected) failures++;
  console.log(`${got === expected ? "ok  " : "FAIL"}  ${why}`);
}
console.log(failures === 0 ? "\nAll pass." : `\n${failures} failed.`);
process.exit(failures === 0 ? 0 : 1);
