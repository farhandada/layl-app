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
      onClick={(e) => {
        // Once only: the animation's end and the timeout below both call
        // this, and going back twice lands two screens away.
        let left = false;
        const leave = () => {
          if (left) return;
          left = true;
          if (window.history.length > 1) router.back();
          else router.push(fallback);
        };
        // The page slides off to the right before the one behind it shows,
        // the way a pushed screen is popped everywhere else on the phone. A
        // page that simply blinked into another read as a jump, not a step
        // back. The navigation waits for the slide rather than racing it:
        // the screen being returned to is usually already held on the phone,
        // so it would otherwise replace this one a frame into the animation.
        const page = e.currentTarget.closest<HTMLElement>("[data-page]");
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!page || still) return leave();
        page.classList.add("page-pop");
        page.addEventListener("animationend", leave, { once: true });
        // If the animation never reports — a backgrounded tab — still go.
        window.setTimeout(leave, 400);
      }}
      aria-label="Back"
      className="-ml-3 mb-1 flex h-12 w-12 items-center justify-center rounded-full text-text transition hover:bg-surface-2/60 md:hidden"
    >
      <ChevronLeft size={26} />
    </button>
  );
}
