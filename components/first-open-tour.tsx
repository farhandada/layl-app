"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Heart } from "lucide-react";
import { SkyDust, STAR_FILL, STAR_GLOW } from "@/components/circle-board";
import StreakMoon from "@/components/streak-moon";
import { FULL_MOON_DAYS } from "@/lib/streak";

/**
 * What a new tester is shown before Home, a page each, in the owner's order
 * of emphasis (Nov 22 2026): the streak, "something new … an
 * explanation", so it is told how it works rather than named; Discover, "one
 * functionality other apps don't have"; and adding a recitation from a link,
 * which is coming, shown as coming (a hammer, the owner's idea), so a tester knows
 * what to expect of the round after this one. Follow along came fourth on
 * Nov 23 2026, at the owner's ask, with the ayat lighting as they're recited.
 *
 * Before the app went out wide (Nov 25 2026, option B of `mockups/tour`, "u
 * pick"): Circles came in third, since a circle is how Layl travels — one
 * tester sends its link to friends — and on Home it sits under the streak
 * where nobody new would look. "Paste a link" came out: a page about
 * something nobody can use yet was the weakest in the tour, and the Add tab
 * already says Available soon. Setting the phone up (Home Screen, reminder)
 * is first-open's last step, not a page here.
 *
 * Each page leads with a picture of the thing itself — the streak's own moon
 * filling, a passage card being swiped, a link turning into a surah — and two
 * short lines under it. Next and a dot per page; Skip goes straight on.
 *
 * The motion is the point of it (the owner, Nov 26 2026, keeping the pages
 * as they were: "make the animation like super seamless, super duper clean
 * … that's the main part"). So the pages are one strip that follows the
 * finger and glides to rest, where each used to be swapped in with a fade;
 * the back arrow, the dots and the button never move; every title sits at
 * the same height, so nothing jumps as the strip passes; and each picture
 * runs off the frame clock and ends where it began, so none of them is ever
 * seen to restart.
 */
