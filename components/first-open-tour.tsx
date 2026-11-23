"use client";

import { useEffect, useState } from "react";
import { Heart, Link2, Sparkles } from "lucide-react";
import StreakMoon, { MoonBeads } from "@/components/streak-moon";
import { FULL_MOON_DAYS, moonFraction } from "@/lib/streak";

/**
 * The three things a new tester is shown before Home, a page each, in the
 * owner's order of emphasis (Nov 22 2026): the streak, "something new … an
 * explanation", so it is told how it works rather than named; Discover, "one
 * functionality other apps don't have"; and adding a recitation from a link,
 * which is coming, shown as coming ("a hammer emoji"), so a tester knows
 * what to expect of the round after this one.
 *
 * Each page leads with a picture of the thing itself — the streak's own moon
 * filling, a passage card being swiped, a link turning into a surah — and two
 * short lines under it. Next and a dot per page; Skip goes straight on.
 */
export default function FirstOpenTour({ onDone }: { onDone: () => void }) {
  const [page, setPage] = useState(0);
  const last = page === PAGES.length - 1;
  const { picture: Picture, badge, title, lines } = PAGES[page];

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))]">
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        <button type="button" onClick={onDone} className="-mr-3 h-12 px-3 text-sm font-semibold text-muted">
          Skip
        </button>
      </div>

      {/* Keyed by page, so each picture starts its own motion from the top. */}
      <div key={page} className="tour-in flex flex-1 flex-col">
        <div className="flex min-h-[290px] flex-1 items-center justify-center py-4">
          <Picture />
        </div>
        {badge}
        <h1 className="mt-2 text-[32px] leading-[1.05] font-black tracking-[-0.03em]">{title}</h1>
        <div className="mt-3 space-y-2 text-[16px] leading-snug text-muted">
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      </div>

      <div className="mt-6 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div aria-hidden className="mb-4 flex justify-center gap-1.5">
          {PAGES.map((p, i) => (
            <span
              key={p.title}
              className={`h-1.5 rounded-full transition-all ${i === page ? "w-5 bg-accent" : "w-1.5 bg-border"}`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => (last ? onDone() : setPage(page + 1))}
          className="h-14 w-full rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98]"
        >
          {last ? "Continue" : "Next"}
        </button>
      </div>
    </div>
  );
}

const PAGES: { picture: () => React.ReactNode; badge?: React.ReactNode; title: string; lines: string[] }[] = [
  {
    picture: StreakPicture,
    title: "Build a streak",
    lines: [
      "Listen 5 minutes a day and the day counts. Each one fills the moon a little more, full at 14 days.",
      "Miss a day? One grace day a week keeps it going.",
    ],
  },
  {
    picture: DiscoverPicture,
    title: "Discover",
    lines: [
      "A minute or two from every reciter, the ayat on screen as they're recited.",
      "Swipe up for the next. Tap the heart to keep one.",
    ],
  },
  {
    picture: AddPicture,
    badge: (
      <span className="w-fit rounded-full bg-surface-2 px-3 py-1 text-[13px] font-semibold text-text">
        <span aria-hidden>🔨 </span>Coming soon
      </span>
    ),
    title: "Add any recitation",
    lines: [
      "Paste a link from YouTube, Instagram or TikTok. Layl listens, works out which surah and ayat it is, and files it for you.",
      "Until then, ask for a reciter from the top right of Home.",
    ],
  },
];

/** The streak's own moon and beads, filling to the eighth day while you watch. */
function StreakPicture() {
  const target = 8;
  const [days, setDays] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = window.setTimeout(() => setDays(target), 0);
      return () => window.clearTimeout(t);
    }
    let d = 0;
    const timer = window.setInterval(() => {
      d += 1;
      setDays(d);
      if (d >= target) window.clearInterval(timer);
    }, 170);
    return () => window.clearInterval(timer);
  }, []);
  const size = 150;
  return (
    <div className="flex flex-col items-center">
      <span className="relative" style={{ width: size, height: size }}>
        <MoonBeads days={days} size={size} still={days >= target} accent={days > 0} />
        <StreakMoon fraction={moonFraction(days)} size={size} />
      </span>
      <p className="mt-9 text-[15px] font-semibold tabular-nums">
        Day {days} <span className="text-muted">of {FULL_MOON_DAYS}</span>
      </p>
    </div>
  );
}

/** A passage card, the next one under it, lifting as a swipe does. */
function DiscoverPicture() {
  return (
    <div className="relative h-[280px] w-[190px] overflow-hidden rounded-[28px] border border-border bg-bg shadow-2xl">
      <div className="tour-swipe absolute inset-0">
        <Card hue="160" ayah="ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ" meaning="All praise is for Allah, Lord of all worlds" top={0} />
        <Card hue="265" ayah="فَبِأَىِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ" meaning="So which of the favours of your Lord would you deny?" top={100} />
      </div>
    </div>
  );
}

function Card({ hue, ayah, meaning, top }: { hue: string; ayah: string; meaning: string; top: number }) {
  return (
    <div
      className="absolute inset-x-0 flex h-full flex-col px-4 pt-6 pb-4"
      style={{
        top: `${top}%`,
        background: `radial-gradient(120% 70% at 70% 10%, hsl(${hue} 55% 22%), transparent 70%), var(--color-bg)`,
      }}
    >
      <div className="flex flex-1 flex-col justify-center">
        <p dir="rtl" lang="ar" className="text-center font-arabic text-[19px] leading-[1.9] text-text">
          {ayah}
        </p>
        <p className="mt-2 text-center text-[10px] leading-snug text-muted">{meaning}</p>
      </div>
      <div className="flex items-center gap-2">
        <span className="size-6 rounded-full bg-surface-2" />
        <span className="h-2 w-16 rounded-full bg-surface-2" />
        <Heart size={16} className="ml-auto text-text" />
      </div>
      <span className="mt-3 block h-[3px] w-full rounded-full bg-white/20">
        <span className="block h-full w-2/5 rounded-full bg-accent" />
      </span>
    </div>
  );
}

/** A link going in and a surah coming out. */
function AddPicture() {
  return (
    <div className="w-full max-w-[300px] space-y-3">
      <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5">
        <Link2 size={18} className="shrink-0 text-muted" />
        <span className="truncate font-mono text-[13px] text-muted">youtube.com/watch?v=…</span>
      </div>
      <div className="flex justify-center gap-2 text-[12px] font-semibold text-muted">
        <span className="rounded-full bg-surface-2 px-2.5 py-1">YouTube</span>
        <span className="rounded-full bg-surface-2 px-2.5 py-1">Instagram</span>
        <span className="rounded-full bg-surface-2 px-2.5 py-1">TikTok</span>
      </div>
      <div className="flex justify-center py-1">
        <Sparkles size={22} className="tour-pulse text-accent" />
      </div>
      <div className="flex items-center gap-3 rounded-2xl border border-accent/30 bg-accent/10 px-4 py-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 font-arabic text-lg text-accent">
          الكهف
        </span>
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold">Al-Kahf · 1–10</span>
          <span className="block text-[13px] text-muted">Found from the audio</span>
        </span>
      </div>
    </div>
  );
}
