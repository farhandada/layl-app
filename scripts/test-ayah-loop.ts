/** Repeat ayah (lib/ayah-loop.ts): the count, and stopping on time. */
import { LOOP_EARLY_SECONDS, loopHolds, loopStep, msUntilLoopJump, type AyahLoop } from "../lib/ayah-loop";

let fail = 0;
const check = (label: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(46)} ${got}${ok ? "" : `   want ${want}`}`);
};
const base: AyahLoop = { trackId: "t", ayah: 5, start: 10, end: 20, left: 3, times: 3 };

/** Plays through, rewinding as told, and counts the passes. */
function passes(loop: AyahLoop): number {
  let l: AyahLoop | null = loop;
  let n = 1;
  for (let guard = 0; guard < 50 && l; guard++) {
    const s = loopStep(l, l.end + 0.1);
    if (s.action === "rewind") { l = s.loop; n++; } else l = null;
  }
  return n;
}

check("before the end: nothing", loopStep(base, 19.9).action, "none");
check("at the end with plays left: rewind", loopStep(base, 20).action, "rewind");
// The jump is made inside the 0.12s lead before the next ayah's sound, so a
// seek still landing never lets that sound through.
check("margin is inside the 0.12s onset lead", String(LOOP_EARLY_SECONDS > 0 && LOOP_EARLY_SECONDS < 0.12), "true");
check("just inside the margin: rewind already", loopStep(base, 20 - LOOP_EARLY_SECONDS + 0.001).action, "rewind");
check("just outside it: not yet", loopStep(base, 20 - LOOP_EARLY_SECONDS - 0.01).action, "none");
check("timer: 0.5s before the jump is 500ms", String(Math.round(msUntilLoopJump(base, 20 - LOOP_EARLY_SECONDS - 0.5))), "500");
check("timer: at 2x speed it is half", String(Math.round(msUntilLoopJump(base, 20 - LOOP_EARLY_SECONDS - 0.5, 2))), "250");
check("timer: past the jump is now, never negative", String(msUntilLoopJump(base, 25)), "0");
// Follow-along keeps the repeated ayah lit through an overshoot.
check("held a little past the end", String(loopHolds(base, 20.3)), "true");
check("held at the start, lead included", String(loopHolds(base, 9.9)), "true");
check("let go well past the end", String(loopHolds(base, 21)), "false");
check("let go well before the start", String(loopHolds(base, 9)), "false");
check("×3 means three passes in all", String(passes(base)), "3");
check("×5 means five", String(passes({ ...base, left: 5, times: 5 })), "5");
check("the last pass carries on", loopStep({ ...base, left: 1 }, 20.2).action, "done");
// Sleep timer up: the pass under way finishes and playback stops at the jump,
// instead of an "until stopped" repeat outrunning the timer forever.
check("timer up, mid-pass: carries on", loopStep({ ...base, left: null, times: null }, 15, true).action, "none");
check("timer up, until stopped: stops at the jump", loopStep({ ...base, left: null, times: null }, 20 - LOOP_EARLY_SECONDS, true).action, "stop");
check("timer up, plays left: stops, no rewind", loopStep(base, 20, true).action, "stop");
check("timer up, last pass: stops too", loopStep({ ...base, left: 1 }, 20.2, true).action, "stop");
check("until stopped keeps going (hits the guard)", String(passes({ ...base, left: null, times: null })), "51");
console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
