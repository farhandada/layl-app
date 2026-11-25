"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Heart } from "lucide-react";
import { SkyDust, STAR_FILL, STAR_GLOW } from "@/components/circle-board";
import StreakMoon, { MoonBeads } from "@/components/streak-moon";
import { FULL_MOON_DAYS, moonFraction } from "@/lib/streak";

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
  const last = page === PAGES.length - 1;
  const { picture: Picture, title, lines } = PAGES[page];
  const back = page > 0 ? () => setPage(page - 1) : onBack;
  const next = () => (last ? onDone() : setPage(page + 1));

  // A sideways swipe turns the page, as onboarding does everywhere; the
  // owner found no way back at all (Nov 23 2026). Only a clearly sideways
  // move counts, so a slightly crooked tap is still a tap. Leftward past the
  // last page does nothing: going on to the picture stays a button press.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const from = swipe.current;
    swipe.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 && !last) setPage(page + 1);
    else if (dx > 0) back?.();
  };

  return (
    <div
      className="mx-auto flex w-full max-w-md flex-1 touch-pan-y flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))]"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (swipe.current = null)}
    >
      <div className="flex items-center justify-between">
        <StepBack onBack={back} />
        <button type="button" onClick={onDone} className="-mr-3 h-12 px-3 text-sm font-semibold text-muted">
          Skip
        </button>
      </div>

      {/* Keyed by page, so each picture starts its own motion from the top. */}
      <div key={page} className="tour-in flex flex-1 flex-col">
        <div className="flex min-h-[290px] flex-1 items-center justify-center py-4">
          <Picture />
        </div>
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
          onClick={next}
          className="h-14 w-full rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98]"
        >
          {last ? "Continue" : "Next"}
        </button>
      </div>
    </div>
  );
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

