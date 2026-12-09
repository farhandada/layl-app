"use client";

import { useLayoutEffect } from "react";

/**
 * Starts the page at its foot. The invite page inside Instagram's browser
 * (app/join/[code]): its bars leave about 660pt, the night sky keeps its
 * height on purpose (components/night-sky.tsx, the moon never cropped), and
 * Open in Safari sat 170pt below the screen's edge. At the foot the moon,
 * the welcome and the button are all in view; the ayah is a scroll up.
 */
export default function ScrollToEnd() {
  useLayoutEffect(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  }, []);
  return null;
}
