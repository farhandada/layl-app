/**
 * The Add to Home Screen walk (lib/install-walk.ts): six of Safari's own
 * screens, the next opening in a circle from each tap.
 *
 *   pnpm test:install-walk
 *
 * What it guards is the walk pointing somewhere wrong or moving badly: the
 * finger shown away from the button it presses, the words naming a step the
 * screen isn't on, the view moving with a jolt (the owner: "the way the
 * screen bounces") or while the next screen is still opening. And which
 * phones get it at all: only Safari 26+ on an iPhone has its buttons where
 * the screens' are.
 */
import { WALK_PRESS, WALK_SECONDS, WALK_STEP_SECONDS, WALK_STEPS, WALK_TAPS, safariLikeRecording, walkCamera, walkFrame } from "../lib/install-walk";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `: ${detail}` : ""}`);
}
const at = (i: number, u: number) => i * WALK_STEP_SECONDS + u;

// 1. Whenever the finger shows, it is near the button of the screen it is on.
let worst = { d: 0, t: 0 };
for (let t = 0; t < WALK_SECONDS; t += 1 / 60) {
  const f = walkFrame(t);
  if (f.opacity < 0.05) continue;
  const tap = WALK_TAPS[f.screen];
  const d = Math.hypot(f.x - tap.x, f.y - tap.y);
  if (d > worst.d) worst = { d, t };
}
check("the finger shows only near the button it is pressing", worst.d <= 70, `farthest ${worst.d.toFixed(0)}pt at ${worst.t.toFixed(2)}s`);

// 2. Each press lands on its button with its words showing; once the next
// screen has opened, the words name the next step.
for (let i = 0; i < WALK_STEPS; i++) {
  const f = walkFrame(at(i, WALK_PRESS));
  check(`step ${i + 1}: the press lands on its button, its words showing`,
    Math.hypot(f.x - WALK_TAPS[i].x, f.y - WALK_TAPS[i].y) < 1 && f.press > 0.95 && f.opacity === 1 && f.shown === i && f.screen === i);
  if (i < WALK_STEPS - 1) {
    const g = walkFrame(at(i, 2.1));
    check(`step ${i + 1}: the next screen opens from the tap, covers it, and its words follow`,
      g.opening !== null && g.opening.x === WALK_TAPS[i].x && g.opening.y === WALK_TAPS[i].y && g.opening.radius >= Math.hypot(Math.max(g.opening.x, 402 - g.opening.x), Math.max(g.opening.y, 874 - g.opening.y)) - 0.5 && g.shown === i + 1);
    check(`step ${i + 1}: nothing opens before the press`, walkFrame(at(i, WALK_PRESS)).opening === null);
  }
}

// 3. The view glides: its speed never jumps between frames, and it holds
// still while the next screen is opening. The loop's seam is under black.
{
  const H = 400, K = 290 / 402;
  let jolt = { j: 0, t: 0 }, prevY = walkCamera(0.3, H, K), prevV = 0;
  for (let n = 1; 0.3 + n / 60 < WALK_SECONDS - 0.4; n++) {
    const t = 0.3 + n / 60, y = walkCamera(t, H, K), v = y - prevY;
    if (n > 1 && Math.abs(v - prevV) > jolt.j) jolt = { j: Math.abs(v - prevV), t };
    prevV = v;
    prevY = y;
  }
  check("the view's speed never jumps between frames", jolt.j <= 3, `largest ${jolt.j.toFixed(1)}px at ${jolt.t.toFixed(2)}s`);
  let moved = 0;
  for (let i = 0; i < WALK_STEPS - 1; i++) moved = Math.max(moved, Math.abs(walkCamera(at(i, 1.5), H, K) - walkCamera(at(i, 1.85), H, K)));
  check("the view holds still while the next screen opens", moved < 0.5, `${moved.toFixed(1)}px`);
  let rested = 0;
  for (let i = 0; i < WALK_STEPS; i++) rested = Math.max(rested, Math.abs(walkCamera(at(i, 0.5), H, K) - walkCamera(at(i, WALK_PRESS), H, K)));
  check("the view is still while the finger comes in and presses", rested < 0.5, `${rested.toFixed(1)}px`);
  check("the loop's seam is under black", walkFrame(WALK_SECONDS - 0.01).veil > 0.95 && walkFrame(0).veil === 1 && walkFrame(1).veil === 0);
}

// 4. Which browsers get it.
const ua = (s: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${s}`;
check("Safari 27 on iPhone", safariLikeRecording(ua("Version/27.2 Mobile/15E148 Safari/604.1")));
check("Safari 26 on iPhone", safariLikeRecording(ua("Version/26.0 Mobile/15E148 Safari/604.1")));
check("not Safari 18 (Share in the bar)", !safariLikeRecording(ua("Version/18.5 Mobile/15E148 Safari/604.1")));
check("not Chrome on iPhone", !safariLikeRecording(ua("CriOS/131.0 Mobile/15E148 Safari/604.1")));
check("not Instagram's browser", !safariLikeRecording(ua("Mobile/15E148 Instagram 350.0")));
check("not an iPad", !safariLikeRecording("Mozilla/5.0 (iPad; CPU OS 27_2 like Mac OS X) Version/27.2 Mobile/15E148 Safari/604.1"));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall ok");
