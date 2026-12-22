"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { downloadsReady, keepOfflineScreens } from "@/lib/downloads";
// Type only: the enum's value is the string "full", and Next doesn't export
// it from a public path, so nothing from its internals ships in the bundle.
import type { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";

/** A full prefetch: the page itself, not only its loading skeleton. */
const FULL = "full" as PrefetchKind;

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

/**
 * Tabs whose screen is fetched once the app has opened, so their first tap
 * draws from the phone. Measured on the live site, Nov 27 2026: a tab not
 * yet opened took 400ms to its content (Library 401, Search 408) against
 * 25ms for one already held. Home is where the app opens and Discover's feed
 * is drawn by the layout (components/discover-host.tsx), so these two are
 * the whole list. A reciter or a surah isn't here: which one is a guess, and
 * PrefetchLink starts those on the finger landing.
 */
const WARM_TABS = ["/search", "/library"];

/**
 * After the first screen has had the network to itself, and after the
 * refresh below if there is one: a refresh empties the router's cache,
 * which would throw away anything fetched before it.
 */
const WARM_AFTER_MS = 1500;

function saveData(): boolean {
  return Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
}

export default function RefreshOnOpen() {
  const router = useRouter();

  useEffect(() => {
    let warmTimer = 0;
    const warmSoon = () => {
      void downloadsReady().then(keepOfflineScreens);
      if (saveData()) return;
      window.clearTimeout(warmTimer);
      warmTimer = window.setTimeout(() => {
        for (const href of WARM_TABS) {
          if (window.location.pathname !== href) router.prefetch(href, { kind: FULL });
        }
      }, WARM_AFTER_MS);
    };
    const stop = () => window.clearTimeout(warmTimer);

    if (!("serviceWorker" in navigator) || !navigator.serviceWorker.controller || !navigator.onLine) {
      warmSoon();
      return stop;
    }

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
      if (Date.now() - last < 60_000) {
        warmSoon();
        return stop;
      }
      sessionStorage.setItem(REFRESHED_AT, String(Date.now()));
    } catch {
      // No sessionStorage (private mode): the reachability check still guards.
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    fetch("/manifest.webmanifest", { cache: "no-store", signal: controller.signal })
      .then((res) => {
        if (res.ok) {
          router.refresh();
          warmSoon();
        }
      })
      .catch(() => {
        // Unreachable: keep the saved screen, which is the point of having it.
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
      stop();
    };
  }, [router]);

  return null;
}
