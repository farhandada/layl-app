/** Repeat ayah (lib/ayah-loop.ts): the count, and stopping on time. */
import { LOOP_EARLY_SECONDS, loopHolds, loopLit, loopOver, loopRun, loopStep, msUntilLoopJump, passageRun, stretchTo, type AyahLoop } from "../lib/ayah-loop";

let fail = 0;
const check = (label: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(46)} ${got}${ok ? "" : `   want ${want}`}`);
};
const base: AyahLoop = { trackId: "t", ayah: 5, lastAyah: 5, start: 10, end: 20, left: 3, times: 3 };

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
// A passage. 1 to 6, ten seconds each, a pause after 3 (a rakah's).
const e = (ayah: number, startSeconds: number, endSeconds = startSeconds + 10) => ({ ayah, startSeconds, endSeconds });
const plain = [e(1, 0), e(2, 10), e(3, 20), e(4, 60), e(5, 70), e(6, 80)];
// Goes back over 2 and 3 once.
const twice = [e(1, 0), e(2, 10), e(3, 20), e(2, 30), e(3, 40), e(4, 50)];
const run = (a: typeof plain, from: number, to: number, near: number) => { const r = passageRun(a, from, to, near); return r ? `${r.first}-${r.last}` : "none"; };
check("2 to 5", run(plain, 2, 5, 3), "1-4");
check("one ayah is itself", run(plain, 4, 4, 0), "3-3");
check("an ayah that isn't there", run(plain, 2, 9, 1), "none");
check("said twice: the pass being heard, first", run(twice, 2, 3, 1), "1-2");
check("said twice: the pass being heard, second", run(twice, 2, 3, 4), "3-4");
check("said twice: one ayah in its second pass", run(twice, 3, 3, 4), "4-4");
check("3 to 4 is the pass that goes on to 4", run(twice, 3, 4, 2), "4-5");
check("1 to 4 is all of it, going back included", run(twice, 1, 4, 0), "0-5");
const over = loopOver("t", plain, { first: 1, last: 4 }, 3);
check("start of the first to the end of the last", `${over.start}-${over.end}`, "10-80");
check("and found again in the timeline", JSON.stringify(loopRun(plain, over)), JSON.stringify({ first: 1, last: 4 }));
check("three passes of it", String(passes(over)), "3");
const lit = (time: number, heard: number) => String(loopLit(over, { first: 1, last: 4 }, time, heard));
check("lit: the voice's own inside", lit(25, 2), "2");
check("lit: nothing in a pause inside", lit(45, -1), "-1");
check("lit: the last around the jump", lit(80.1, 5), "4");
check("lit: the first as it lands", lit(9.9, 0), "1");
check("lit: gone from it, whatever is heard", lit(85, 5), "5");
const st = (from: number, to: number, a: number) => { const r = stretchTo(from, to, a); return `${r.from}-${r.to}`; };
check("tap before: stretches back", st(6, 6, 5), "5-6");
check("tap after: stretches on", st(5, 6, 9), "5-9");
check("tap inside near the end: shorter there", st(5, 9, 8), "5-8");
check("tap inside near the start: shorter there", st(5, 9, 6), "6-9");
check("tap an end: stays", `${st(5, 9, 5)} ${st(5, 9, 9)}`, "5-9 5-9");
console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
