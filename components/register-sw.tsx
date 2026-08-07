"use client";

import { useEffect } from "react";

export default function RegisterSW() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Registering in dev churns the cache on every rebuild for no benefit.
    if (process.env.NODE_ENV !== "production") return;

    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Installability is a nice-to-have; a failure here shouldn't surface.
    });
  }, []);

  return null;
}
