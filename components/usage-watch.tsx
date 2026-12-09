"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { isStandalone } from "@/lib/install-prompt";
import { isUsageEvent, screenEvent } from "@/lib/usage-events";
import { countUsage, sendUsage } from "@/lib/usage-client";

/**
 * Counts, for everyone at once, which screens are opened, how the app was
 * opened, how fast the first screen loaded, page errors, and taps on any
 * control marked `data-usage="<event>"` (lib/usage-events.ts lists them;
 * an unlisted name is dropped). Sends the tally as the app is hidden.
 */
export default function UsageWatch() {
  const pathname = usePathname();

  useEffect(() => {
    const screen = screenEvent(pathname);
    if (screen) countUsage(screen);
  }, [pathname]);

  useEffect(() => {
    countUsage(isStandalone() ? "open:app" : "open:browser");

    const measureLoad = () => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const ms = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : null;
      if (ms === null) return;
      countUsage(ms < 1000 ? "load:fast" : ms < 3000 ? "load:ok" : "load:slow");
    };
    if (document.readyState === "complete") setTimeout(measureLoad, 0);
    else window.addEventListener("load", () => setTimeout(measureLoad, 0), { once: true });

    // At most five a page load, so one error repeating in a loop reads as one problem.
    let errors = 0;
    const onError = () => {
      if (errors++ < 5) countUsage("error:page");
    };
    const onTap = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.("[data-usage]");
      const name = el?.getAttribute("data-usage");
      if (isUsageEvent(name)) countUsage(name);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") sendUsage();
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onError);
    document.addEventListener("click", onTap, { capture: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", sendUsage);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onError);
      document.removeEventListener("click", onTap, { capture: true });
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", sendUsage);
    };
  }, []);

  return null;
}
