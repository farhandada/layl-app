/** Repeat ayah (lib/ayah-loop.ts): the count, and stopping on time. */
import { loopStep, type AyahLoop } from "../lib/ayah-loop";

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
check("×3 means three passes in all", String(passes(base)), "3");
check("×5 means five", String(passes({ ...base, left: 5, times: 5 })), "5");
check("the last pass carries on", loopStep({ ...base, left: 1 }, 20.2).action, "done");
check("until stopped keeps going (hits the guard)", String(passes({ ...base, left: null, times: null })), "51");
console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
