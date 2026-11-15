"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

/**
 * The way back out of a detail page, top left, where Spotify puts it.
 *
 * Needed rather than nice: this app is opened from the Home Screen, where
 * there is no browser chrome and so no back button at all. Until this existed
 * the only way off a reciter's page was the tab bar, which takes you to a
 * *tab* — not back to the search results or the list you came from.
 *
 * `router.back()` rather than a link to a fixed place, because where you came
 * from is the point: the same reciter is reached from Home, Search, the
 * Reciters list and a track's menu. `fallback` covers the one case history
 * can't — the page was opened cold, from a link or a restored tab, and there
 * is nothing behind it. One entry is this page itself.
 *
 * Laid out as a 48px target pulled left by its own padding, so the chevron
 * sits on the page's text margin while the touch area stays full size.
 */
export default function BackButton({ fallback }: { fallback: string }) {
  const router = useRouter();

  return (
    <button
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push(fallback);
      }}
      aria-label="Back"
      className="-ml-3 mb-1 flex h-12 w-12 items-center justify-center rounded-full text-text transition hover:bg-surface-2/60 md:hidden"
    >
      <ChevronLeft size={26} />
    </button>
  );
}
