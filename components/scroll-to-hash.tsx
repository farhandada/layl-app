"use client";

import { useEffect } from "react";

/**
 * Scrolls to the row or section named in the address once the page is up.
 *
 * Next.js tries this itself on navigation, but it doesn't always land.
 * Arriving from the full player, the sheet still had page scrolling locked
 * when Next went to jump, so the reciter's page opened at the top and the
 * recitation you came for was 30 rows down (seen in the Simulator). Home's
 * "See all" to the account screen opened at the top too (Nov 2026): that page
 * streams in behind its loading skeleton, which has no such section to jump
 * to. Done here, a frame after mount, it lands.
 *
 * With no `ids`, it handles a reciter page's `#track-…` rows: centred, and
 * lit by the :target ring in globals.css. With `ids`, those sections only,
 * brought to the top (their scroll-margin clears the status bar).
 */
export default function ScrollToHash({ ids }: { ids?: string[] }) {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    const wanted = ids ? ids.includes(id) : id.startsWith("track-");
    if (!wanted) return;
    const raf = requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ block: ids ? "start" : "center" });
    });
    return () => cancelAnimationFrame(raf);
  }, [ids]);
  return null;
}
