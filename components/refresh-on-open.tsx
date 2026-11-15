"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Pulls the current data in behind the first paint.
 *
 * The service worker hands back the last copy of a page immediately and
 * refetches it behind the paint (see public/sw.js), so on a cold open the HTML
 * the app hydrates from is one open out of date by construction. This is the
 * other half of that trade: the screen is up with no round trip, and the data
 * catches up a moment later *without* a skeleton, because `router.refresh()`
 * re-renders in place rather than through the loading boundary.
 *
 * Gated on `controller` rather than run unconditionally. A page is controlled
 * only once a worker has taken it over, which is exactly the case where the
 * document may have come out of that cache — on the very first load after
 * registration there is no controller yet, the document came off the network,
 * and refreshing it would be a second request for what is already current.
 *
 * Once, on mount, and deliberately not on navigation: a refresh drops the whole
 * client-side segment cache, which is the thing that makes tab switching
 * instant (see `staleTimes` in next.config.ts). Per navigation it would spend
 * exactly what it is here to protect.
 */
export default function RefreshOnOpen() {
  const router = useRouter();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (!navigator.serviceWorker.controller) return;
    router.refresh();
  }, [router]);

  return null;
}