export default function FirstOpenTour({
  onDone,
  onBack,
  startAtEnd = false,
}: {
  onDone: () => void;
  /** Back from the first page; none when there is nothing before it. */
  onBack?: () => void;
  /** Coming back from the step after: open on the last page. */
  startAtEnd?: boolean;
}) {
  const [page, setPage] = useState(startAtEnd ? PAGES.length - 1 : 0);
  const lastPage = PAGES.length - 1;
  const last = page === lastPage;
  const back = page > 0 ? () => setPage(page - 1) : onBack;
  const next = () => (last ? onDone() : setPage(page + 1));

  // The strip is moved by hand while a finger is on it: written straight to
  // the element, never through React, so nothing renders between the finger
  // and the movement (Discover's lesson). Letting go hands it back to the
  // CSS transition, which glides it to the page it is nearest.
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; at: number; dx: number; locked: boolean } | null>(null);
  const place = (i: number, dx: number, held: boolean) => {
    const el = strip.current;
    if (!el) return;
    el.style.transition = held ? "none" : "";
    el.style.transform = dx === 0 ? stripAt(i) : `translateX(calc(${-i * 100}% + ${dx}px))`;
  };
  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0, locked: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    let dx = e.clientX - d.x;
    if (!d.locked) {
      const dy = e.clientY - d.y;
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // Only a clearly sideways move is a swipe; anything else is left alone.
      if (Math.abs(dx) < Math.abs(dy) * 1.2) {
        drag.current = null;
        return;
      }
      d.locked = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    // Past either end the strip gives a little and no more.
    if ((dx > 0 && page === 0) || (dx < 0 && last)) dx *= 0.28;
    d.dx = dx;
    place(page, dx, true);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.locked) return;
    const width = e.currentTarget.clientWidth || 1;
    const speed = d.dx / Math.max(1, e.timeStamp - d.at);
    const far = Math.abs(d.dx) > width * 0.22 || (Math.abs(speed) > 0.45 && Math.abs(d.dx) > 24);
    let to = page;
    if (far && d.dx < 0 && !last) to = page + 1;
    else if (far && d.dx > 0 && page > 0) to = page - 1;
    place(to, 0, false);
    if (to !== page) setPage(to);
    // Pulled back from the first page: to what came before the tour.
    else if (page === 0 && d.dx > 60) onBack?.();
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col pt-[calc(1.5rem+env(safe-area-inset-top))]">
      <div className="flex items-center justify-between px-5">
        <StepBack onBack={back} />
        <button type="button" onClick={onDone} className="-mr-3 h-12 px-3 text-sm font-semibold text-muted">
          Skip
        </button>
      </div>

      <div
        className="flex flex-1 touch-pan-y overflow-hidden"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div ref={strip} className="tour-strip flex w-full" style={{ transform: stripAt(page) }}>
          {PAGES.map(({ picture: Picture, title, lines }, i) => (
            <section
              key={title}
              aria-hidden={i !== page || undefined}
              inert={i !== page}
              className="flex w-full shrink-0 flex-col px-5"
            >
              <div className="flex min-h-[290px] flex-1 items-center justify-center py-4">
                <Picture active={i === page} />
              </div>
              {/* One height for every page's words (the longest is two lines
                  twice), so each title sits where the last one did. */}
              <div className="min-h-[154px]">
                <h1 className="text-[32px] leading-[1.05] font-black tracking-[-0.03em]">{title}</h1>
                <div className="mt-3 space-y-2 text-[16px] leading-snug text-muted">
                  {lines.map((l) => (
                    <p key={l}>{l}</p>
                  ))}
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>

      <div className="mt-6 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div aria-hidden className="mb-4 flex justify-center gap-1.5">
          {PAGES.map((p, i) => (
            <span
              key={p.title}
              className={`h-1.5 rounded-full transition-all duration-300 ease-out ${i === page ? "w-5 bg-accent" : "w-1.5 bg-border"}`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={next}
          className="h-14 w-full rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98]"
        >
          {last ? "Continue" : "Next"}
        </button>
      </div>
    </div>
  );
}

/** Where the strip rests for a page. One spelling, React's and the drag's. */
function stripAt(page: number): string {
  return `translateX(${-page * 100}%)`;
}

/**
 * The top-left of a first-open step: Back where there is somewhere to go
 * back to, the wordmark where there isn't. In the wordmark's place rather
 * than beside it, so nothing shifts as the pages turn.
 */
export function StepBack({ onBack }: { onBack?: () => void }) {
  if (!onBack) return <p className="flex h-12 items-center text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>;
  return (
    <button
      type="button"
      onClick={onBack}
      aria-label="Back"
      className="-ml-3 flex h-12 w-12 items-center justify-center text-text transition active:scale-95"
    >
      <ChevronLeft size={26} />
    </button>
  );
}

type Picture = (props: { active: boolean }) => React.ReactNode;

const PAGES: { picture: Picture; title: string; lines: string[] }[] = [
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
    picture: CirclesPicture,
    title: "Listen together",
    lines: [
      "Start a circle and send its link. Each day, see who has listened most.",
      "Only people with the link can join.",
    ],
  },
  {
    picture: FollowPicture,
    title: "Follow along",
    lines: [
      "The ayat light up as they're recited.",
      "Tap an ayah to hear it from there.",
    ],
  },
];

/**
 * How far into its loop a picture is, in ms, read off the frame clock while
 * its page is the one on screen; 0 while it isn't, so a page slid into view
 * starts from the top. The pictures were stepped by timers until Nov 26 2026
 * — the moon a fourteenth at a time, the circle's stars twenty times a
 * second — and each step showed. For anyone who asks for less motion it
 * holds at `still`, the one frame worth showing.
 */
function useLoop(active: boolean, total: number, still: number): number {
  const [t, setT] = useState(0);
  const rewind = useRef(0);
  useEffect(() => {
    if (!active) return;
    window.clearTimeout(rewind.current);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let began = 0;
    const tick = (now: number) => {
      if (calm) {
        setT(still);
        return;
      }
      if (!began) began = now;
      setT((now - began) % total);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      // Held as it was while its page slides away, and put back to the
      // start once it is out of sight: reset at once, a half-full moon was
      // seen to empty on its way off the screen.
      rewind.current = window.setTimeout(() => setT(0), OFFSTAGE_MS);
    };
  }, [active, total, still]);
  return t;
}

/** The strip's glide (.tour-strip) and a little over: when a page left is out of sight. */
const OFFSTAGE_MS = 520;

/** 0 before `from`, 1 after `to`, straight between. */
function span(t: number, from: number, to: number): number {
  return Math.max(0, Math.min(1, (t - from) / (to - from)));
}
const easeInOut = (p: number) => p * p * (3 - 2 * p);
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);

/**
 * The streak's own moon and beads through one whole moon, over and over: it
 * fills in a single sweep to day fourteen, glows full, and then empties the
 * way a real one does — the dark coming in from the same side the light did
 * — to a new moon, which is where it began. That is also what the streak
 * itself does on day fifteen (lib/streak.ts). It used to fill a bead at a
 * time, hold, fade out whole and start again; the fade was the seam.
 */
const MOON_FILL = 3800;
const MOON_FULL = 5700;
const MOON_EMPTY = 6900;
const MOON_LOOP = 7500;

function StreakPicture({ active }: { active: boolean }) {
  // Still: a moon partway there, which says more than an empty or a full one.
  const t = useLoop(active, MOON_LOOP, MOON_FILL * 0.62);
  const size = 150;
  const filling = t < MOON_FILL;
  const waned = easeInOut(span(t, MOON_FULL, MOON_EMPTY));
  const days = filling ? easeInOut(t / MOON_FILL) * FULL_MOON_DAYS : FULL_MOON_DAYS;
  const fraction = t < MOON_FULL ? days / FULL_MOON_DAYS : 1 - waned;
  // The halo comes up as the moon fills its last sliver, breathes once while
  // it is full, and goes down with the light.
  const fullFor = span(t, MOON_FILL, MOON_FULL);
  const glow = (easeOut(span(t, MOON_FILL - 300, MOON_FILL + 600)) * (0.85 + 0.15 * Math.sin(fullFor * Math.PI))) * (1 - waned);
  const swell = 1 + 0.045 * Math.sin(fullFor * Math.PI) * (t < MOON_FULL ? 1 : 0);
  const day = Math.max(1, Math.min(FULL_MOON_DAYS, Math.round(days)));
  const words = Math.min(span(t, 0, 350), 1 - span(t, MOON_FULL, MOON_FULL + 500));
  return (
    <div className="flex flex-col items-center">
      <span className="relative" style={{ width: size, height: size }}>
        <TourBeads size={size} lit={(i) => (t < MOON_FULL ? i < Math.round(days) : i >= waned * FULL_MOON_DAYS)} newest={filling ? Math.round(days) - 1 : -1} />
        <span className="block" style={{ transform: `scale(${swell})` }}>
          <StreakMoon fraction={fraction} size={size} glow={glow} waning={t >= MOON_FULL} smooth />
        </span>
      </span>
      <p className="mt-9 text-[15px] font-semibold tabular-nums" style={{ opacity: active ? words : 0 }}>
        Day {day} <span className="text-muted">of {FULL_MOON_DAYS}</span>
      </p>
    </div>
  );
}

/**
 * The fourteen beads round the tour's moon: `MoonBeads`' places and colours,
 * but each one eases to its colour, where the streak's own pop in on the day.
 */
function TourBeads({ size, lit, newest }: { size: number; lit: (i: number) => boolean; newest: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      className="absolute"
      style={{ width: size * 1.36, height: size * 1.36, left: -size * 0.18, top: -size * 0.18 }}
    >
      {Array.from({ length: FULL_MOON_DAYS }, (_, i) => {
        const a = (-90 + (i * 360) / FULL_MOON_DAYS) * (Math.PI / 180);
        const on = lit(i);
        return (
          <circle
            key={i}
            cx={50 + 47 * Math.cos(a)}
            cy={50 + 47 * Math.sin(a)}
            r={2.3}
            className="tour-bead"
            style={{
              fill: i === newest && on ? "#34d399" : on ? "#d1fae5" : "#24323f",
              transform: i === newest && on ? "scale(1.3)" : "scale(1)",
            }}
          />
        );
      })}
    </svg>
  );
}

/**
 * A circle's board as it is (components/circle-board.tsx): the night sky,
 * each member a star rising toward the moon with today's minutes, the leader
 * gold, you green, the day's goal a dashed line. Here the day plays out in
 * three seconds — everyone climbs from the water, you cross the goal — holds,
 * and then the stars set again, as the board does at midnight, which is
 * where the next day starts from. Names are placed beside each star by hand,
 * clear of the moon and the goal's label; on the real board `labelPlaces`
 * does that.
 */
const CIRCLE_MEMBERS = [
  { name: "Abdullah", minutes: 42, x: 34 },
  { name: "Yusuf", minutes: 26, x: 10 },
  { name: "Musa", minutes: 19, x: 54 },
  { name: "You", minutes: 9, x: 46, me: true },
];
const CIRCLE_TOP_MINUTES = 45;
const CIRCLE_GOAL = 5;
const SKY_PX = 280;
const SKY_WATER = 34;
const SKY_TOP = 40;
const DAY_BEGINS = 350;
const DAY_RISEN = 3200;
const DAY_ENDS = 4900;
const DAY_SET = 6100;
const DAY_LOOP = 6500;

function CirclesPicture({ active }: { active: boolean }) {
  const t = useLoop(active, DAY_LOOP, DAY_RISEN);
  // Quick at first and settling, as a day's listening isn't linear either.
  const risen = easeOut(span(t, DAY_BEGINS, DAY_RISEN)) * (1 - easeInOut(span(t, DAY_ENDS, DAY_SET)));
  const floor = SKY_PX - SKY_WATER;
  // Square-root scale, as the board's `skyPlaces`: a few minutes still lift
  // a star clear of the water.
  const yOf = (min: number) => floor - Math.sqrt(min / CIRCLE_TOP_MINUTES) * (floor - SKY_TOP);
  const now = CIRCLE_MEMBERS.map((m) => ({ ...m, at: m.minutes * risen, min: Math.round(m.minutes * risen) }));
  const top = Math.max(...now.map((m) => m.min));
  return (
    <div
      className="relative w-[230px] overflow-hidden rounded-[28px] border border-border shadow-2xl"
      style={{ height: SKY_PX, background: "linear-gradient(#060b19, #0b1630 70%, #0e1d3a)" }}
    >
      <SkyDust />
      <span className="absolute top-4 right-4">
        <StreakMoon fraction={1} size={46} glow={0.6} />
      </span>
      <span className="absolute inset-x-0 border-t border-dashed border-accent/60" style={{ top: yOf(CIRCLE_GOAL) }}>
        {/* At the right, the one stretch of the line no name rises through. */}
        <span className="absolute -top-4 right-2.5 text-[8px] font-bold tracking-[0.08em] text-accent">5 MIN GOAL</span>
      </span>
      {now.map((m) => {
        const kind = m.me ? "me" : m.min === 0 ? "dark" : m.min === top ? "lead" : "lit";
        const lead = kind === "lead";
        return (
          <span
            key={m.name}
            className="absolute top-0 flex items-center gap-1.5 will-change-transform"
            // Moved by transform from where it is in minutes, not in whole
            // ones: by `top` and the rounded count it climbed in steps.
            style={{ left: `${m.x}%`, transform: `translateY(${yOf(m.at) - 7.5}px)` }}
          >
            <span
              className="block size-[9px] shrink-0 rounded-full transition-[background-color,box-shadow,scale] duration-500"
              style={{ background: STAR_FILL[kind], boxShadow: STAR_GLOW[kind], scale: lead ? 1 : 0.78 }}
            />
            {/* Names come in once the stars have left the water: down there
                all four sit on one line and the names ran through each other. */}
            <span className="text-[10px] font-bold whitespace-nowrap" style={{ opacity: span(risen, 0.1, 0.28) }}>
              {m.name} <span className="font-normal text-[#aeb8c8] tabular-nums">{m.min}m</span>
            </span>
          </span>
        );
      })}
      <span
        className="absolute inset-x-0 bottom-0 border-t border-[#1c2c50]"
        style={{ height: SKY_WATER, background: "linear-gradient(#0d2040, #080d13)" }}
      />
    </div>
  );
}

/**
 * A few passages a feed would serve, ayah text from data/quran-uthmani.txt.
 * Each its own hue, as Discover's glow is the surah's own (`hueOf`).
 */
const TOUR_PASSAGES = [
  { hue: "160", ayah: "ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ", meaning: "All praise is for Allah, Lord of all worlds" },
  { hue: "265", ayah: "فَبِأَىِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ", meaning: "So which of the favours of your Lord would you deny?" },
  { hue: "35", ayah: "إِنَّ مَعَ ٱلْعُسْرِ يُسْرًا", meaning: "Indeed, with hardship comes ease" },
  { hue: "205", ayah: "قُلْ هُوَ ٱللَّهُ أَحَدٌ", meaning: "Say, He is Allah, the One" },
];

/**
 * Three swipes on, then one back, as someone would scroll a feed (the owner,
 * Nov 23 2026: "2 or 3 scrolls down and then scroll up … to showcase this is
 * real"). It was one card lifting and dropping back on a CSS loop. The
 * position only ever counts on — a cycle is +3 −1 — and the cards are drawn
 * from the list by position, so it never jumps back to the first to loop.
 */
const SWIPES = [1, 1, 1, -1];
const HOLD_MS = 1500;
const GLIDE_MS = 480;

function DiscoverPicture({ active }: { active: boolean }) {
  const [pos, setPos] = useState(0);
  const [dir, setDir] = useState(1);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let p = 0;
    let n = 0;
    const timer = window.setInterval(() => {
      const d = SWIPES[n % SWIPES.length];
      n += 1;
      p += d;
      setDir(d);
      setPos(p);
      setTurn(n);
    }, HOLD_MS + GLIDE_MS);
    return () => window.clearInterval(timer);
  }, [active]);
  const mod = (i: number) => ((i % TOUR_PASSAGES.length) + TOUR_PASSAGES.length) % TOUR_PASSAGES.length;
  return (
    <div className="relative h-[280px] w-[190px] overflow-hidden rounded-[28px] border border-border bg-bg shadow-2xl">
      <div
        className="absolute inset-0"
        style={{
          transform: `translateY(${-pos * 100}%)`,
          transition: `transform ${GLIDE_MS}ms cubic-bezier(0.22, 0.8, 0.2, 1)`,
        }}
      >
        {[pos - 1, pos, pos + 1].map((i) => (
          <Card key={i} {...TOUR_PASSAGES[mod(i)]} top={i * 100} playing={i === pos} />
        ))}
      </div>
      {turn > 0 && (
        <span
          key={turn}
          aria-hidden
          className={`pointer-events-none absolute left-1/2 size-9 rounded-full bg-white/25 ring-1 ring-white/40 ${dir > 0 ? "tour-finger-up" : "tour-finger-down"}`}
        />
      )}
    </div>
  );
}

function Card({
  hue,
  ayah,
  meaning,
  top,
  playing = false,
}: {
  hue: string;
  ayah: string;
  meaning: string;
  top: number;
  playing?: boolean;
}) {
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
        <span className={`block h-full w-2/5 rounded-full bg-accent ${playing ? "tour-progress" : ""}`} />
      </span>
    </div>
  );
}

