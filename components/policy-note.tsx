"use client";

import { useEffect } from "react";
import { useToast } from "@/components/toast-provider";
import { markToldOfPolicy, toldOfPolicy } from "@/lib/usage-client";

/** After the screen has settled, and never over a sheet (components/profile-notice.tsx). */
const AFTER_MS = 2500;

/**
 * Says once, on each phone, that the privacy policy has changed: a friend's
 * On repeat reads last month too (Jan 1 2027, lib/on-repeat.ts), the zone
 * a streak's day goes by (Dec 29 2026, lib/day-zone.ts), a circle's
 * juz (Dec 21 2026, lib/circle-juz.ts), and before it that what broke
 * is now kept when a page fails (lib/page-error.ts). The policy promises this
 * before a change takes effect, and that phone keeps nothing more until it
 * has been shown. The owner's pick, Dec 21 2026: the usual toast, not a sheet.
 */
export default function PolicyNote() {
  const toast = useToast();
  useEffect(() => {
    if (toldOfPolicy()) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.querySelector('[role="dialog"]')) return;
      window.clearInterval(timer);
      toast("Privacy policy updated");
      markToldOfPolicy();
    }, AFTER_MS);
    return () => window.clearInterval(timer);
  }, [toast]);
  return null;
}
