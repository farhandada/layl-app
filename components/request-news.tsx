"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import BottomSheet from "@/components/bottom-sheet";
import ReciterAvatar from "@/components/reciter-avatar";
import { NewsCard, SkyBand } from "@/components/circle-news";
import { requestNewsSeenKey } from "@/lib/request-news";

export type RequestNewsReciter = { id: string; name: string; honorific: string; photoUrl: string | null; count: number };

/**
 * Once, over Home: a reciter this tester asked for is on Layl (the owner's
 * pick 1 of mockups/request-fulfilled, Dec 15 2026; lib/request-news.ts says
 * who). His picture rises out of the night and its green ring comes in round
 * it. Only the fact: "is here" and how many surahs, no "you asked" (the
 * owner's words). The way on is a card like Home's circle row (the owner's
 * pick 3, Dec 15): a green pill with "Not now" under it read as AI, and a
 * plain sheet row was turned down too. The sheet's drag and dim close it.
 *
 * Waits for Home to settle and never covers another dialog or #streak.
 */
const AFTER_MS = 900;

export default function RequestNews({ reciter }: { reciter: RequestNewsReciter }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const closeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const key = requestNewsSeenKey(reciter.id);
    const timer = window.setTimeout(() => {
      let seen = true;
      try {
        seen = localStorage.getItem(key) !== null;
      } catch {}
      if (seen || location.hash || document.querySelector('[role="dialog"]')) return;
      try {
        localStorage.setItem(key, "1");
      } catch {}
      setOpen(true);
    }, AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [reciter.id]);

  if (!open) return null;
  return (
    <BottomSheet title={`${reciter.name} is here`} header={<span />} closeRef={closeRef} onClose={() => setOpen(false)}>
      <div className="px-6 text-center">
        <Rising reciter={reciter} />
        <h2 className="mt-3 text-[26px] font-bold leading-tight tracking-tight">{reciter.name} is here</h2>
        <p className="mt-1.5 text-[15px] text-muted">
          {reciter.count} {reciter.count === 1 ? "surah" : "surahs"}
        </p>
      </div>
      <div className="px-5 pt-5 pb-1">
        <NewsCard
          picture={<ReciterAvatar name={reciter.name} src={reciter.photoUrl} className="size-10 shrink-0 rounded-full" />}
          title={reciter.name}
          line={`${reciter.honorific} · ${reciter.count} ${reciter.count === 1 ? "surah" : "surahs"}`}
          onClick={() => {
            closeRef.current?.();
            router.push(`/reciter/${reciter.id}`);
          }}
        />
      </div>
      <div className="h-3" />
    </BottomSheet>
  );
}

/** The picture comes up out of the night, then the ring settles round it. */
function Rising({ reciter }: { reciter: RequestNewsReciter }) {
  const band = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = band.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ease = "cubic-bezier(0.32, 0.72, 0, 1)";
    el.querySelector("[data-pic]")?.animate(
      [
        { opacity: 0, transform: "translateY(36px) scale(0.92)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 700, delay: 240, easing: ease, fill: "backwards" },
    );
    el.querySelector("[data-ring]")?.animate(
      [
        { opacity: 0, transform: "scale(1.12)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 600, delay: 720, easing: ease, fill: "backwards" },
    );
  }, []);

  return (
    <SkyBand ref={band}>
      <span data-pic className="relative block">
        <ReciterAvatar name={reciter.name} src={reciter.photoUrl} priority className="block size-[100px] rounded-[22px]" />
        <span
          data-ring
          className="absolute -inset-[5px] rounded-[27px] shadow-[0_0_0_2px_var(--color-accent),0_0_40px_rgba(52,211,153,0.25)]"
        />
      </span>
    </SkyBand>
  );
}