/**
 * Al-Ikhlas from data/quran-uthmani.txt, the Basmala its own line with no
 * number as follow-along draws it (ayah 0), and roughly how long each takes
 * a reciter, so the light keeps a recitation's pace rather than a metronome's.
 */
const FOLLOW_LINES = [
  { n: 0, text: "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ", ms: 1700 },
  { n: 1, text: "قُلْ هُوَ ٱللَّهُ أَحَدٌ", ms: 1300 },
  { n: 2, text: "ٱللَّهُ ٱلصَّمَدُ", ms: 1000 },
  { n: 3, text: "لَمْ يَلِدْ وَلَمْ يُولَدْ", ms: 1300 },
  { n: 4, text: "وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ", ms: 1700 },
];
const FOLLOW_LINE_PX = 46;
const FOLLOW_AWAY_MS = 320;
const FOLLOW_TOTAL_MS = FOLLOW_LINES.reduce((t, l) => t + l.ms, 0);

/**
 * Follow-along as it is: the ayat right-aligned, the one being recited lit in
 * the accent and held in the middle, the rest dimmed, the list moving up under
 * it. Lit at once and dimmed with a fade, as `components/follow-along.tsx`
 * does. Round again after the last ayah, from the Basmala.
 */
function FollowPicture({ active }: { active: boolean }) {
  const [lit, setLit] = useState(-1);
  const [round, setRound] = useState(0);
  // Between rounds the list is taken away, put back at the Basmala and
  // brought in again. It used to be run back up to the top in view, five
  // lines in half a second, which read as a glitch rather than a new start.
  const [away, setAway] = useState(false);
  const rewind = useRef(0);
  useEffect(() => {
    if (!active) return;
    window.clearTimeout(rewind.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = window.setTimeout(() => setLit(1), 0);
      return () => window.clearTimeout(t);
    }
    let timer = 0;
    let i = -1;
    const next = () => {
      i += 1;
      if (i >= FOLLOW_LINES.length) {
        i = -1;
        setAway(true);
        timer = window.setTimeout(() => {
          setLit(-1);
          setRound((r) => r + 1);
          setAway(false);
          timer = window.setTimeout(next, FOLLOW_AWAY_MS + 450);
        }, FOLLOW_AWAY_MS);
        return;
      }
      setLit(i);
      timer = window.setTimeout(next, FOLLOW_LINES[i].ms);
    };
    timer = window.setTimeout(next, 600);
    return () => {
      window.clearTimeout(timer);
      // Put back to the Basmala once the page is out of sight (see useLoop).
      rewind.current = window.setTimeout(() => {
        setLit(-1);
        setAway(false);
      }, OFFSTAGE_MS);
    };
  }, [active]);
  // The lit line sits in the middle of the window; before the first, the
  // Basmala waits there unlit.
  const centre = Math.max(lit, 0);
  return (
    <div className="relative flex h-[280px] w-[230px] flex-col overflow-hidden rounded-[28px] border border-border bg-bg shadow-2xl">
      <div className="relative flex-1 overflow-hidden">
        <ul
          className="absolute inset-x-0 px-5"
          style={{
            top: `calc(50% - ${FOLLOW_LINE_PX / 2}px)`,
            transform: `translateY(${-centre * FOLLOW_LINE_PX}px)`,
            opacity: away ? 0 : 1,
            // Put back at the top unseen: no glide while nothing is lit.
            transition: `opacity ${FOLLOW_AWAY_MS}ms ease${lit < 0 ? "" : ", transform 600ms cubic-bezier(0.22, 0.8, 0.2, 1)"}`,
          }}
        >
          {FOLLOW_LINES.map((l, i) => (
            <li
              key={l.n}
              dir="rtl"
              lang="ar"
              className={`flex items-center text-right ${i === lit ? "text-accent" : "text-muted/50 transition-colors duration-300"}`}
              style={{ height: FOLLOW_LINE_PX }}
            >
              <span className="font-arabic text-[17px] leading-none whitespace-nowrap">{l.text}</span>
              {l.n > 0 && (
                <span className={`ms-2 text-[10px] ${i === lit ? "text-accent/70" : "text-muted/40"}`}>{l.n}</span>
              )}
            </li>
          ))}
        </ul>
        <span className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-linear-to-b from-bg to-transparent" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-bg to-transparent" />
      </div>
      <div className="px-5 pb-4">
        <span className="block h-[3px] w-full overflow-hidden rounded-full bg-white/20">
          <span
            key={round}
            className={`block h-full rounded-full bg-accent transition-opacity ${lit >= 0 || active ? "tour-follow-progress" : "w-0"}`}
            style={{ animationDuration: `${FOLLOW_TOTAL_MS + 600}ms`, opacity: away ? 0 : 1, transitionDuration: `${FOLLOW_AWAY_MS}ms` }}
          />
        </span>
        <div className="mt-3 flex items-center justify-center">
          <span className="flex size-9 items-center justify-center rounded-full bg-text text-bg">
            <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
              <rect x="2" y="1.5" width="3" height="9" rx="1" />
              <rect x="7" y="1.5" width="3" height="9" rx="1" />
            </svg>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Heights of the waveform's bars, a recitation's rise and fall. */
export const BARS = [18, 30, 46, 26, 58, 40, 22, 50, 64, 34, 20, 44, 56, 30, 16, 38, 60, 48, 24, 36, 52, 28, 14, 42, 62, 32, 20, 46, 26, 12];

/** A link, its sound being swept as it is heard, and the surah it turns out to be. */
export function AddPicture() {
  return (
    <div className="flex flex-col items-center gap-7">
      <p className="font-mono text-[13px] text-muted">instagram.com/reel/…</p>
      <div aria-hidden className="relative overflow-hidden px-1.5">
        <div className="flex h-[72px] items-center gap-[3px]">
          {BARS.map((h, i) => (
            <span key={i} className="w-1 rounded-full bg-[#2a3644]" style={{ height: h }} />
          ))}
        </div>
        <span className="tour-scan absolute inset-y-0 w-[30%] bg-linear-to-r from-transparent via-accent/20 to-transparent" />
      </div>
      {/* Two beats: which surah, then which ayat — the second is the part
          a title almost never says (the owner, Nov 23 2026: "it gets the
          Aya as well"). */}
      <div className="flex flex-col items-center gap-1">
        <span className="tour-reveal flex flex-col items-center gap-1">
          <span dir="rtl" lang="ar" className="font-arabic text-[44px] leading-[1.3]">
            الإسراء
          </span>
          <span className="text-[15px] font-semibold">Al-Isra</span>
        </span>
        <span className="tour-reveal-late mt-1 rounded-full bg-accent/12 px-3 py-1 text-[13px] font-semibold text-accent">
          Ayat 1–14
        </span>
      </div>
    </div>
  );
}

