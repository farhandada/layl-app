/**
 * What Discover measures about itself on the phone it is running on, kept in
 * memory and shown on a hidden panel (three quick taps on the open tab's
 * name; components/discover-feed.tsx). Browser only.
 *
 * It exists because of an afternoon in Nov 2026 in which three rounds of
 * fixes passed every check here — Playwright's WebKit, the iOS Simulator,
 * probe pages — and the owner's iPhone went on saying "still slow, still
 * lagging". Nothing on this Mac is that phone: its connection, its decoder,
 * its frame budget. So the app times the things the owner feels and says
 * which of them is slow: the tab's tap to the feed being drawn and to sound,
 * each swipe to sound and whether the passage was ready, how long each
 * fetch took, how many frames a drag dropped, and which way the audio is
 * being played at all. Nothing leaves the phone; the owner reads it out.
 */

const lines: string[] = [];
const started = typeof performance !== "undefined" ? performance.now() : 0;
let pending: { kind: string; at: number; ready: boolean; first: number | null; clip: string } | null = null;
let frames: { last: number; worst: number; slow: number; count: number; id: number; cut: boolean } | null = null;
let waits = 0;

const stamp = () => `${((performance.now() - started) / 1000).toFixed(1)}s`;

/** A line for the panel. The newest two hundred are kept. */
export function note(text: string): void {
  lines.push(`${stamp()}  ${text}`);
  if (lines.length > 200) lines.shift();
}

/** Something the listener did that should end in sound: the clock starts. */
export function intent(kind: "tab" | "swipe" | "tap", clip: string, ready: boolean): void {
  const at = performance.now();
  pending = { kind, at, ready, first: null, clip };
  // How long the page was busy after it: a timer asked for now runs when
  // the main thread is next free. The frame counter can't show this — its
  // own stop timer runs first after a stall and the long gap goes unseen.
  window.setTimeout(() => {
    const busy = performance.now() - at;
    if (busy > 80) note(`  page busy ${Math.round(busy)} ms after the ${kind}`);
  }, 0);
}

/** Called with the recitation's time while a passage plays: stops the clock once it moves. */
export function heard(clip: string, t: number): void {
  if (!pending || pending.clip !== clip) return;
  if (pending.first === null) {
    pending.first = t;
    return;
  }
  if (t > pending.first + 0.04) {
    note(`${pending.kind} → sound ${Math.round(performance.now() - pending.at)} ms (${pending.ready ? "was ready" : "NOT ready"})`);
    pending = null;
  }
}

/**
 * What the page was doing when it stopped drawing. The owner's phone loses a
 * third of a second on a fast run of swipes (Nov 2026) and none of the
 * feed's own work accounts for it: settling a turn, starting sound and
 * redrawing the slides were each timed there and came to 27-115 ms against
 * gaps of 260-509. So every frame is watched while the feed is in use, and
 * a long gap is printed with whatever was begun inside it — appends,
 * removals, seeks, plays, touches. Whatever is always there is the suspect.
 */
const marks: { at: number; what: string }[] = [];
let watching = false;

