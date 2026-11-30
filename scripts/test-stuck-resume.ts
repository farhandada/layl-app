/**
 * pnpm test:stuck-resume — the watch on a lock-screen Play
 * (lib/stuck-resume.ts), against a stand-in element whose clock moves only
 * when told to: each way out (sounding, nudged, reloaded, stuck, left) is
 * reached, in order, and nothing past the step that worked is tried.
 */
import { watchLockScreenPlay, type StuckResumeOutcome } from "../lib/stuck-resume";

let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(48)} ${detail}`);
}

/** `soundsAfter`: which start makes the clock run (0 = the press itself, 1 = pause+play, 2 = reload, never). */
async function run(soundsAfter: 0 | 1 | 2 | "never", opts: { userPausesAt?: number } = {}) {
  let starts = 0;
  let running = soundsAfter === 0;
  let waits = 0;
  const steps: string[] = [];
  const el = {
    paused: false,
    currentTime: 89,
    pause() {
      el.paused = true;
      steps.push("pause");
    },
    async play() {
      el.paused = false;
      starts++;
      steps.push("play");
      if (soundsAfter === starts) running = true;
    },
  };
  const outcome: StuckResumeOutcome = await watchLockScreenPlay({
    el: el as unknown as HTMLMediaElement,
    note: (what) => steps.push(`note:${what}`),
    current: () => true,
    reload: (at) => {
      steps.push(`reload@${at}`);
      el.currentTime = at;
      el.paused = false;
      if (soundsAfter === 2) running = true;
    },
    wait: async (ms) => {
      waits++;
      if (opts.userPausesAt === waits) el.paused = true;
      if (running) el.currentTime += ms / 1000;
    },
  });
  return { outcome, steps };
}

async function main() {
  const a = await run(0);
  check("a play that sounds is left alone", a.outcome === "sounding" && !a.steps.includes("pause"), a.steps.join(" "));
  const b = await run(1);
  check("stuck, then pause and play sounds", b.outcome === "nudged" && !b.steps.some((s) => s.startsWith("reload")), b.steps.join(" "));
  const c = await run(2);
  check("stuck twice, then reload at the same place", c.outcome === "reloaded" && c.steps.includes("reload@89"), c.steps.join(" "));
  const d = await run("never");
  check("stuck throughout says so", d.outcome === "stuck" && d.steps.at(-1) === "note:still stuck after reload", d.steps.join(" "));
  const e = await run("never", { userPausesAt: 1 });
  check("a pause in the meantime stands it down", e.outcome === "left" && e.steps.length === 0, e.steps.join(" ") || "nothing done");
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}
void main();
