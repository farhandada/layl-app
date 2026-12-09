"use client";

import { useEffect } from "react";

/**
 * Inside Instagram's browser, the invite page sends itself to Safari as it
 * opens (the owner, Dec 8 2026: "can we auto redirect to safari?"). iOS
 * opens an `x-safari-https:` address in Safari from an app's browser; where
 * it doesn't, nothing happens and the page's own Open in Safari button and
 * Continue here are still there. Tried once per tab, so coming back to
 * Instagram from Safari doesn't throw them straight out again.
 */
export default function OpenInSafari({ href }: { href: string }) {
  useEffect(() => {
    const key = `safari-tried:${href}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {}
    window.location.href = href;
  }, [href]);
  return null;
}
