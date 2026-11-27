"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Heart } from "lucide-react";
import { GLASS, Horizon, Stars } from "@/components/first-open-sky";
import StreakMoon from "@/components/streak-moon";
import { FULL_MOON_DAYS } from "@/lib/streak";

/**
 * What a new tester is shown before Home: three pages on the night sky the
 * welcome has, a label, a title and one line each (Nov 27 2026). The streak,
 * with the welcome's own moon now filling as theirs; Discover, as a passage
 * card; Circles, as the leaderboard it is.
 *
 * How it got here. Nov 22 2026, the owner's order of emphasis: the streak,
 * "something new … an explanation"; Discover, "one functionality other apps
 * don't have"; and adding from a link, shown as coming. Follow along came
 * fourth on Nov 23. Before the app went out wide (Nov 25, B of
 * `mockups/tour`) Circles came in, since a circle is how Layl travels, and
 * "Paste a link" came out: a page about something nobody can use was the
 * weakest in it. Then, Nov 26-27: "make it as consistent as it is, across
 * the app … we could definitely revamp like the entire thing". The welcome
 * was the night sky and every page after it flat black with a small picture
 * floating over two paragraphs; now the sky and sea stay put from the
 * welcome on and only what is in them changes, the words are one line as
 * everywhere else in the app, and follow-along is said by Discover's page,
 * whose card shows it.
 *
 * The motion is the point of it ("make the animation like super seamless,
 * super duper clean … that's the main part"). The pages are one strip that
 * follows the finger and glides to rest; the back arrow, the dots, the
 * button, the stars and the sea never move; every title sits at the same
 * height; and each picture runs off the frame clock and ends where it began,
 * so none of them is ever seen to restart.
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
    <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col pt-[calc(1.5rem+env(safe-area-inset-top))]">
      {/* The sea, where sign-in and the welcome have it, and the page's own
          dark under it. Neither moves as the pages turn: only what is in
          the sky and the words on the water do. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 bg-bg" style={{ height: SEA_FLOOR }} />
      <Stars className="absolute inset-x-0 top-0 h-[62%] w-full" />
      <Horizon className="absolute inset-x-0" style={{ bottom: SEA_FLOOR }} />

      <div className="relative flex items-center justify-between px-5">
        <StepBack onBack={back} />
        <button type="button" onClick={onDone} className="-mr-3 h-12 px-3 text-sm font-semibold text-muted">
          Skip
        </button>
      </div>

      <div
        className="relative flex flex-1 touch-pan-y overflow-hidden"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div ref={strip} className="tour-strip flex w-full" style={{ transform: stripAt(page) }}>
          {PAGES.map(({ picture: Picture, label, title, line }, i) => (
            <section
              key={title}
              aria-hidden={i !== page || undefined}
              inert={i !== page}
              className="flex w-full shrink-0 flex-col"
            >
              {/* In the sky: everything a picture draws stays above the
                  waterline, which is SEA_RISE up from the words. */}
              <div className="flex min-h-[300px] flex-1 flex-col items-center justify-end" style={{ paddingBottom: SEA_RISE }}>
                <Picture active={i === page} />
              </div>
              {/* On the water, centred, as the welcome's words are. One
                  height for every page, so each title sits where the last did. */}
              <div className="px-7 text-center" style={{ height: WORDS }}>
                <p className="text-[12px] font-bold tracking-[0.22em] text-accent uppercase">{label}</p>
                <h1 className="mt-2.5 text-[34px] leading-[1.05] font-black tracking-[-0.03em]">{title}</h1>
                <p className="mx-auto mt-3 max-w-[300px] text-[16px] leading-snug text-[#c0c9d3]">{line}</p>
              </div>
            </section>
          ))}
        </div>
      </div>

      <div className="relative px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]" style={{ height: `calc(${FOOT}px + env(safe-area-inset-bottom))` }}>
        <div aria-hidden className="mb-4 flex justify-center gap-1.5 pt-2">
          {PAGES.map((p, i) => (
            <span
              key={p.title}
              className={`h-1.5 rounded-full transition-all duration-300 ease-out ${i === page ? "w-5 bg-accent" : "w-1.5 bg-white/20"}`}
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
 * The tour's fixed heights, bottom up: the dots and button, the words, and
 * how far the sea shows above the words. From them, where the sea's own dark
 * begins (SEA_FLOOR, from the screen's bottom) — the sea is drawn with its
 * foot there and the words sit on its fade, as the welcome's do.
 */
const FOOT = 108;
const WORDS = 138;
const SEA_RISE = 78;
const SEA_FLOOR = `calc(${FOOT + WORDS - 34}px + env(safe-area-inset-bottom))`;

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

/**
 * Three pages, a label, a title and one line each (Nov 26 2026). There were
 * four, with two paragraphs apiece; the app asks for labels and not
 * sentences everywhere else, and follow-along had a page to say what
 * Discover's page shows anyway — the ayah lit as it is recited.
 */
const PAGES: { picture: Picture; label: string; title: string; line: string }[] = [
  { picture: StreakPicture, label: "Streak", title: "5 minutes a day", line: "Each day fills the moon. Full at 14." },
  { picture: DiscoverPicture, label: "Discover", title: "Find your reciters", line: "Swipe through passages, each ayah lit as it's recited." },
  { picture: CirclesPicture, label: "Circles", title: "Listen together", line: "A daily leaderboard with the friends you invite." },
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
    // The welcome's moon, now yours: it hangs just over the water and its
    // light lies on the sea as far as it is full.
    <div className="relative flex flex-col items-center">
      <p className="mb-9 text-[13px] font-semibold tracking-[0.04em] tabular-nums" style={{ opacity: active ? words : 0 }}>
        Day {day} <span className="text-muted">of {FULL_MOON_DAYS}</span>
      </p>
      <span className="relative mb-7" style={{ width: size, height: size }}>
        <TourBeads size={size} lit={(i) => (t < MOON_FULL ? i < Math.round(days) : i >= waned * FULL_MOON_DAYS)} newest={filling ? Math.round(days) - 1 : -1} />
        <span className="block" style={{ transform: `scale(${swell})` }}>
          <StreakMoon fraction={fraction} size={size} glow={glow} waning={t >= MOON_FULL} smooth dark="#12233a" />
        </span>
      </span>
      <svg aria-hidden viewBox="0 0 120 44" className="absolute left-1/2 w-[120px] -translate-x-1/2" style={{ top: "100%", marginTop: 14, opacity: fraction * 0.6 }}>
        <g fill="#e8eef7">
          <rect x="18" y="2" width="84" height="2.6" rx="1.3" />
          <rect x="30" y="12" width="26" height="2.8" rx="1.4" />
          <rect x="64" y="12" width="28" height="2.8" rx="1.4" />
          <rect x="34" y="23" width="50" height="3" rx="1.5" />
          <rect x="44" y="35" width="34" height="3.2" rx="1.6" />
        </g>
      </svg>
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
 * A circle as a leaderboard, said plainly: a ranked list, today's minutes on
 * each row, and you climbing it as you listen. It was the circle's own sky
 * for a day (members as stars rising toward the moon, as the real board
 * draws them), and the owner asked for it to be "easier to understand …
 * there's some type of leaderboard" (Nov 27 2026): a sky of named dots has
 * to be explained, and a numbered list does not. The stars' colours stay —
 * the leader gold, you green.
 *
 * The day plays out in a few seconds: everyone's minutes come up, you start
 * late and pass two of them, it holds, and at midnight they all go back to
 * nothing, which is where the next day starts. Rows move by transform to
 * the place their rank gives them.
 */
const BOARD = [
  { name: "Abdullah", letter: "ع", minutes: 42, from: 0.0, to: 0.7 },
  { name: "Yusuf", letter: "ي", minutes: 26, from: 0.05, to: 0.6 },
  { name: "Musa", letter: "م", minutes: 19, from: 0.0, to: 0.5 },
  { name: "You", letter: "", minutes: 31, from: 0.42, to: 1, me: true },
];
const BOARD_TOP = 45;
const ROW_PX = 52;
const DAY_BEGINS = 400;
const DAY_RISEN = 4300;
const DAY_ENDS = 6100;
const DAY_SET = 7000;
const DAY_LOOP = 7600;

function CirclesPicture({ active }: { active: boolean }) {
  const t = useLoop(active, DAY_LOOP, DAY_RISEN);
  const day = span(t, DAY_BEGINS, DAY_RISEN);
  const gone = easeInOut(span(t, DAY_ENDS, DAY_SET));
  const rows = BOARD.map((m, i) => ({ ...m, i, at: m.minutes * easeOut(span(day, m.from, m.to)) * (1 - gone) }));
  // Ranked by minutes; equal (all nothing, at the day's start) keeps the list's order.
  const ranked = [...rows].sort((x, y) => y.at - x.at || x.i - y.i);
  const lead = ranked[0].at >= 1 ? ranked[0].name : null;
  return (
    <div className={`mb-2 w-[300px] px-3.5 pt-3.5 pb-2 ${GLASS}`}>
      <div className="flex items-baseline justify-between px-1.5 pb-2">
        <span className="text-[15px] font-bold tracking-[-0.01em]">Family</span>
        <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">Today</span>
      </div>
      <ol className="relative" style={{ height: ROW_PX * BOARD.length }}>
        {rows.map((m) => {
          const rank = ranked.findIndex((r) => r.name === m.name);
          const first = m.name === lead;
          const tone = m.me ? "var(--color-accent)" : first ? "var(--color-gold)" : "#c0c9d3";
          return (
            <li
              key={m.name}
              className="tour-row absolute inset-x-0 top-0 flex items-center gap-3 rounded-2xl px-1.5"
              style={{
                height: ROW_PX,
                transform: `translateY(${rank * ROW_PX}px)`,
                background: m.me ? "rgba(52, 211, 153, 0.1)" : "transparent",
                zIndex: m.me ? 1 : 0,
              }}
            >
              <span className="w-4 text-center text-[14px] font-bold tabular-nums transition-colors duration-500" style={{ color: first ? "var(--color-gold)" : "var(--color-muted)" }}>
                {rank + 1}
              </span>
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-full border font-arabic text-[15px] leading-none font-bold transition-colors duration-500"
                style={{ color: tone, borderColor: tone, background: "rgba(255,255,255,0.04)" }}
              >
                {m.me ? <span className="size-2 rounded-full bg-accent" /> : m.letter}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-[14px] leading-none font-semibold ${m.me ? "text-accent" : ""}`}>{m.name}</span>
                <span className="mt-2 block h-[3px] rounded-full bg-white/10">
                  <span className="block h-full rounded-full transition-colors duration-500" style={{ width: `${(m.at / BOARD_TOP) * 100}%`, background: tone }} />
                </span>
              </span>
              <span className="w-12 text-right text-[14px] font-semibold tabular-nums">
                {Math.round(m.at)}
                <span className="ml-0.5 text-[11px] font-normal text-muted">min</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * A few passages a feed would serve, ayah text from data/quran-uthmani.txt.
 * Each its own hue, as Discover's glow is the surah's own (`hueOf`).
 */
const TOUR_PASSAGES = [
  { hue: "160", ayah: "ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ", n: 2, surah: "Al-Fatihah", meaning: "All praise is for Allah, Lord of all worlds." },
  { hue: "265", ayah: "فَبِأَىِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ", n: 13, surah: "Ar-Rahman", meaning: "So which of the favours of your Lord would you deny?" },
  { hue: "35", ayah: "إِنَّ مَعَ ٱلْعُسْرِ يُسْرًا", n: 6, surah: "Ash-Sharh", meaning: "Indeed, with hardship comes ease." },
  { hue: "205", ayah: "قُلْ هُوَ ٱللَّهُ أَحَدٌ", n: 1, surah: "Al-Ikhlas", meaning: "Say, He is Allah, the One." },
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
    <div className={`relative mb-2 h-[300px] w-[224px] overflow-hidden shadow-2xl ${GLASS} !rounded-[28px]`}>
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

/**
 * One passage, set as follow-along is being redrawn (mockups/follow-along,
 * Nov 27 2026; the owner asked for the two to match): the ayah in Amiri with
 * its number in the mushaf's gold roundel, the meaning under it in the book
 * italic sign-in uses, the surah named in gold. Over the surah's own colour,
 * as Discover has it. The ayah is white while its card is the one playing
 * and faint otherwise, which is the lighting-up the page's line promises.
 */
function Card({
  hue,
  ayah,
  n,
  surah,
  meaning,
  top,
  playing = false,
}: {
  hue: string;
  ayah: string;
  n: number;
  surah: string;
  meaning: string;
  top: number;
  playing?: boolean;
}) {
  return (
    <div
      className="absolute inset-x-0 flex h-full flex-col px-4 pt-5 pb-4"
      style={{
        top: `${top}%`,
        background: `radial-gradient(120% 70% at 70% 8%, hsl(${hue} 55% 24%), transparent 72%), #0a1626`,
      }}
    >
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <p
          dir="rtl"
          lang="ar"
          className={`font-arabic text-[21px] leading-[1.9] text-balance transition-colors duration-700 ${playing ? "text-text" : "text-text/45"}`}
        >
          {ayah}
          {"\u00A0"}
          <span className="text-gold">{`۝${String(n).replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)))}`}</span>
        </p>
        <p className="mt-2.5 font-meaning text-[13.5px] leading-[1.4] text-[#c0c9d3] italic">{meaning}</p>
        <p className="mt-3 text-[9.5px] font-semibold tracking-[0.14em] text-gold uppercase">{surah}</p>
      </div>
      <div className="flex items-center justify-end">
        <Heart size={17} className="text-text" />
      </div>
      <span className="mt-3 block h-[3px] w-full rounded-full bg-white/20">
        <span className={`block h-full w-2/5 rounded-full bg-accent ${playing ? "tour-progress" : ""}`} />
      </span>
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

