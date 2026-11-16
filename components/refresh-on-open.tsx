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
const REFRESHED_AT = "layl:refreshed-at";

export default function RefreshOnOpen() {
  const router = useRouter();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (!navigator.serviceWorker.controller) return;
    if (!navigator.onLine) return;

    // Asked first whether the server answers at all, and only then refreshed.
    // A router.refresh() that fails makes Next fall back to a full page load;
    // offline, that load is served from the worker's cache, which mounts this
    // again, which refreshes again — measured in the browser with the server
    // stopped, the page never lived past 20ms and drew nothing. navigator.onLine
    // alone doesn't cover it: a phone on Wi-Fi with no internet, or a server
    // mid-deploy, reports online and still fails.
    //
    // And at most once a minute per tab, as a backstop: if anything else ever
    // turns a refresh into a reload, this caps it at one instead of forever.
    try {
      const last = Number(sessionStorage.getItem(REFRESHED_AT) ?? 0);
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(REFRESHED_AT, String(Date.now()));
    } catch {
      // No sessionStorage (private mode): the reachability check still guards.
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    fetch("/manifest.webmanifest", { cache: "no-store", signal: controller.signal })
      .then((res) => {
        if (res.ok) router.refresh();
      })
      .catch(() => {
        // Unreachable: keep the saved screen, which is the point of having it.
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [router]);

  return null;
}
