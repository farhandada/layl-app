"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { DISCOVER_PATH } from "@/components/discover-host";

/**
 * A screen opened from another starts at its top.
 *
 * Next.js scrolls to the top after a navigation only when the new page's
 * first element is above the screen; if that element's top is anywhere on
 * screen it leaves the scroll alone. In the Home Screen app every page starts
 * below the clock (`pt-safe` in app/(app)/layout.tsx, ~62pt), so a page left
 * scrolled by less than that hands its offset to the next one: the owner's
 * phone, Nov 30 2026, opened a reciter from Reciters "not at the top, you
 * have to scroll up a little". In the Simulator's Home Screen app, the list
 * scrolled 25pt opened Abdulbasit's page 25pt down, back arrow under the
 * clock fade. Playwright never shows it (no top inset).
 *
 * Not on back/forward (the page returned to keeps its place), not for a
 * `#` address (components/scroll-to-hash.tsx lands those), and not into or
 * out of Discover, which is drawn over the page under it and keeps it as it
 * was (components/discover-host.tsx). `pnpm test:phone pushtop`.
 */
export default function ScrollTopOnPush() {
  const pathname = usePathname();
  const last = useRef(pathname);
  // Where the last back/forward went, until the next tap. A plain flag,
  // cleared only when the pathname changed, stayed set after a back that
  // only changed the `#` (⋮ → Go to reciter on that reciter's own page, then
  // back): the next screen opened was taken for a back and kept the old
  // scroll (bug dive, Dec 1 2026). Now a pop counts only for the page it
  // went to, and a tap — which starts every push, and comes before the pop
  // of a tapped back button — clears it.
  const poppedTo = useRef<string | null>(null);

  useEffect(() => {
    // Fires before the router renders the page it is going back to; the
    // address already reads as that page.
    const onPop = () => {
      poppedTo.current = window.location.pathname;
    };
    const onTap = () => {
      poppedTo.current = null;
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("pointerdown", onTap, true);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("pointerdown", onTap, true);
    };
  }, []);

  // Before paint, so the new screen is never drawn at the old offset.
  useLayoutEffect(() => {
    const from = last.current;
    last.current = pathname;
    const traversed = poppedTo.current === pathname;
    poppedTo.current = null;
    if (from === pathname || traversed) return;
    if (from === DISCOVER_PATH || pathname === DISCOVER_PATH) return;
    if (window.location.hash) return;
    if (window.scrollY !== 0) window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}
