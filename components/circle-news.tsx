"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { AccountPicture } from "@/components/account-avatar";
import { useNewCircle } from "@/components/circle-sheets";
import { CIRCLE_NEWS_SEEN_KEY } from "@/lib/circle-news";
import type { CircleSummary } from "@/lib/circles";

/**
 * Once, over Home: a friend can join Layl from your circle's link
 * (lib/circle-news.ts says who is told). The circle row's own drawing, your
 * picture and the empty seats beside it, made big: the row a listener
 * already knows is where friends come in. One action: invite to the circle
 * you are in, or start one.
 *
 * Waits for Home to settle, and stays away while the streak's moon (#streak)
 * or anything else is up: it is the least urgent thing on the screen.
 */
const AFTER_MS = 900;

export default function CircleNews({ circles }: { circles: CircleSummary[] }) {
  const [open, setOpen] = useState(false);
  const { ask, sheet } = useNewCircle();
  const router = useRouter();
  const closeRef = useRef<(() => void) | null>(null);
  const circle = circles[0];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      let seen = true;
      try {
        seen = localStorage.getItem(CIRCLE_NEWS_SEEN_KEY) !== null;
      } catch {}
      if (seen || location.hash || document.querySelector('[role="dialog"]')) return;
      try {
        localStorage.setItem(CIRCLE_NEWS_SEEN_KEY, "1");
      } catch {}
      setOpen(true);
    }, AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  function go() {
    closeRef.current?.();
    if (circle) router.push(`/circles/${circle.id}?invite=1`);
    // After the sheet has gone, so one sheet follows the other.
    else window.setTimeout(ask, 320);
  }

  return (
    <>
      {open && (
        <BottomSheet title="Bring your friends" header={<span />} closeRef={closeRef} onClose={() => setOpen(false)}>
          <div className="px-6 pb-4 text-center">
            <Seats />
            <h2 className="mt-3 text-[26px] font-bold leading-tight tracking-tight">Bring your friends</h2>
            <p className="mx-auto mt-2 max-w-[19rem] text-[15px] leading-snug text-muted">
              {circle
                ? `Send the ${circle.name} link. Whoever opens it joins Layl and your circle.`
                : "Start a circle and send its link. Whoever opens it joins Layl and your circle."}
            </p>
          </div>
          {/* A card like Home's circle row (the owner's pick 3, Dec 15
              2026): a green pill with "Not now" under it read as AI, and a
              plain sheet row was turned down too. Drag or dim closes it. */}
          <div className="px-5 pb-1">
            <NewsCard
              picture={<AccountPicture size={40} />}
              title={circle ? circle.name : "Start a circle"}
              line={circle ? "Invite friends" : "Or join one with a code"}
              onClick={go}
            />
          </div>
          <div className="h-3" />
        </BottomSheet>
      )}
      {sheet}
    </>
  );
}

/** Where the stars sit, in % of the band, and how bright: kept off the seats' row. */
const SKY: [number, number, number][] = [
  [8, 14, 0.7], [17, 34, 0.4], [26, 10, 0.5], [38, 22, 0.35], [61, 12, 0.6], [70, 30, 0.4],
  [83, 16, 0.75], [92, 36, 0.45], [12, 76, 0.3], [88, 72, 0.35], [47, 8, 0.3], [54, 86, 0.25],
];

/**
 * You in the middle, ringed in the app's green, and empty seats out to
 * either side, the nearest with the row's plus. They come in from you, one
 * after another, as the sheet rises.
 */
function Seats() {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seats = row.current?.querySelectorAll<HTMLElement>("[data-seat]");
    if (!seats || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    seats.forEach((seat) => {
      const step = Number(seat.dataset.seat);
      seat.animate(
        [
          { opacity: 0, transform: `translateX(${-Math.sign(step) * 18}px) scale(0.8)` },
          { opacity: 1, transform: "none" },
        ],
        { duration: 520, delay: 260 + Math.abs(step) * 110, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "backwards" },
      );
    });
  }, []);

  const seat = (step: number, size: number, plus = false) => (
    <span
      key={step}
      data-seat={step}
      className="flex shrink-0 items-center justify-center rounded-full border-[length:1.5px] border-dashed border-[color:#3a4a5c] bg-[#0e1822] text-muted ring-[3px] ring-[#0d1a26]"
      style={{ width: size, height: size, margin: "0 -6px", borderStyle: plus ? "solid" : undefined }}
    >
      {plus && <Plus size={size * 0.4} strokeWidth={2.2} />}
    </span>
  );

  return (
    <SkyBand ref={row}>
      {seat(-2, 40)}
      {seat(-1, 52)}
      <span className="relative z-10 mx-[-6px] rounded-full ring-[3px] ring-[#0d1a26]">
        <span className="block rounded-full p-[3px] ring-2 ring-accent">
          <AccountPicture size={68} />
        </span>
      </span>
      {seat(1, 52, true)}
      {seat(2, 40)}
    </SkyBand>
  );
}

/**
 * The streak's night (NIGHT_SKY's colours) across the top of a sheet: a glow
 * in the middle, a few stars, run off into the sheet so it has no edge of
 * its own. Also the reciter-is-here message's (components/request-news.tsx).
 */
export function SkyBand({ ref, children }: { ref?: React.Ref<HTMLDivElement>; children: React.ReactNode }) {
  return (
    <div
      ref={ref}
      aria-hidden
      className="relative -mx-6 -mt-4 flex h-[168px] items-center justify-center overflow-hidden bg-[radial-gradient(60%_70%_at_50%_52%,#123048_0%,rgba(16,40,59,0.5)_45%,rgba(15,22,30,0)_100%),linear-gradient(#0f161e,#09111a_45%,#0f161e)]"
    >
      {SKY.map(([x, y, o], i) => (
        <span
          key={i}
          className="streak-star absolute h-0.5 w-0.5 rounded-full bg-white"
          style={{ left: `${x}%`, top: `${y}%`, opacity: o, animationDelay: `${(i % 7) * 0.2}s` }}
        />
      ))}
      {children}
    </div>
  );
}

/**
 * The way on in a one-time sheet: drawn like Home's circle row (a picture,
 * a bold name, a grey line, an arrow), so it reads as part of the app.
 */
export function NewsCard({
  picture,
  title,
  line,
  onClick,
}: {
  picture: React.ReactNode;
  title: string;
  line: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-16 w-full items-center gap-3 rounded-2xl border border-[#1c2b3a] bg-[#0e1822] px-3.5 text-left transition active:scale-[0.99]"
    >
      {picture}
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[15px] font-bold">{title}</span>
        <span className="block truncate text-[12px] text-muted">{line}</span>
      </span>
      <ChevronRight size={20} className="shrink-0 text-muted" />
    </button>
  );
}
