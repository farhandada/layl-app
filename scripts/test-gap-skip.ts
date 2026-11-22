/**
 * Skip breaks (lib/gap-skip.ts), without audio.
 *
 * Mostly the refusals: every case where a gap in the timeline might be
 * recitation the timeline lost or mis-timed, and so must be played. Skipping
 * dhikr is the convenience; never skipping an ayah is the requirement.
 *
 * The cases under "production" are real: each is a stretch the rule before
 * Nov 21 2026 skipped, cut out of the recording and transcribed, with the
 * times the stored timeline gave. They are here as times because that is all
 * the rule ever sees — the lesson being that times were not enough.
 */
import {
  gapSkipTarget,
  LAND_BEFORE_SECONDS,
  MIN_BREAK_SECONDS,
  skippedStretches,
  type GapAyah,
} from "../lib/gap-skip";

const a = (ayah: number, start: number, end: number): GapAyah => ({ ayah, startSeconds: start, endSeconds: end });

let failures = 0;
function expect(name: string, got: number | null, want: number | null) {
  const ok = got === want || (got !== null && want !== null && Math.abs(got - want) < 1e-9);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok ? "" : ` — got ${got}, want ${want}`}`);
}

// A rakah break: ayah 10 ends at 100, rukuh, sujood and the next Fatihah,
// ayah 11 starts at 160.
const rakah = [a(9, 80, 90), a(10, 90, 100), a(11, 160, 170), a(12, 170, 180)];
expect("a rakah break between ayah n and n+1 is skipped", gapSkipTarget(rakah, 110), 160 - LAND_BEFORE_SECONDS);
expect("inside an ayah plays on", gapSkipTarget(rakah, 95), null);
expect("nearly at the next ayah, no jump", gapSkipTarget(rakah, 158.5), null);
expect("a pause of eight seconds is played", gapSkipTarget([a(1, 0, 10), a(2, 18, 30)], 12), null);

// The bound itself, swept: what flips, and where.
for (const len of [MIN_BREAK_SECONDS - 0.1, MIN_BREAK_SECONDS, MIN_BREAK_SECONDS + 0.1]) {
  const t = [a(1, 0, 10), a(2, 10 + len, 20 + len)];
  expect(
    `a stretch of ${len.toFixed(1)}s is ${len >= MIN_BREAK_SECONDS ? "skipped" : "played"}`,
    gapSkipTarget(t, 12),
    len >= MIN_BREAK_SECONDS ? 10 + len - LAND_BEFORE_SECONDS : null,
  );
}

// Missing ayat between: the gap may be the ayat themselves.
expect(
  "ayah 10 then ayah 14: the gap may hold 11-13, played",
  gapSkipTarget([a(10, 90, 100), a(14, 160, 170)], 110),
  null,
);

// The reciter going back — a new pass, or the next rakah opening again.
expect(
  "ayah 5 then ayah 1 again after a long break: a new pass, skipped",
  gapSkipTarget([a(5, 40, 50), a(1, 90, 100)], 60),
  90 - LAND_BEFORE_SECONDS,
);

// The opening.
expect(
  "lead-in before the Basmala line (ayah 0) is skipped",
  gapSkipTarget([a(0, 25, 30), a(1, 30, 40)], 2),
  25 - LAND_BEFORE_SECONDS,
);
expect("a short lead-in before the Basmala is played", gapSkipTarget([a(0, 6, 10), a(1, 10, 20)], 1), null);
expect(
  "a timeline starting at ayah 7 lost its opening: played",
  gapSkipTarget([a(7, 30, 40), a(8, 40, 50)], 2),
  null,
);

// The end: never.
expect("after the surah's last ayah plays on", gapSkipTarget([a(6, 30, 40), a(7, 40, 50)], 52), null);
expect("empty timeline does nothing", gapSkipTarget([], 10), null);

// ---- production, Nov 21 2026: all of these were skipped, and were recitation
expect(
  "Maher Al Meaqli, Al-Hashr: 18.8s between ayat 20 and 21 was ayah 21 itself",
  gapSkipTarget([a(20, 418.9, 430.7), a(21, 449.9, 471.1)], 435),
  null,
);
expect(
  "Ahmad Al-Ajmy, Al-Insan: 26.7s between 21 and 22, the longest of the 33",
  gapSkipTarget([a(21, 248.5, 265.9), a(22, 293.0, 303.9)], 270),
  null,
);
expect(
  "Ahmad Al-Ajmy, An-Nisa: 25.2s between 56 and 57 was ayah 56",
  gapSkipTarget([a(56, 1649.6, 1674.0), a(57, 1699.6, 1730.4)], 1680),
  null,
);
expect(
  "Mishary Alafasi, Al-Mulk: 13.9s before ayah 1 is his isti'adha and Basmala",
  gapSkipTarget([a(1, 13.9, 24.1), a(2, 24.1, 30)], 1),
  null,
);
expect(
  "Youssef Gebril, Al-Qasas: 31.8s before ayah 1 ends in the Basmala",
  gapSkipTarget([a(1, 31.8, 49), a(2, 49, 60)], 1),
  null,
);
expect(
  "Abu Bakr Al Shatri, Al-Mulk: the 18s after ayah 30's end was ayah 30",
  gapSkipTarget([a(29, 340, 357.7), a(30, 357.7, 372)], 375),
  null,
);
expect(
  "Maher Al Meaqli, Al-Insan: 150s after ayah 31's end was recitation",
  gapSkipTarget([a(30, 270, 284.6), a(31, 284.6, 298.4)], 300),
  null,
);

// ---- and the real ones: the six-rakah Al-Baqarah's four breaks
const sixRakah = [
  a(10, 152.9, 183.7), a(11, 242.8, 248.1),
  a(16, 325.1, 348.9), a(17, 402.3, 425.9),
  a(27, 660.2, 703.5), a(28, 754.6, 777.5),
  a(39, 1077, 1097.8), a(40, 1157.9, 1178),
];
// Only consecutive pairs here are n, n+1; the pairs between (11 → 16) are
// what a timeline with ayat missing looks like, and are played.
const found = skippedStretches(sixRakah);
expect("six-rakah Al-Baqarah: four breaks found", found.length, 4);
expect(
  "…of 50.7 to 59.7s, 3:40 in all",
  Math.round(found.reduce((n, s) => n + s.endSeconds - s.startSeconds, 0)),
  Math.round(58.6 + 52.9 + 50.7 + 59.7),
);

// The list and the jump are one rule: from anywhere inside a listed stretch
// (but its last two seconds) the jump lands on its end, and nowhere else jumps.
let agree = true;
for (let t = 0; t < 1200; t += 0.5) {
  const inside = found.find((s) => t >= s.startSeconds && t < s.endSeconds);
  const to = gapSkipTarget(sixRakah, t);
  const want = inside && inside.endSeconds - t >= 2 ? inside.endSeconds : null;
  if (to !== want) agree = false;
}
expect("the list and the jump agree at every half second", agree ? 1 : 0, 1);

if (failures) {
  console.error(`\n${failures} gap-skip check(s) failed`);
  process.exit(1);
}
console.log("\nall gap-skip checks passed");
