"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** How often an open screen re-reads its data while it's on screen. */
const EVERY_MS = 30_000;

/**
 * Keeps a server-rendered screen current while it's open: re-reads every
 * thirty seconds while visible, and at once on coming back to the app. For
 * Hilal (app/(app)/account/insights), which the owner asked to "update in
 * real time". router.refresh() drops the client segment cache, which is why
 * refresh-on-open.tsx does it once per open app-wide; here it is one
 * owner-only screen, read rarely, and current is the whole point of it.
 */
export default function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(tick, EVERY_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router]);

  return (
    <span className="flex items-center gap-1.5 text-xs font-semibold text-accent">
      <span className="h-[7px] animate-pulse w-[7px] rounded-full bg-accent" aria-hidden />
      Live
    </span>
  );
}
