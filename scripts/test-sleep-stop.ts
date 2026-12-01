/**
 * The sleep timer's stop point (lib/sleep-stop.ts), without audio.
 *
 * The requirement: when the time is up, the ayah under way is finished and
 * playback stops in the pause after it — never inside an ayah, and never
 * inside an untimed stretch that may be an ayah said again.
 */
import { JUST_ENDED_SECONDS, sleepStop, STOP_INTO_PAUSE_SECONDS, type SleepAyah } from "../lib/sleep-stop";

const a = (start: number, end: number): SleepAyah => ({ startSeconds: start, endSeconds: end });

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
}
const show = (v: unknown) => JSON.stringify(v);

// Ayat 1-4 with ordinary pauses; 3 and 4 run on with no pause between them;
// a 20s untimed stretch (a repeat, say) before 5.
const ayat = [a(2, 10), a(11, 18), a(19, 25), a(25.05, 31), a(51, 60)];

{
  const r = sleepStop(ayat, 5);
  check("mid-ayah: waits for its end, stops inside the pause", r?.kind === "at" && r.seconds > 10 && r.seconds < 11, show(r));
}
{
  const r = sleepStop(ayat, 10.3);
  check("just after an ayah ends: stops now", r?.kind === "now", show(r));
}
{
  const r = sleepStop(ayat, 20);
  check("ayat said in one breath are finished together", r?.kind === "at" && r.seconds > 31, show(r));
}
{
  const r = sleepStop(ayat, 40);
  check("deep in an untimed stretch: waits for the next timed end", r?.kind === "at" && r.seconds > 60, show(r));
}
{
  const r = sleepStop(ayat, 0.5);
  check("before anything timed (the opening): stops now", r?.kind === "now", show(r));
}
{
  const r = sleepStop(ayat, 60.2);
  check("just after the last ayah: stops now", r?.kind === "now", show(r));
}
{
  const r = sleepStop(ayat, 70);
  check("long after the last ayah: lets the recitation end", r?.kind === "end", show(r));
}
{
  const r = sleepStop(ayat, 17.99);
  const at = r?.kind === "at" ? r.seconds : NaN;
  check("the stop lands at most STOP_INTO_PAUSE past the end, before the next start", at > 18 && at <= 18 + STOP_INTO_PAUSE_SECONDS && at < 19, show(r));
}
{
  // A short pause: the stop is its middle, not past the next ayah's start.
  const r = sleepStop([a(0, 5), a(5.3, 9)], 4);
  check("a short pause is split, not overrun", r?.kind === "at" && Math.abs(r.seconds - 5.15) < 1e-9, show(r));
}
{
  // A repeat timed as its own pass overlaps: one stretch, finished whole.
  const r = sleepStop([a(0, 10), a(8, 14), a(15, 20)], 9);
  check("overlapping passes are one stretch", r?.kind === "at" && r.seconds > 14 && r.seconds < 15, show(r));
}
{
  const unsorted = sleepStop([a(11, 18), a(2, 10)], 5);
  check("order of the list doesn't matter", unsorted?.kind === "at" && unsorted.seconds < 11, show(unsorted));
}
check("no timeline: null (stop on the clock)", sleepStop(null, 5) === null && sleepStop([], 5) === null);
check("broken rows are ignored", sleepStop([a(NaN, 3), a(5, 4)], 1) === null);
check("JUST_ENDED covers a late timeupdate past the stop point", JUST_ENDED_SECONDS > STOP_INTO_PAUSE_SECONDS + 0.25);

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall passed");
