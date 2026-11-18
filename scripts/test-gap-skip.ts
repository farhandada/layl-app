/**
 * Skip gaps (lib/gap-skip.ts), without audio.
 *
 * Mostly the refusals: every case where a gap in the timeline might be
 * recitation the timeline lost, and so must be played. Skipping dhikr is the
 * convenience; never skipping an ayah is the requirement.
 */
import { gapSkipTarget, LAND_BEFORE_SECONDS, type GapAyah } from "../lib/gap-skip";

const a = (ayah: number, start: number, end: number): GapAyah => ({ ayah, startSeconds: start, endSeconds: end });

let failures = 0;
function expect(name: string, got: number | null, want: number | null) {
  const ok = got === want || (got !== null && want !== null && Math.abs(got - want) < 1e-9);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok ? "" : ` — got ${got}, want ${want}`}`);
}

// A rakah break: ayah 10 ends at 100, dhikr, ayah 11 starts at 160.
const rakah = [a(9, 80, 90), a(10, 90, 100), a(11, 160, 170), a(12, 170, 180)];
expect("dhikr between ayah n and n+1 is skipped", gapSkipTarget(rakah, 110, 286, 999), 160 - LAND_BEFORE_SECONDS);
expect("inside an ayah plays on", gapSkipTarget(rakah, 95, 286, 999), null);
expect("a gap under ten seconds is a pause, played", gapSkipTarget([a(1, 0, 10), a(2, 18, 30)], 12, 7, 60), null);
expect("nearly at the next ayah, no jump", gapSkipTarget(rakah, 158.5, 286, 999), null);

// Missing ayat between: the gap may be the ayat themselves.
expect(
  "ayah 10 then ayah 14: the gap may hold 11-13, played",
  gapSkipTarget([a(10, 90, 100), a(14, 160, 170)], 110, 286, 999),
  null,
);

// The reciter going back — a new pass, or the next rakah opening again.
expect(
  "ayah 5 then ayah 1 again: a new pass, gap skipped",
  gapSkipTarget([a(5, 40, 50), a(1, 80, 90)], 60, 19, 999),
  80 - LAND_BEFORE_SECONDS,
);

// The opening.
expect("long lead-in before ayah 1 is skipped", gapSkipTarget([a(1, 30, 40), a(2, 40, 50)], 2, 7, 60), 30 - LAND_BEFORE_SECONDS);
expect("lead-in before the Basmala line (ayah 0) is skipped", gapSkipTarget([a(0, 25, 30), a(1, 30, 40)], 2, 7, 60), 25 - LAND_BEFORE_SECONDS);
expect(
  "a timeline starting at ayah 7 lost its opening: played",
  gapSkipTarget([a(7, 30, 40), a(8, 40, 50)], 2, 83, 900),
  null,
);
expect("a short lead-in is played", gapSkipTarget([a(1, 6, 10)], 1, 7, 60), null);

// The end.
expect(
  "after the surah's last ayah, to the end",
  gapSkipTarget([a(6, 30, 40), a(7, 40, 50)], 52, 7, 120),
  120,
);
expect(
  "after an ayah that isn't the surah's last: the rest may be unaligned recitation",
  gapSkipTarget([a(6, 30, 40)], 52, 7, 120),
  null,
);
expect("no surah length known: the end is played", gapSkipTarget([a(7, 40, 50)], 52, null, 120), null);
expect("empty timeline does nothing", gapSkipTarget([], 10, 7, 60), null);

if (failures) {
  console.error(`\n${failures} gap-skip check(s) failed`);
  process.exit(1);
}
console.log("\nall gap-skip checks passed");
