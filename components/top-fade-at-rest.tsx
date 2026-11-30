"use client";

import { useEffect } from "react";

/**
 * Lets a page's own picture run up behind the clock while the page is at its
 * top, by switching off the status-bar fade the layout draws over every page.
 *
 * That fade (app/(app)/layout.tsx) is there for scrolled pages, whose titles
 * otherwise run under the clock in the Home Screen app. Over a reciter's band
 * it hid the top 57pt of the photograph: the owner's phone, Nov 30 2026,
 * showed the picture starting under a dark strip with the reciter's forehead
 * cut off ("u can barely see them"), and the Simulator's Home Screen app the
 * same. Safari has no top inset, so nothing showed there.
 *
 * Back on as soon as the page moves, so rows still fade out under the clock.
 */
export default function TopFadeAtRest() {
  useEffect(() => {
    const root = document.documentElement;
    // A finger's rest on the glass moves a page a few points.
    const sync = () => {
      if (window.scrollY > 12) delete root.dataset.topFade;
      else root.dataset.topFade = "off";
    };
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => {
      window.removeEventListener("scroll", sync);
      delete root.dataset.topFade;
    };
  }, []);
  return null;
}
