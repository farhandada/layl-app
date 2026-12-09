/**
 * The Add to Home Screen walk: six of Safari's own screens, and how the
 * page moves between them.
 *
 * `public/install/step-1.jpg` … `step-6.jpg` are Safari itself on iOS 27.2
 * (iPhone 17 Simulator, dark appearance, the live site), captured Dec 1 2026
 * at each tap: the page with ≡ beside the address, the menu with Share first,
 * the share sheet with View More, View More opened with Add to Home Screen,
 * the Add sheet, and the Home Screen with Layl on it. The owner asked for it
 * to "look like the actual thing" (a drawn Safari was the first mock-up, and
 * its menu was nothing like the real one), then for it not to "look like a
 * screen recording": it was the recording itself for a day. Of three ways to
 * move between the screens (a deck of cards, this, a spotlight) the owner
 * picked this one: **the next screen opens in a circle from the tap**, then
 * the view glides to the next button.
 *
 * Every point is on the screens' own 402 x 874; every time is in seconds of
 * one loop. Re-capture → re-measure the taps.
 */

export const WALK_W = 402;
export const WALK_H = 874;
export const WALK_STEPS = 6;
/** One step: the finger comes in, presses, the next screen opens, the view moves. */
export const WALK_STEP_SECONDS = 2.2;
export const WALK_SECONDS = WALK_STEP_SECONDS * WALK_STEPS;

export const WALK_SCREENS = Array.from({ length: WALK_STEPS }, (_, i) => `/install/step-${i + 1}.jpg`);

/** Where each tap lands: on the button's icon, so its word stays readable. */
export const WALK_TAPS: { x: number; y: number }[] = [
  { x: 115, y: 816 }, // ≡ beside the address
  { x: 129, y: 351 }, // Share, the menu's first row
  { x: 332, y: 785 }, // View More
  { x: 51, y: 637 }, // Add to Home Screen
  { x: 353, y: 100 }, // Add
  { x: 339, y: 223 }, // Layl's icon on the Home Screen
];

// Within a step (seconds from its start).
export const WALK_PRESS = 1.25; // the finger presses the button
const COME_IN = [0.35, 0.95] as const; // having travelled to it
const OPEN = [1.5, 2.05] as const; // the next screen opens from the tap
const SWITCH = 1.85; // the words change, halfway through the opening
const GLIDE = [1.85, 2.45] as const; // then the view moves to the next button (into the next step)

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const seg = (u: number, a: number, b: number) => clamp((u - a) / (b - a), 0, 1);
/** Slow out, slow in, no sudden start or stop. */
const glide = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

export type WalkFrame = {
  /** The screen underneath (0-5). */
  screen: number;
  /** The next screen opening over it: a circle at the tap, `radius` in screen points. */
  opening: { radius: number; x: number; y: number } | null;
  /** Which step the words name, and how far they have risen in (0-1). */
  shown: number;
  rise: number;
  /** The finger, in screen points; `press` 0-1, `ripple` 0-1 (or -1 for none). */
  x: number;
  y: number;
  opacity: number;
  press: number;
  ripple: number;
  /** The ring on what is about to be tapped, 0-1. */
  halo: number;
  /** Black over the loop's seam (Home Screen → the page again), 0-1. */
  veil: number;
};

