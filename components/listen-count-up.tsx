"use client";

import { useEffect, useState } from "react";
import { listenTime } from "@/lib/listen-time";

/** How long the count runs. Short: it is a flourish, not a wait. */
const COUNT_MS = 700;

/**
 * Time listened, counted up from nothing when the page opens: the owner's
 * pick, 3 of mockups/reciter-profile/listened.png (Nov 30 2026), asked for as
 * "a little bit more dynamic". It starts at 0 in the served page as well, so
 * the figure is never seen whole and then dropped back to count.
 *
 * Every frame is written by listenTime, so the count passes through the same
 * forms the figure rests in ("58 min", "1 h 4 min"). With reduced motion it
 * is set once.
 */
export default function ListenCountUp({ minutes }: { minutes: number }) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = still ? 1 : Math.min(1, (now - start) / COUNT_MS);
      // Ease out: fast at first, settling on the figure.
      setShown(Math.round(minutes * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [minutes]);

  return (
    <>
      <span aria-hidden>{listenTime(shown)}</span>
      <span className="sr-only">{listenTime(minutes)}</span>
    </>
  );
}
