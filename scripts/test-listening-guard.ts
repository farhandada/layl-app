/**
 * lib/listening-guard.ts against the reports real phones send and the loop
 * the Nov 29 2026 audit found. A real listener must lose nothing; a loop must
 * gain next to nothing. Run: pnpm test:listening-guard
 */
import { countsAsPlay, creditableSeconds } from "../lib/listening-guard";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

// The route clamps each report at 30s before asking the guard.
const credit = (id: string, claimed: number, at: number) =>
  Math.round(creditableSeconds(id, Math.min(claimed, 30), at));

const T0 = 1_800_000_000_000;

// 1. The player: a report every 15s for an hour, with the wall-clock time
//    since the last one, a little jitter as setInterval gives on a phone.
{
  let t = T0;
  let total = 0;
  let claimed = 0;
  for (let i = 0; i < 240; i++) {
    const gap = 15 + ((i * 7) % 5) / 10 - 0.2; // 14.8-15.2s
    t += gap * 1000;
    claimed += Math.round(gap);
    total += credit("player", gap, t);
  }
  check("an hour of the player's reports is credited whole", total === claimed, `${total}s of ${claimed}s`);
}

// 2. Paused between ticks: a pause report 7s after the last tick, then
//    nothing for ten minutes, then playing again and the next tick.
{
  let t = T0;
  let total = 0;
  t += 15_000; total += credit("pauser", 15, t);
  t += 7_000; total += credit("pauser", 7, t);
  t += 600_000; // paused: the player sends 0 elapsed on resume
  t += 15_000; total += credit("pauser", 15, t);
  check("pause and resume lose nothing", total === 37, `${total}s of 37s`);
}

// 3. Discover: seconds played, flushed on each swipe, sometimes a passage
//    after a long pause; then Continue hands over to the player.
{
  let t = T0;
  let total = 0;
  for (const played of [48, 30, 62, 9]) {
    t += (played + 1) * 1000;
    total += credit("feed", played, t);
  }
  t += 1_000; total += credit("feed", 1, t); // handover second
  t += 15_000; total += credit("feed", 15, t); // the player's first tick
  // 30 (the route clamps each report at 30s), 30, 30, 9, 1, 15
  check("Discover's flushes and the handover are credited whole", total === 115, `${total}s of 115s`);
}

// 4. The audit's loop: 120 reports of 30s, as fast as a script sends them.
{
  let t = T0;
  let total = 0;
  for (let i = 0; i < 120; i++) {
    t += 50; // 50 ms apart
    total += credit("cheat", 30, t);
  }
  check("a loop of 120 instant reports is not an hour", total < 60, `${total}s`);
}

// 5. Play counts: once per person per recitation in ten minutes.
{
  let counted = 0;
  for (let i = 0; i < 100; i++) if (countsAsPlay("cheat", "track-a", T0 + i * 100)) counted++;
  check("100 starts in ten seconds count once", counted === 1, `${counted}`);
  check("another recitation still counts", countsAsPlay("cheat", "track-b", T0));
  check("another person still counts", countsAsPlay("someone", "track-a", T0));
  check("the same one again after ten minutes counts", countsAsPlay("cheat", "track-a", T0 + 10 * 60_000 + 1));
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
