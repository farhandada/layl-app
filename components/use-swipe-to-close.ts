"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * When letting go closes a sheet: dragged a good way down, or thrown.
 *
 * Third setting. It began at 110px or 0.55 px/ms, which read as the sheet
 * resisting; then 90px or 0.4, with the speed alone enough. That closed on
 * any light brush downward — a thumb moving 20px is faster than 0.4 px/ms —
 * and the owner asked for a reel's behaviour instead: "as soon as you swipe
 * down a little bit, it doesn't go back up… if you don't go all the way
 * down, it's not doing it" (Nov 2026). So the sheet follows the finger as
 * before, and on letting go it goes back up unless it was dragged a fifth
 * of its own height, or thrown: moving fast *and* already well on its way.
 * A fifth, not a reel's third or so, because this sheet is pulled from a
 * header at the top of the screen and a thumb runs out of reach sooner.
 */
const CLOSE_FRACTION = 0.2;
const THROW_VELOCITY_PX_PER_MS = 0.7;
// 60 at first: a 90px flick in a tenth of a second still closed it in the
// Simulator, which is the "little bit" the owner meant.
const THROW_DISTANCE_PX = 100;

/** Movement before a touch is read as a drag at all, so taps stay taps. */
const SLOP_PX = 6;

/**
 * How a sheet leaves, and comes back from a drag that didn't close it: the
 * curve iOS gives its own sheets (globals.css, `sheet-rise`). It was 260ms on
 * a curve that stops short; the owner asked for Spotify's (Nov 30 2026).
 */
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const CLOSE_MS = 420;
const RETURN_MS = 380;
/**
 * A sheet let go of in motion keeps the speed it had. The curve above leaves
 * at 2.25 times its average speed (0.72 / 0.32), so the time that makes its
 * first frame match the finger is 2.25 x distance / speed; held between
 * these so a flick is still seen and a slow one doesn't crawl.
 */
const EASE_START_SLOPE = 2.25;
const THROWN_MIN_MS = 180;
/**
 * Pulled up past open, a sheet gives a little and springs back, as iOS's own
 * sheets do, rather than stopping dead under the finger (the owner's design
 * reel, Dec 1 2026: "hard stop feels broken, resistance feels real"). The
 * curve UIScrollView uses: 100px of pull moves it 37px, and it never passes
 * `STRETCH_LIMIT_PX`.
 */
const STRETCH_C = 0.55;
const STRETCH_LIMIT_PX = 120;
export function stretched(pull: number): number {
  return (1 - 1 / ((pull * STRETCH_C) / STRETCH_LIMIT_PX + 1)) * STRETCH_LIMIT_PX;
}

/**
 * Lets a full-screen sheet be pulled down and thrown away, the way every
 * music player's does.
 *
 * The sheet follows the finger rather than waiting for the gesture to finish,
 * because a sheet that only reacts on release gives no sign it is listening.
 * It is moved by writing `transform` to the element directly: these sheets
 * re-render several times a second while a recitation plays, and a drag held
 * in React state would both fight those renders and add one per touch event.
 *
 * Three things decide whether a touch may start a drag, and each is there
 * because the alternative breaks something else on the sheet:
 *
 *  - **Not from the scrubber or any other slider.** A horizontal scrub drifts
 *    vertically, and losing the sheet mid-seek is worse than not having the
 *    gesture.
 *  - **Only when the sheet's own content is scrolled to the top**, unless the
 *    touch began on `handle`. Below the top, a downward drag means "scroll
 *    back up", and it must keep meaning that.
 *  - **Only once it is clearly vertical and downward.** Decided once, at the
 *    slop threshold, and then held — re-deciding mid-gesture is how a drag
 *    gets dropped halfway.
 *
 * `bodyDrag: false` restricts it to the handle. The follow-along view uses
 * that: its list is scrolled to wherever the recitation is, so "at the top"
 * is true for a few seconds per surah and the body can never be the handle.
 *
 * The listeners are not passive, deliberately. A drag that has been claimed
 * has to cancel the browser's own response, or iOS rubber-bands the page
 * underneath the sheet it is supposed to be moving.
 */
