/**
 * The sleep timer's stops, without audio: the sections (lib/quran-sections.ts),
 * the measurement of where each section's quiet is (lib/sleep-stops.ts, on
 * made-up loudness), and the phone's rule for stopping there
 * (lib/sleep-stop.ts).
 *
 * The requirement, the owner's (Nov 30 2026): when the time is up, the
 * recitation finishes at an ayah it is permissible to finish at — the end of
 * the ruku' section under way — and stops in the quiet after it. Never inside
 * an ayah, never after 107:4, and never early where it can't be shown safe.
 */
import { ENVELOPE_RATE } from "../lib/audio-onset";
import { sectionEnds } from "../lib/quran-sections";
import { sleepStop } from "../lib/sleep-stop";
import { measureSleepStops, MIN_QUIET_SECONDS, ONSET_MARGIN_SECONDS, TAIL_MARGIN_SECONDS } from "../lib/sleep-stops";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
}
const show = (v: unknown) => JSON.stringify(v);
const t = (ayah: number, startSeconds: number, endSeconds: number) => ({ ayah, startSeconds, endSeconds });

// ---- the sections
const s67 = sectionEnds(67);
const s107 = sectionEnds(107);
const s2 = sectionEnds(2);
check("Al-Mulk: two sections, ending at 14 and 30", show(s67) === "[14,30]", show(s67));
check("Al-Ma'un is one section: no stop after 107:4", show(s107) === "[7]", show(s107));
check("Al-Baqarah: 40 sections, the last ending at 286", s2.length === 40 && s2[39] === 286, `${s2.length}, last ${s2[39]}`);
let total = 0;
let everyOk = true;
for (let s = 1; s <= 114; s++) {
  const e = sectionEnds(s);
  total += e.length;
  if (e.length === 0 || e.some((x, i) => i > 0 && x <= e[i - 1])) everyOk = false;
}
check("556 sections, every surah has some, ascending", total === 556 && everyOk, `${total}`);
check("an unknown surah has none", sectionEnds(0).length === 0 && sectionEnds(115).length === 0);

// ---- the measurement, on made-up loudness: speech at -20 dB, quiet at -50
function env(seconds: number, quiet: [number, number][]): Float64Array {
  const out = new Float64Array(Math.ceil(seconds * ENVELOPE_RATE)).fill(-20);
  for (const [a, b] of quiet) for (let f = Math.round(a * ENVELOPE_RATE); f < Math.round(b * ENVELOPE_RATE); f++) out[f] = -50;
  return out;
}
const near = (x: number, y: number) => Math.abs(x - y) < 0.011;

{
  // Published: contiguous, 14 "ends" where 15 starts; the quiet straddles it.
  const stops = measureSleepStops(env(140, [[119.6, 120.3]]), [t(13, 107, 113), t(14, 113, 120), t(15, 120, 128)], s67);
  check(
    "published boundary: the quiet straddling the start is the stop, held off both edges",
    stops.length === 1 && near(stops[0].fromSeconds, 119.6 + TAIL_MARGIN_SECONDS) && near(stops[0].toSeconds, 120.3 - ONSET_MARGIN_SECONDS),
    show(stops),
  );
}
{
  // Measured: a gap between 14's end and 15's start.
  const stops = measureSleepStops(env(140, [[119.55, 120.15]]), [t(14, 113, 119.5), t(15, 120.2, 128)], s67);
  check("measured boundary: the gap's quiet is the stop", stops.length === 1 && stops[0].fromSeconds > 119.5 && stops[0].toSeconds < 120.2, show(stops));
}
{
  // A long breath inside the published span, ending at 15's start.
  const stops = measureSleepStops(env(140, [[117, 120.3]]), [t(14, 110, 120), t(15, 120, 132)], s67);
  check("a long breath before a published start is found whole", stops.length === 1 && near(stops[0].fromSeconds, 117.05), show(stops));
}
{
  const stops = measureSleepStops(env(40, [[21.3, 22]]), [t(3, 14, 18), t(4, 19, 21.6), t(5, 21.6, 26), t(7, 30, 34)], s107);
  check("after 107:4 there is no stop, however quiet", stops.length === 0, show(stops));
}
{
  const stops = measureSleepStops(env(140, []), [t(14, 113, 120), t(15, 120, 128)], s67);
  check("a section end said without a pause: no stop", stops.length === 0, show(stops));
}
{
  const short = 0.15;
  const stops = measureSleepStops(env(140, [[119.9, 119.9 + short]]), [t(14, 113, 120), t(15, 120, 128)], s67);
  check(`a quiet shorter than ${MIN_QUIET_SECONDS}s (a consonant's closure): no stop`, stops.length === 0, show(stops));
}
{
  const stops = measureSleepStops(env(140, [[115, 116]]), [t(14, 113, 120), t(15, 120, 128)], s67);
  check("a pause well inside the ayah, away from its end: no stop", stops.length === 0, show(stops));
}
{
  // Quiet running back to the ayah's middle: may be a pause inside it.
  const stops = measureSleepStops(env(140, [[116, 120.3]]), [t(14, 113, 120), t(15, 120, 128)], s67);
  check("a quiet reaching the ayah's middle: no stop", stops.length === 0, show(stops));
}
{
  // A quiet recitation is judged against its own speech, not a fixed level.
  const quietReciter = env(140, [[119.6, 120.3]]).map((v) => v - 18);
  const stops = measureSleepStops(quietReciter, [t(14, 113, 120), t(15, 120, 128)], s67);
  check("a quieter recording: the same stop", stops.length === 1, show(stops));
}
{
  // The surah's last ayah: nothing after it to stop before.
  const stops = measureSleepStops(env(220, [[210.2, 211]]), [t(29, 190, 200), t(30, 200, 210)], s67);
  check("after the last timed ayah: no stop (the recitation's end does it)", stops.length === 0, show(stops));
}

// ---- the phone's rule
const stops = [
  { fromSeconds: 120.05, toSeconds: 120.6 },
  { fromSeconds: 300.1, toSeconds: 301 },
];
{
  const r = sleepStop(stops, 100);
  check("time up mid-section: plays on to just inside the next stop", r.kind === "at" && r.seconds > 120.05 && r.seconds < 120.6, show(r));
}
{
  const r = sleepStop(stops, 120.3);
  check("time up inside a stop: now", r.kind === "now", show(r));
}
{
  const r = sleepStop(stops, 120.7);
  check("just past a stop: the next one", r.kind === "at" && r.seconds > 300.1, show(r));
}
check("past the last stop: plays to the end", sleepStop(stops, 400).kind === "end");
check("not measured: plays to the end", sleepStop(null, 5).kind === "end" && sleepStop([], 5).kind === "end");
check(
  "order and broken rows don't matter",
  (() => {
    const r = sleepStop([stops[1], { fromSeconds: NaN, toSeconds: 3 }, stops[0]], 100);
    return r.kind === "at" && r.seconds < 121;
  })(),
);

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall passed");
