/**
 * pnpm test:stuck-resume — the lock-screen resume (lib/stuck-resume.ts):
 * which addresses resume direct, and that the follow writes "sounding" only
 * once the clock has really moved, and stands down on a pause.
 */
import { directAddress, followForSound } from "../lib/stuck-resume";

let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(50)} ${detail}`);
}

const r2 = "https://pub-abc.r2.dev/audio/x.mp3";
const lev = `https://layl-app.duckdns.org/level-audio?u=${encodeURIComponent(r2)}&g=-2`;
check("a levelled stream resumes from its own address", directAddress(lev) === r2, String(directAddress(lev)));
check("a relative levelled address too", directAddress(`/level-audio?u=${encodeURIComponent(r2)}&g=2`) === r2, "");
const off = `https://layl-app.duckdns.org/offline-audio?u=${encodeURIComponent(r2)}&g=-2`;
check("a saved copy stays where it is", directAddress(off) === null, String(directAddress(off)));
check("an unlevelled stream stays where it is", directAddress(r2) === null, String(directAddress(r2)));

class FakeEl extends EventTarget {
  currentTime = 101.8;
}
function follow() {
  const el = new FakeEl();
  const notes: string[] = [];
  followForSound(el as unknown as HTMLMediaElement, 101.8, (w, d) => notes.push(`${w} ${d ?? ""}`.trim()));
  const tick = (t: number) => {
    el.currentTime = t;
    el.dispatchEvent(new Event("timeupdate"));
  };
  return { el, notes, tick };
}

{
  const { notes, tick } = follow();
  tick(101.8);
  tick(102.1);
  check("a clock that hasn't moved enough says nothing", notes.length === 0, notes.join("; ") || "nothing");
  tick(102.4);
  tick(103.5);
  check("then 'sounding', once", notes.length === 1 && notes[0].startsWith("lock screen play sounding"), notes.join("; "));
}
{
  // The swap to the direct address restarts at 0 before the seek lands.
  const { notes, tick } = follow();
  tick(0);
  tick(0.3);
  check("the reload's start at 0 isn't taken for sound", notes.length === 0, notes.join("; ") || "nothing");
}
{
  const { el, notes, tick } = follow();
  el.dispatchEvent(new Event("pause"));
  tick(110);
  check("a pause stands it down", notes.length === 0, notes.join("; ") || "nothing");
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