export function useSwipeToClose({
  enabled,
  onClose,
  scroller,
  handle,
  bodyDrag = true,
  stretch = false,
}: {
  enabled: boolean;
  onClose: () => void;
  scroller?: RefObject<HTMLElement | null>;
  handle?: RefObject<HTMLElement | null>;
  bodyDrag?: boolean;
  /**
   * Give a little when pulled up past open (`stretched`). Bottom sheets only:
   * their colour runs on below them (bottom-sheet.tsx), where a full-screen
   * cover pulled up would show the page under its foot.
   */
  stretch?: boolean;
}): { ref: RefObject<HTMLDivElement | null>; dismiss: () => void } {
  const sheet = useRef<HTMLDivElement>(null);
  // Set by the effect below, so the chevron can ask for the same slide a
  // swipe ends in rather than the sheet simply vanishing under a tap.
  const slideAway = useRef<(() => void) | null>(null);
  // Read through a ref so a parent re-rendering with a new callback identity
  // doesn't tear the listeners down in the middle of a drag.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const el = sheet.current;
    if (!el || !enabled) return;

    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastAt = 0;
    let velocity = 0;
    let state: "idle" | "undecided" | "dragging" | "ignored" = "idle";
    // Whether an upward pull may start a drag: from the handle, or where the
    // content has nothing to scroll. Anywhere else, up means scroll.
    let mayStretch = false;

    // The dark behind a bottom sheet (bottom-sheet.tsx), where there is one:
    // it thins as the sheet is pulled away, as the system's does, so the
    // page shows through in step with how far gone the sheet is.
    const dim = () => el.parentElement?.querySelector<HTMLElement>(":scope > [data-sheet-dim]") ?? null;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        state = "ignored";
        return;
      }
      const target = e.target as Element | null;
      const onHandle = !!handle?.current && !!target && handle.current.contains(target);
      const onSlider = !!target?.closest('input[type="range"], [role="slider"], [data-no-swipe]');
      const atTop = (scroller?.current?.scrollTop ?? 0) <= 0;

      if (onSlider || (!onHandle && (!bodyDrag || !atTop))) {
        state = "ignored";
        return;
      }

      const box = scroller?.current;
      mayStretch = stretch && (onHandle || !box || box.scrollHeight <= box.clientHeight);
      const t = e.touches[0];
      startX = t.clientX;
      startY = lastY = t.clientY;
      lastAt = e.timeStamp;
      velocity = 0;
      state = "undecided";
    };

    const onMove = (e: TouchEvent) => {
      if (state === "idle" || state === "ignored") return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (state === "undecided") {
        if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return;
        if ((dy <= 0 && !(mayStretch && dy < 0)) || Math.abs(dx) > Math.abs(dy)) {
          state = "ignored";
          return;
        }
        state = "dragging";
        el.style.transition = "none";
        el.style.willChange = "transform";
      }

      e.preventDefault();
      const dt = e.timeStamp - lastAt;
      if (dt > 0) velocity = (t.clientY - lastY) / dt;
      lastY = t.clientY;
      lastAt = e.timeStamp;
      el.style.transform = `translateY(${dy >= 0 ? dy : stretch ? -stretched(-dy) : 0}px)`;
      const behind = dim();
      if (behind) {
        behind.style.transition = "none";
        behind.style.opacity = String(1 - Math.min(1, Math.max(0, dy) / Math.max(1, el.clientHeight)));
      }
    };

    const settle = (to: "open" | "closed", travelled = 0, speed = 0) => {
      const left = to === "closed" ? el.clientHeight - travelled : travelled;
      const still = to === "closed" ? CLOSE_MS : RETURN_MS;
      const thrown = to === "closed" && speed > 0 ? (EASE_START_SLOPE * left) / speed : still;
      const ms = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : Math.round(Math.min(still, Math.max(THROWN_MIN_MS, thrown)));
      el.style.transition = `transform ${ms}ms ${EASE}`;
      // A little past its own height: the curve's last tenth takes a third
      // of its time, and at exactly 100% the sheet's top edge sat along the
      // bottom of the screen for that long (seen in the Simulator's frames).
      el.style.transform = to === "closed" ? "translateY(110%)" : "translateY(0)";
      const behind = dim();
      if (behind) {
        behind.style.transition = `opacity ${ms}ms ${EASE}`;
        behind.style.opacity = to === "closed" ? "0" : "1";
      }
      // Closed is closed the moment it is decided: taps go through while it
      // slides away. A tab tapped straight after closing a sheet landed on
      // the sheet on its way out and did nothing (Simulator, Nov 24 2026).
      // The backdrop too, where there is one (bottom-sheet.tsx).
      if (to === "closed") {
        el.style.pointerEvents = "none";
        const backdrop = el.parentElement?.closest<HTMLElement>('[role="presentation"]');
        if (backdrop) backdrop.style.pointerEvents = "none";
      }
      window.setTimeout(() => {
        if (to === "closed") {
          close.current();
        } else {
          el.style.transition = "";
          el.style.transform = "";
          el.style.willChange = "";
          if (behind) {
            behind.style.transition = "";
            behind.style.opacity = "";
          }
        }
      }, ms);
    };

    slideAway.current = () => settle("closed");

    const onEnd = () => {
      const was = state;
      state = "idle";
      if (was !== "dragging") return;
      const travelled = lastY - startY;
      const far = travelled > el.clientHeight * CLOSE_FRACTION;
      const thrown = velocity > THROW_VELOCITY_PX_PER_MS && travelled > THROW_DISTANCE_PX;
      settle(far || thrown ? "closed" : "open", Math.max(0, travelled), velocity);
    };

    const onCancel = () => {
      const was = state;
      state = "idle";
      if (was === "dragging") settle("open", Math.max(0, lastY - startY));
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onCancel);
    return () => {
      slideAway.current = null;
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onCancel);
    };
  }, [enabled, scroller, handle, bodyDrag, stretch]);

  return {
    ref: sheet,
    // Falls back to closing outright when there is no sheet to slide — the
    // gesture is off, or the element has gone.
    dismiss: () => (slideAway.current ?? close.current)(),
  };
}
