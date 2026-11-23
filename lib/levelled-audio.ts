/**
 * Which address plays a recitation at the library's level, and by how much.
 *
 * The levelling is done to the bytes (lib/mp3-gain.ts), because iOS ignores
 * `HTMLMediaElement.volume`: the service worker answers `/level-audio?u=…&g=…`
 * by fetching the recitation from where it lives and changing every frame's
 * gain on the way past. Only when a worker is in charge of the page — not on
 * a first open before it has installed, and not in development, where none
 * registers — and then the recitation plays as it is, as it always did.
 */
import { gainDbFor } from "@/lib/loudness";
import { stepsForGain } from "@/lib/mp3-gain";

/** Steps of 1.5 dB that bring a track to TARGET_LUFS; 0 when unmeasured. */
export function levelSteps(track: { loudnessLufs?: number | null; truePeakDb?: number | null }): number {
  return stepsForGain(gainDbFor(track.loudnessLufs, track.truePeakDb));
}

/** Whether a service worker answers this page's requests right now. */
export function levellingAvailable(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller);
}

/** The address that plays `url` levelled by `steps`, or `url` itself. */
export function levelledUrl(url: string, steps: number): string {
  if (steps === 0 || !levellingAvailable()) return url;
  const absolute = new URL(url, window.location.origin).href;
  return `/level-audio?u=${encodeURIComponent(absolute)}&g=${steps}`;
}
