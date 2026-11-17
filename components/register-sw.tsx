"use client";

import { useEffect } from "react";

export default function RegisterSW() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Registering in dev churns the cache on every rebuild for no benefit.
    //
    // And a worker already there is unregistered, not merely left alone. A
    // production build run on this machine (`pnpm start`, to watch a deploy)
    // leaves its worker controlling localhost, and the dev server then runs
    // under it: in Nov 2026 Home on localhost reloaded itself every ~100ms in
    // both the browser pane and the Simulator's Safari, and the cause was only
    // found by reading the registrations. It takes effect from the next load.
    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((r) => r.unregister()))
        .catch(() => {});
      return;
    }

    // The build id rides along in the query string so each deploy registers a
    // different script URL. That is what makes the browser install a fresh
    // worker, which is what lets it drop the previous build's cache — the file
    // itself is byte-identical between deploys, so nothing else would.
    const version = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

    navigator.serviceWorker.register(`/sw.js?v=${version}`).catch(() => {
      // Installability is a nice-to-have; a failure here shouldn't surface.
    });
  }, []);

  return null;
}