/** Something begun, to be named beside a stall if one follows. */
export function mark(what: string): void {
  if (typeof performance === "undefined") return;
  marks.push({ at: performance.now(), what });
  if (marks.length > 120) marks.shift();
  if (!watching && typeof requestAnimationFrame !== "undefined") {
    watching = true;
    let last = performance.now();
    const step = () => {
      const now = performance.now();
      const gap = now - last;
      // Over three seconds is the app having been away, not a stall.
      if (gap > 120 && gap < 3000 && !document.hidden) {
        const during = marks.filter((m) => m.at >= last - 30 && m.at <= now).map((m) => `${m.what}@${Math.round(m.at - last)}`);
        note(`  STALL ${Math.round(gap)} ms: ${during.join(", ") || "nothing of ours"}`);
      }
      last = now;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

/**
 * Runs a piece of the feed's own work and says so when it held the page:
 * for the third of a second a fast run of swipes loses on the owner's phone
 * (Nov 2026), which the frame counter sees and cannot name.
 */
export function timed<T>(what: string, work: () => T): T {
  const at = performance.now();
  mark(what);
  try {
    return work();
  } finally {
    const took = performance.now() - at;
    if (took > 24) note(`  ${what} took ${Math.round(took)} ms`);
  }
}

/**
 * Watches the second and a half after a tab is tapped away from Discover
 * and writes one line about it. The owner, Dec 5 2026: leaving Discover
 * while a passage sounds, the mini player or the next tab hitches. In the
 * iPhone Simulator that showed only while the Mac's GPU was busy with other
 * work; quiet, it was smooth, sounding or not, and a bare page stopping
 * audio never stalled in 40 tries. Everything the feed does as it goes
 * (stopping the passage, handing back the lock screen) times at ≤1ms of
 * script. So the phone has to say what it is: each frame over 40ms with
 * when it began, whether the passage was sounding at the tap, when the
 * address changed and the feed stopped (`mark`), and the longest the page's
 * own script held the thread — measured apart from the frames, so a frame
 * the page was free during is the engine's (drawing, audio), not ours.
 */
export function leaving(to: string, send = false): void {
  if (typeof performance === "undefined") return;
  const clip = document.querySelector<HTMLAudioElement>("audio[data-clip-audio]:not([data-priming])");
  const sounding = [...document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")].some((el) => !el.paused);
  const t0 = performance.now();
  const gaps: string[] = [];
  let lastFrame = t0;
  let address: number | null = null;
  const step = () => {
    const now = performance.now();
    const gap = now - lastFrame;
    if (gap > 40) gaps.push(`${Math.round(gap)}@${Math.round(lastFrame - t0)}`);
    lastFrame = now;
    if (address === null && location.pathname === to) address = now - t0;
    if (now - t0 < 1500) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  // The page's own work, told apart from the frames: a timer chain runs
  // whenever the thread is free, so its longest gap is the longest the
  // page's script (ours, React's) held it.
  let busiest = 0;
  let lastTick = t0;
  const tick = () => {
    const now = performance.now();
    busiest = Math.max(busiest, now - lastTick);
    lastTick = now;
    if (now - t0 < 1500) window.setTimeout(tick, 0);
  };
  window.setTimeout(tick, 0);
  window.setTimeout(() => {
    const ours = marks
      .filter((m) => m.at >= t0 && m.at <= t0 + 1600)
      .map((m) => `${m.what}@${Math.round(m.at - t0)}`);
    const where = address === null ? "address not changed" : `address@${Math.round(address)}`;
    const line =
      `LEAVE → ${to} (${sounding ? "sounding" : clip ? "paused" : "no passage"}): ` +
      `long frames ${gaps.join(" ") || "none"} · script busy ≤${Math.round(busiest)} ms · ${[where, ...ours].join(" ")}`;
    note(line);
    // The owner's phone also sends it, read off the server log
    // (app/api/admin/diag): they asked for it fetched, not pasted.
    if (send) navigator.sendBeacon?.("/api/admin/diag", line);
  }, 1700);
}

/** The audio ran out of data and had to wait. */
export function waited(): void {
  waits++;
  note(`audio waited for data (${waits})`);
}

/** Starts counting frames: called when a finger goes down on the feed. */
export function framesStart(): void {
  if (frames) {
    cancelAnimationFrame(frames.id);
    frames.cut = true;
  }
  const f = { last: performance.now(), worst: 0, slow: 0, count: 0, id: 0, cut: false };
  const step = () => {
    const now = performance.now();
    const gap = now - f.last;
    f.last = now;
    f.count++;
    f.worst = Math.max(f.worst, gap);
    if (gap > 34) f.slow++;
    f.id = requestAnimationFrame(step);
  };
  f.id = requestAnimationFrame(step);
  frames = f;
}

/** …and stops, a moment after it lifts, with what the movement cost. */
export function framesStop(what: string): void {
  const f = frames;
  if (!f) return;
  window.setTimeout(() => {
    cancelAnimationFrame(f.id);
    if (frames === f) frames = null;
    // The gap still open counts: a stall that outlasts this timer never
    // reaches `step`. Not when the next touch stopped this count early,
    // though: then the "gap" is only the time since. For a day that read as
    // 250-500 ms lost on every fast swipe, which the STALL watch above, on
    // the same phone in the same seconds, showed was not there.
    const open = f.cut ? 0 : performance.now() - f.last;
    f.worst = Math.max(f.worst, open);
    if (open > 34) f.slow++;
    if (f.count > 3) note(`${what}: ${f.count} frames, worst gap ${Math.round(f.worst)} ms, ${f.slow} dropped`);
  }, 450);
}

/** Everything, as text, for the panel and for copying. */
export function report(): string {
  const w = window as unknown as { ManagedMediaSource?: unknown; MediaSource?: unknown };
  const nav = navigator as Navigator & { standalone?: boolean; connection?: { effectiveType?: string } };
  const os = /OS (\d+[_\d]*)/.exec(navigator.userAgent)?.[1]?.replace(/_/g, ".") ?? "?";
  const env = [
    // Which build this phone is really running: the service worker shows
    // the last copy of the app first and fetches the new one behind it, so
    // the open straight after a deploy is still the old build.
    `build ${process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"}`,
    `iOS ${os}`,
    nav.standalone ? "home-screen app" : "browser tab",
    w.ManagedMediaSource ? "ManagedMediaSource" : w.MediaSource ? "MediaSource" : "NO media source",
    `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
    nav.connection?.effectiveType ?? "",
    navigator.onLine ? "" : "OFFLINE",
  ]
    .filter(Boolean)
    .join(" · ");
  return [env, ...lines].join("\n");
}

let taps: number[] = [];

/** Whether this tap is the third within a second: the panel's secret knock. */
export function thirdTap(): boolean {
  const now = performance.now();
  taps = [...taps.filter((t) => now - t < 900), now];
  if (taps.length < 3) return false;
  taps = [];
  return true;
}
