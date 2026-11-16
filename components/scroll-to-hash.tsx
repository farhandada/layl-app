"use client";

import { useEffect } from "react";

/**
 * Scrolls to the row named in the address (#track-…) once the page is up.
 *
 * Next.js tries this itself on navigation, but arriving from the full player
 * it didn't happen: the sheet still had page scrolling locked when Next went
 * to jump, so the reciter's page opened at the top and the recitation you
 * came for was 30 rows down (seen in the Simulator). Done here, a frame after
 * mount, it lands — centred, and lit by the :target ring in globals.css.
 */
export default function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id.startsWith("track-")) return;
    const raf = requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  return null;
}