const PAGES: { picture: () => React.ReactNode; title: string; lines: string[] }[] = [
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
 * The streak's own moon and beads, filling to full while you watch, over and
 * over. It filled to day 8 once and stopped until Nov 23 2026; the owner
 * read a page that goes still after two seconds as having too little on it.
 * Now: a bead a beat to fourteen, the full moon glows and breathes, fades,
 * and it starts again from a new moon.
 */
const BEAD_MS = 170;
const FULL_HOLD_MS = 1800;
const FADE_MS = 400;

function StreakPicture() {
  const [days, setDays] = useState(0);
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = window.setTimeout(() => setDays(8), 0);
      return () => window.clearTimeout(t);
    }
    let timer = 0;
    let d = 0;
    const step = () => {
      d += 1;
      setDays(d);
      if (d < FULL_MOON_DAYS) {
        timer = window.setTimeout(step, BEAD_MS);
        return;
      }
      timer = window.setTimeout(() => {
        setFaded(true);
        timer = window.setTimeout(() => {
          d = 0;
          setDays(0);
          setFaded(false);
          timer = window.setTimeout(step, FADE_MS + 200);
        }, FADE_MS);
      }, FULL_HOLD_MS);
    };
    timer = window.setTimeout(step, BEAD_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const size = 150;
  const full = days >= FULL_MOON_DAYS;
  return (
    <div
      className="flex flex-col items-center transition-opacity ease-out"
      style={{ opacity: faded ? 0 : 1, transitionDuration: `${FADE_MS}ms` }}
    >
      <span className="relative" style={{ width: size, height: size }}>
        <MoonBeads days={days} size={size} still={full} accent={days > 0} />
        <span className={`block ${full ? "tour-moon-full" : ""}`}>
          <StreakMoon fraction={moonFraction(days)} size={size} glow={full ? 1 : 0} />
        </span>
      </span>
      <p className="mt-9 text-[15px] font-semibold tabular-nums">
        Day {days} <span className="text-muted">of {FULL_MOON_DAYS}</span>
      </p>
    </div>
  );
}

/**
 * A circle's board as it is (components/circle-board.tsx): the night sky,
 * each member a star rising toward the moon with today's minutes, the leader
 * gold, you green, the day's goal a dashed line. Here the day plays out in
 * three seconds — everyone climbs from the water, you cross the goal — holds,
 * fades, and goes again. Names are placed beside each star by hand, clear of
 * the moon and the goal's label; on the real board `labelPlaces` does that.
 */
const CIRCLE_MEMBERS = [
  { name: "Abdullah", minutes: 42, x: 34 },
  { name: "Yusuf", minutes: 26, x: 10 },
  { name: "Musa", minutes: 19, x: 62 },
  { name: "You", minutes: 9, x: 46, me: true },
];
const CIRCLE_TOP_MINUTES = 45;
const CIRCLE_GOAL = 5;
const SKY_PX = 280;
const SKY_WATER = 34;
const SKY_TOP = 40;
const RISE_MS = 2800;
const RISE_TICK = 50;

function CirclesPicture() {
  const [p, setP] = useState(0);
  const [faded, setFaded] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = window.setTimeout(() => setP(1), 0);
      return () => window.clearTimeout(t);
    }
    let timer = 0;
    let at = 0;
    const tick = () => {
      at = Math.min(at + RISE_TICK, RISE_MS);
      setP(at / RISE_MS);
      if (at < RISE_MS) {
        timer = window.setTimeout(tick, RISE_TICK);
        return;
      }
      timer = window.setTimeout(() => {
        setFaded(true);
        timer = window.setTimeout(() => {
          at = 0;
          setP(0);
          setFaded(false);
          timer = window.setTimeout(tick, FADE_MS + 200);
        }, FADE_MS);
      }, FULL_HOLD_MS);
    };
    timer = window.setTimeout(tick, 400);
    return () => window.clearTimeout(timer);
  }, []);
  // Quick at first and settling, as a day's listening isn't linear either.
  const eased = 1 - Math.pow(1 - p, 3);
  const floor = SKY_PX - SKY_WATER;
  // Square-root scale, as the board's `skyPlaces`: a few minutes still lift
  // a star clear of the water.
  const yOf = (min: number) => floor - Math.sqrt(min / CIRCLE_TOP_MINUTES) * (floor - SKY_TOP);
  const now = CIRCLE_MEMBERS.map((m) => ({ ...m, min: Math.round(m.minutes * eased) }));
  const top = Math.max(...now.map((m) => m.min));
  return (
    <div
      className="relative w-[230px] overflow-hidden rounded-[28px] border border-border shadow-2xl transition-opacity ease-out"
      style={{
        height: SKY_PX,
        background: "linear-gradient(#060b19, #0b1630 70%, #0e1d3a)",
        opacity: faded ? 0 : 1,
        transitionDuration: `${FADE_MS}ms`,
      }}
    >
      <SkyDust />
      <span className="absolute top-4 right-4">
        <StreakMoon fraction={1} size={46} glow={0.6} />
      </span>
      <span className="absolute inset-x-0 border-t border-dashed border-accent/60" style={{ top: yOf(CIRCLE_GOAL) }}>
        <span className="absolute -top-4 left-3 text-[8px] font-bold tracking-[0.08em] text-accent">5 MIN GOAL</span>
      </span>
      {now.map((m) => {
        const kind = m.me ? "me" : m.min === 0 ? "dark" : m.min === top ? "lead" : "lit";
        const size = kind === "lead" ? 9 : 7;
        return (
          <span
            key={m.name}
            className="absolute flex items-center gap-1.5"
            style={{ left: `${m.x}%`, top: yOf(m.min) - size / 2 }}
          >
            <span
              className="block shrink-0 rounded-full"
              style={{ width: size, height: size, background: STAR_FILL[kind], boxShadow: STAR_GLOW[kind] }}
            />
            <span className="text-[10px] font-bold whitespace-nowrap">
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

function DiscoverPicture() {
  const [pos, setPos] = useState(0);
  const [dir, setDir] = useState(1);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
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
  }, []);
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
const FOLLOW_TOTAL_MS = FOLLOW_LINES.reduce((t, l) => t + l.ms, 0);

/**
 * Follow-along as it is: the ayat right-aligned, the one being recited lit in
 * the accent and held in the middle, the rest dimmed, the list moving up under
 * it. Lit at once and dimmed with a fade, as `components/follow-along.tsx`
 * does. Round again after the last ayah, from the Basmala.
 */
function FollowPicture() {
  const [lit, setLit] = useState(-1);
  const [round, setRound] = useState(0);
  useEffect(() => {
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
        setLit(-1);
        setRound((r) => r + 1);
        timer = window.setTimeout(next, 700);
        return;
      }
      setLit(i);
      timer = window.setTimeout(next, FOLLOW_LINES[i].ms);
    };
    timer = window.setTimeout(next, 500);
    return () => window.clearTimeout(timer);
  }, []);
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
            transition: "transform 500ms cubic-bezier(0.22, 0.8, 0.2, 1)",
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
            className="tour-follow-progress block h-full rounded-full bg-accent"
            style={{ animationDuration: `${FOLLOW_TOTAL_MS + 500}ms` }}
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