/** Everything drawn at time `t` (seconds, wrapped to the loop). */
export function walkFrame(t: number): WalkFrame {
  t = ((t % WALK_SECONDS) + WALK_SECONDS) % WALK_SECONDS;
  const s = Math.min(WALK_STEPS - 1, Math.floor(t / WALK_STEP_SECONDS));
  const u = t - s * WALK_STEP_SECONDS;
  const last = s === WALK_STEPS - 1;
  const tap = WALK_TAPS[s];

  // Big enough to cover the whole screen from wherever the tap was.
  const far = Math.hypot(Math.max(tap.x, WALK_W - tap.x), Math.max(tap.y, WALK_H - tap.y));
  const opening = !last && u > OPEN[0] ? { radius: glide(seg(u, OPEN[0], OPEN[1])) * far, x: tap.x, y: tap.y } : null;

  const shown = !last && u >= SWITCH ? s + 1 : s;
  const since = u >= SWITCH ? u - SWITCH : u + (WALK_STEP_SECONDS - SWITCH);
  const rise = t < 0.35 ? t / 0.35 : 1 - (1 - Math.min(1, since / 0.35)) ** 3;

  // The finger comes in from below and to the right, as a thumb does,
  // presses, and lifts away as the next screen opens.
  const p = glide(seg(u, COME_IN[0], COME_IN[1]));
  const x = lerp(tap.x + 50, tap.x, p);
  const y = lerp(tap.y + 45, tap.y, p);
  const opacity =
    u < COME_IN[0] ? 0 : u < COME_IN[0] + 0.25 ? seg(u, COME_IN[0], COME_IN[0] + 0.25) : u > WALK_PRESS + 0.2 ? 1 - seg(u, WALK_PRESS + 0.2, WALK_PRESS + 0.45) : 1;
  const press = Math.max(0, 1 - Math.abs(u - WALK_PRESS) / 0.13);
  const ripple = u >= WALK_PRESS && u < WALK_PRESS + 0.55 ? seg(u, WALK_PRESS, WALK_PRESS + 0.55) : -1;
  const halo = u > 0.8 && u < WALK_PRESS ? seg(u, 0.8, 1.0) : 0;

  const veil = t < 0.3 ? 1 - t / 0.3 : t > WALK_SECONDS - 0.4 ? (t - (WALK_SECONDS - 0.4)) / 0.4 : 0;

  return { screen: s, opening, shown, rise, x, y, opacity, press, ripple, halo, veil };
}

/**
 * How far to slide the screens (window pixels, ≤ 0) at time `t`, for a
 * window `h` tall showing them at `scale`. The view holds on a step's
 * button and glides to the next once the next screen has mostly opened.
 * Each place is clamped to the screen's edges first and the glide runs
 * between the clamped places: clamping after easing stopped and started the
 * slide mid-curve, which read as the screen bouncing (the owner, Dec 1 2026).
 */
export function walkCamera(t: number, h: number, scale: number): number {
  t = ((t % WALK_SECONDS) + WALK_SECONDS) % WALK_SECONDS;
  const rest = (i: number) => clamp(h / 2 - WALK_TAPS[i].y * scale, h - WALK_H * scale, 0);
  const s = Math.min(WALK_STEPS - 1, Math.floor(t / WALK_STEP_SECONDS));
  const u = t - s * WALK_STEP_SECONDS;
  // Still finishing the glide that began at the end of the step before.
  if (s > 0 && u + WALK_STEP_SECONDS < GLIDE[1]) return lerp(rest(s - 1), rest(s), glide(seg(u + WALK_STEP_SECONDS, GLIDE[0], GLIDE[1])));
  if (s === WALK_STEPS - 1) return rest(s);
  return lerp(rest(s), rest(s + 1), glide(seg(u, GLIDE[0], GLIDE[1])));
}

/**
 * Safari 26 or later on an iPhone: the screens' buttons are where this
 * phone's are. Earlier Safari kept Share in the bottom bar, and Chrome or an
 * app's own browser put it elsewhere, so those get the written steps.
 */
export function safariLikeRecording(ua: string): boolean {
  if (!/iPhone|iPod/.test(ua)) return false;
  if (inAppBrowser(ua) || /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)) return false;
  const v = /Version\/(\d+)/.exec(ua);
  return !!v && Number(v[1]) >= 26;
}

/**
 * An app's own browser on an iPhone: Instagram's, Facebook's, TikTok's,
 * Snapchat's, LINE's. The launch went out as Instagram DMs (Dec 8 2026), and
 * an invite tapped there opens inside Instagram, which has no Share button
 * and no Add to Home Screen: the steps must first send it to Safari, where
 * the tester's code signs them in again (the link is spent by then).
 */
export function inAppBrowser(ua: string): boolean {
  return /iPhone|iPod/.test(ua) && /Instagram|FBAN|FBAV|TikTok|Snapchat|Line\//.test(ua);
}
