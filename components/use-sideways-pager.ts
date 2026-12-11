"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * Turns a block of content sideways, a page at a time: a circle's Day by
 * day a week at a time, the account calendar a month at a time (the owner,
 * Dec 11 2026: "slide left or right … to see the previous data").
 *
 * The content follows the finger by `transform` written to the element, as
 * the sheets' drag does (use-swipe-to-close.ts), so a drag doesn't render
 * React per move. A touch is taken only once it is clearly sideways; a
 * vertical one is left alone, so the page still scrolls and a sheet is still
 * pulled down from the same place. Right is earlier (the past is to the
 * left, as in Photos and every calendar), so a finger moving right shows the
 * page before.
 *
 * Let go a quarter of the way over, or flicked, it turns: slides out, the
 * caller swaps what it shows, and the new page slides in from the other
 * side. Past the first or last page it gives a little and springs back.
 * The arrows call `turn` for the same motion.
 */
const SLOP_PX = 8;
const TURN_FRACTION = 0.22;
const FLICK_PX_PER_MS = 0.45;
const FLICK_MIN_PX = 30;
const OUT_MS = 170;
const IN_MS = 260;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

export function useSidewaysPager(
  ref: RefObject<HTMLElement | null>,
  {
    canEarlier,
    canLater,
    onTurn,
  }: { canEarlier: boolean; canLater: boolean; onTurn: (dir: -1 | 1) => void },
) {
  // Read inside listeners that are bound once.
  const live = useRef({ canEarlier, canLater, onTurn });
  useEffect(() => {
    live.current = { canEarlier, canLater, onTurn };
  });
  const busy = useRef(false);

  const turn = useCallback(
    (dir: -1 | 1) => {
      const el = ref.current;
      const { canEarlier, canLater, onTurn } = live.current;
      if (!el || busy.current || (dir === -1 ? !canEarlier : !canLater)) return;
      busy.current = true;
      const width = el.offsetWidth;
      // Earlier comes in from the left, so the old page leaves to the right.
      el.style.transition = `transform ${OUT_MS}ms ease-in, opacity ${OUT_MS}ms ease-in`;
      el.style.transform = `translateX(${dir === -1 ? width * 0.35 : -width * 0.35}px)`;
      el.style.opacity = "0";
      window.setTimeout(() => {
        onTurn(dir);
        el.style.transition = "none";
        el.style.transform = `translateX(${dir === -1 ? -width * 0.35 : width * 0.35}px)`;
        // Two frames: the first paints the new page off to the side.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            el.style.transition = `transform ${IN_MS}ms ${EASE}, opacity ${IN_MS}ms ${EASE}`;
            el.style.transform = "";
            el.style.opacity = "";
            window.setTimeout(() => {
              busy.current = false;
            }, IN_MS);
          }),
        );
      }, OUT_MS);
    },
    [ref],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let startX = 0;
    let startY = 0;
    let startT = 0;
    let id: number | null = null;
    let mode: "undecided" | "side" | "off" = "off";
    let dx = 0;

    const down = (e: PointerEvent) => {
      if (busy.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      id = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startT = performance.now();
      mode = "undecided";
      dx = 0;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id || mode === "off") return;
      const mx = e.clientX - startX;
      const my = e.clientY - startY;
      if (mode === "undecided") {
        if (Math.hypot(mx, my) < SLOP_PX) return;
        if (Math.abs(mx) < Math.abs(my) * 1.2) {
          mode = "off";
          return;
        }
        mode = "side";
        try {
          el.setPointerCapture(e.pointerId);
        } catch {}
        el.style.transition = "none";
      }
      const { canEarlier, canLater } = live.current;
      // Nothing that way: it gives a little, as a scroll view's edge does.
      const blocked = (mx > 0 && !canEarlier) || (mx < 0 && !canLater);
      dx = blocked ? mx * 0.25 : mx;
      el.style.transform = `translateX(${dx}px)`;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      if (mode !== "side") {
        mode = "off";
        return;
      }
      mode = "off";
      const speed = Math.abs(dx) / Math.max(1, performance.now() - startT);
      const far = Math.abs(dx) > el.offsetWidth * TURN_FRACTION;
      const flick = speed > FLICK_PX_PER_MS && Math.abs(dx) > FLICK_MIN_PX;
      const dir: -1 | 1 = dx > 0 ? -1 : 1;
      const { canEarlier, canLater } = live.current;
      const allowed = dir === -1 ? canEarlier : canLater;
      if ((far || flick) && allowed) {
        turn(dir);
        return;
      }
      el.style.transition = `transform ${IN_MS}ms ${EASE}`;
      el.style.transform = "";
    };
    // A tap that followed a sideways drag must not also pick a day.
    const click = (e: MouseEvent) => {
      if (Math.abs(dx) > SLOP_PX) {
        e.stopPropagation();
        e.preventDefault();
        dx = 0;
      }
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("click", click, true);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("click", click, true);
    };
  }, [ref, turn]);

  return turn;
}
