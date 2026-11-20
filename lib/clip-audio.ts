/**
 * The two `<audio>` elements Discover's feed plays through, kept for the
 * life of the page rather than of the feed screen. Browser only.
 *
 * **Two**, so the passage after the one on screen is already loaded and
 * placed when the swipe lands: with one element every swipe was a new
 * source, a fetch and a seek before any sound, which the owner felt at once
 * as "not as seamless as Reels" (Nov 2026). The feed alternates between
 * them; whichever is idle holds the next passage.
 *
 * **Outside the component**, so the tap on the Discover tab can unlock them
 * before the feed exists. iOS only starts audio from a tap, but WebKit lifts
 * that from an element for good once play() is called on it during one,
 * whether or not anything plays (measured for the player's own element — see
 * primePlayback in components/player-provider.tsx). So the tab's own tap is
 * the gesture, and the feed opens already playing. Reached any other way — a
 * reload, a link — the first passage waits for a tap, as before.
 *
 * In the document, hidden, so `pnpm test:phone` can find them.
 */
let pair: [HTMLAudioElement, HTMLAudioElement] | null = null;
let priming = false;

export function clipAudio(): [HTMLAudioElement, HTMLAudioElement] | null {
  if (pair || typeof document === "undefined") return pair;
  const make = () => {
    const el = document.createElement("audio");
    el.preload = "auto";
    el.setAttribute("playsinline", "");
    el.dataset.clipAudio = "";
    el.hidden = true;
    document.body.appendChild(el);
    return el;
  };
  pair = [make(), make()];
  return pair;
}

/** Call inside a tap that leads to the feed. Makes no sound. */
export function primeClipAudio(): void {
  const els = clipAudio();
  if (!els) return;
  for (const el of els) {
    if (!el.paused) continue;
    priming = true;
    const attempt = el.play();
    el.pause();
    void Promise.resolve(attempt)
      .catch(() => {})
      .then(() => {
        priming = false;
      });
  }
}

/** True while a play or pause event is the unlocking's own, not a real one. */
export function isPrimingClipAudio(): boolean {
  return priming;
}
