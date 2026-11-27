"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import StreakMoon, { MoonBeads, MoonTally } from "@/components/streak-moon";
import StreakWeek from "@/components/streak-week";
import { useStreak } from "@/components/use-streak";
import { usePlayer } from "@/components/player-provider";
import { useAccountId, useRole } from "@/components/role-provider";
import { localDateKey } from "@/lib/local-date";
import { onPlayError, onStreakEarned } from "@/lib/streak-event";
import { useToast } from "@/components/toast-provider";
import { ReminderOffer } from "@/components/daily-reminder";
import { FULL_MOON_DAYS, isMilestone, moonDay, moonFraction } from "@/lib/streak";
import { trackDisplayTitle } from "@/lib/types";
import { glade, wavePath } from "@/lib/moon-water";
import { nowPlayingHeld } from "@/lib/now-playing";

/**
 * The moment the day's goal is met: the screen goes to the night sky, the
 * moon rises out of the water and grows its phase, and the count ticks over.
 * The recitation carries on underneath — the user chose a full screen, right
 * when it's earned, over a banner or waiting; nothing here touches playback.
 *
 * Earned with the phone locked, which is how most listening happens, it waits
 * and plays the next time the app is on screen that day, once. No sound (it
 * would talk over the recitation) and no vibration (a web app on iPhone
 * can't). Under Reduce Motion the moon is simply there.
 *
 * Replaces the "3-day streak!" toast, Nov 2026.
 */

const PENDING_BASE = "layl:streak-pending";
const SHOWN_BASE = "layl:streak-shown";

type Pending = { date: string; streakDays: number };

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private browsing: it still shows, it just can't remember it did */
  }
}

export default function StreakCelebration() {
  const [showing, setShowing] = useState<number | null>(null);
  // Per account, like the streak itself: one phone signed in as the owner
  // and later as a tester — or as two testers — must not have one's moment
  // hide the other's. The owner keeps the "admin" key it was stored under.
  const role = useRole();
  const accountId = useAccountId();
  const who = role === "admin" ? "admin" : accountId;
  const toast = useToast();
  // Lives here because this sits inside the toast provider and the player
  // can't reach it: a recitation that wouldn't load used to fail silently.
  useEffect(
    () =>
      onPlayError((kind) =>
        toast(
          kind === "offline"
            ? "No signal, and that recitation isn't downloaded."
            : kind === "stopped"
              ? "Couldn't play these recitations — stopped. Check your connection."
              : "Couldn't play that recitation — moved on to the next.",
        ),
      ),
    [toast],
  );

  useEffect(() => {
    const PENDING_KEY = `${PENDING_BASE}:${who}`;
    const SHOWN_KEY = `${SHOWN_BASE}:${who}`;
    // Shown at most once a day, however many tabs or reloads.
    const show = (streakDays: number) => {
      const today = localDateKey();
      if (read<string>(SHOWN_KEY) === today) return;
      write(SHOWN_KEY, today);
      write(PENDING_KEY, null);
      setShowing(streakDays);
    };
    const showPending = () => {
      if (document.visibilityState !== "visible") return;
      const pending = read<Pending>(PENDING_KEY);
      if (!pending) return;
      if (pending.date === localDateKey()) show(pending.streakDays);
      else write(PENDING_KEY, null);
    };

    const stop = onStreakEarned(({ streakDays }) => {
      if (document.visibilityState === "visible") show(streakDays);
      else write(PENDING_KEY, { date: localDateKey(), streakDays } satisfies Pending);
    });
    // Through a microtask so no state is set in the effect body itself.
    queueMicrotask(showPending);
    // Development only: /?streak-demo=3 plays the moment for a 3-day streak,
    // so the animation can be watched in the iOS Simulator, where there's no
    // console to fire the event from. Production builds drop this branch.
    if (process.env.NODE_ENV === "development") {
      const demo = Number(new URLSearchParams(window.location.search).get("streak-demo"));
      if (demo > 0) queueMicrotask(() => setShowing(demo));
    }
    document.addEventListener("visibilitychange", showPending);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", showPending);
    };
  }, [who]);

  if (showing === null) return null;
  return createPortal(<Moment days={showing} onClose={() => setShowing(null)} />, document.body);
}

/**
 * The beats, in milliseconds from opening. The moon has risen by FILL_AT;
 * then today's slice lights and the moon bounces, the count rolls over a beat
 * later, and the week comes in with today's moon popping last.
 */
const FILL_AT = 1000;
const GROW_MS = 700;
const ROLL_AT = 1350;
const WEEK_AT = 1600;
/** How long today's slice stays lit in the accent before it settles. */
const HIGHLIGHT_HOLD_MS = 1500;
const HIGHLIGHT_FADE_MS = 900;

function Moment({ days, onClose }: { days: number; onClose: () => void }) {
  const { current, isPlaying } = usePlayer();
  // Earned on Discover, the sound is a passage and the player is whatever it
  // last held, paused: the line read "Al-Kahf · paused" over a passage that
  // was playing (seen in the Simulator, Nov 22 2026). The feed holds the
  // Now Playing tile exactly while its passage sounds, so that says which.
  const [clipSounding] = useState(nowPlayingHeld);
  const [view] = useStreak();
  // The first day of a new moon grows from nothing, not from yesterday's
  // full one.
  const from = moonDay(days) === 1 ? 0 : moonFraction(days - 1);
  const to = moonFraction(days);
  const reduce =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [fraction, setFraction] = useState(reduce ? to : from);
  const [highlight, setHighlight] = useState(reduce ? 0 : 1);
  const [beat, setBeat] = useState<"rise" | "fill" | "roll" | "week">(reduce ? "week" : "rise");
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (reduce) return;
    let raf = 0;
    const timers = [
      window.setTimeout(() => {
        setBeat("fill");
        let start = 0;
        const grow = (t: number) => {
          if (!start) start = t;
          const k = Math.min(1, (t - start) / GROW_MS);
          setFraction(from + (to - from) * (1 - Math.pow(1 - k, 3)));
          if (k < 1) raf = requestAnimationFrame(grow);
        };
        raf = requestAnimationFrame(grow);
      }, FILL_AT),
      window.setTimeout(() => setBeat("roll"), ROLL_AT),
      window.setTimeout(() => setBeat("week"), WEEK_AT),
      window.setTimeout(() => {
        let start = 0;
        const fade = (t: number) => {
          if (!start) start = t;
          const k = Math.min(1, (t - start) / HIGHLIGHT_FADE_MS);
          setHighlight(1 - k);
          if (k < 1) raf = requestAnimationFrame(fade);
        };
        raf = requestAnimationFrame(fade);
      }, FILL_AT + GROW_MS + HIGHLIGHT_HOLD_MS),
    ];
    return () => {
      timers.forEach(window.clearTimeout);
      cancelAnimationFrame(raf);
    };
  }, [reduce, from, to]);

  // Out with a fade rather than gone in a frame.
  const close = useCallback(() => {
    if (reduce) return onClose();
    setLeaving(true);
    window.setTimeout(onClose, 220);
  }, [reduce, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  const filled = beat !== "rise";
  const rolled = beat === "roll" || beat === "week";
  const big = isMilestone(days);
  const size = big ? 200 : 176;
  // A beat, not a caption. The number and the moon are the message; this is
  // only ever said on the days that are worth naming, and never explains.
  const toFull = FULL_MOON_DAYS - moonDay(days);
  const fullMoon = toFull === 0;
  // Counted by the server once today is met; until it answers, at least this one.
  const earned = fullMoon ? Math.max(1, view?.moons?.length ?? 0) : 0;
  const line =
    days === 1
      ? "Day one"
      : days === 7
        ? "One week"
        : fullMoon
          ? "Full moon"
          : days % 30 === 0
            ? days === 30
              ? "A whole month"
              : `${days / 30} months`
            : `Full moon in ${toFull} ${toFull === 1 ? "day" : "days"}`;

  // The week as it stood before today was earned, until the week's beat:
  // today's moon then pops in at its new phase.
  const week =
    view && beat !== "week"
      ? view.week.map((d, i) => (i === view.week.length - 1 ? { ...d, status: "today" as const } : d))
      : view?.week;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${days}-day streak`}
      className={`streak-moment fixed inset-0 z-[90] overflow-hidden bg-[radial-gradient(100%_60%_at_50%_34%,#10283b_0%,#070c12_70%)] text-text ${
        leaving ? "streak-leave" : ""
      }`}
    >
      <Stars />
      <div className="absolute inset-x-0 top-[11dvh] flex justify-center">
        <div className="streak-rise">
          <div className="relative" style={{ width: size, height: size }}>
            <MoonBeads days={moonDay(days)} filled={filled} size={size} />
            <div className={filled && !reduce ? "streak-bounce" : undefined}>
              <StreakMoon
                fraction={fraction}
                from={from}
                highlight={highlight}
                size={size}
                glow={big ? 1 : 0}
                dark="#0f1b24"
              />
            </div>
            {filled && !reduce && (
              <>
                {/* A ring of moonlight thrown off as the day lands: the
                    slice alone is a fourteenth of a crescent, too small to
                    be the moment by itself. */}
                <span aria-hidden className="streak-burst pointer-events-none absolute inset-[10%] rounded-full border-[3px] border-[#34d399]" />
                <span aria-hidden className="streak-burst pointer-events-none absolute inset-[10%] rounded-full border-2 border-[#d1fae5]" style={{ animationDelay: "120ms" }} />
                <Sparks size={size} />
              </>
            )}
          </div>
        </div>
      </div>
      {/* The water, in front of the moon so it rises out of it: two swells
          at the horizon with the moon's light broken across them, then the
          deep water the copy sits on. */}
      <div className="absolute inset-x-0 top-[44dvh] bottom-0 flex flex-col">
        <Sea />
        <div className="-mt-px flex-1 bg-[linear-gradient(#0a4d38_0,#073a2b_120px,#05261d_380px)]" />
      </div>

      {/* 50dvh, not 48: the number used to start where the light on the
          water did, and the reflection ran into the top of it. */}
      <div className="streak-copy absolute inset-x-0 top-[50dvh] px-6 text-center">
        <div className="relative mx-auto h-[84px] overflow-hidden" aria-live="polite">
          {!rolled ? (
            <p className="absolute inset-x-0 text-[84px] leading-none font-black tracking-[-0.05em] tabular-nums">
              {Math.max(0, days - 1)}
            </p>
          ) : (
            <>
              {!reduce && (
                <p aria-hidden className="streak-roll-out absolute inset-x-0 text-[84px] leading-none font-black tracking-[-0.05em] tabular-nums">
                  {Math.max(0, days - 1)}
                </p>
              )}
              <p className={`absolute inset-x-0 text-[84px] leading-none font-black tracking-[-0.05em] text-[#d1fae5] tabular-nums ${reduce ? "" : "streak-roll-in"}`}>
                {days}
              </p>
            </>
          )}
        </div>
        <p className="mt-1 text-xl font-bold">day streak</p>
        {line && (
          <p className="mt-1.5 flex items-center justify-center gap-2.5 text-sm text-[#d1fae5]/85">
            {line}
            {/* The moon just finished, going into the count: it lands with
                the week, after the number has rolled. */}
            {earned > 0 && (beat === "week" || reduce) && (
              <MoonTally count={earned} className={`text-[15px] text-text ${reduce ? "" : "streak-pop"}`} />
            )}
          </p>
        )}
        {/* Room kept for the week while it loads, so nothing jumps. */}
        <div className="mx-auto mt-5 h-[52px] max-w-sm">
          {week && (beat === "roll" || beat === "week" || reduce) && (
            <StreakWeek
              week={week}
              streakDays={beat === "week" ? days : Math.max(0, days - 1)}
              popToday={beat === "week" && !reduce}
              className="streak-week-in rounded-2xl bg-[#04201a]/70 px-2 py-2"
            />
          )}
        </div>
      </div>

      <div className="streak-late absolute inset-x-6 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-2.5">
        {/* Only on a screen tall enough to hold it clear of the week above.
            The gap between the two is half the screen's height less 380px:
            20px at 800, 42 at 844, and nothing at all at 760. Shorter phones
            still have it in Settings. */}
        <ReminderOffer className="hidden pb-1.5 [@media(min-height:800px)]:flex" />
        <button
          onClick={close}
          className="flex min-h-14 w-full items-center justify-center rounded-full bg-text text-base font-extrabold text-bg outline-none transition active:scale-[0.98]"
        >
          Keep listening
        </button>
        {/* Plain text, not a card: as a rounded box it looked like a second
            button, and a tap on it did nothing. */}
        {current && !clipSounding && (
          <p className="truncate text-center text-xs text-[#cfe9df]/80">
            {trackDisplayTitle(current)} · {isPlaying ? "still playing" : "paused"}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The horizon: the sign-in screen's sea (lib/moon-water.ts), cut to the strip
 * nearest the sky. Until Nov 2026 the light here was a funnel of evenly
 * spaced bars running into the count — read as an icon, and the owner said it
 * looked out of place. Broken strokes that shimmer one at a time are what
 * moonlight on moving water looks like, and what the sign-in screen already
 * draws, so the app has one sea.
 *
 * Kept to the top ~45 units (about 47px on a phone) so the count below has
 * clear water. The swells' fills meet the deep water's first colour at the
 * bottom edge, so there is no seam.
 */
const SEA_H = 60;
const SEA = [
  { top: 5, amp: 2.5, len: 130, phase: 0.4, from: "#0c6e50", to: "#0b6249", drift: 26 },
  { top: 27, amp: 4, len: 170, phase: 1.8, from: "#0b5c44", to: "#0a4d38", drift: 21 },
].map((w) => ({ ...w, d: wavePath(w.top, w.amp, w.len, w.phase, 390, SEA_H) }));
const SEA_LIGHT = [glade(2, 9, 25, 116, 76, 195), glade(3, 31, 46, 76, 40, 195)];

function Sea() {
  return (
    <svg viewBox={`0 0 390 ${SEA_H}`} className="block w-full shrink-0" aria-hidden>
      <defs>
        {SEA.map((w, i) => (
          <linearGradient key={i} id={`streak-sea-${i}`} x1="0" y1={w.top} x2="0" y2={SEA_H} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={w.from} />
            <stop offset="1" stopColor={w.to} />
          </linearGradient>
        ))}
      </defs>
      {SEA.map((w, i) => (
        <g key={i}>
          <path
            d={w.d}
            fill={`url(#streak-sea-${i})`}
            className="login-wave"
            style={{ "--wave-len": `${-w.len}px`, animationDuration: `${w.drift}s` } as React.CSSProperties}
          />
          <g className="login-shimmer" fill="#d1fae5">
            {SEA_LIGHT[i].map(([x, y, width, height], j) => (
              <rect
                key={j}
                x={x}
                y={y}
                width={width}
                height={height}
                rx={height / 2}
                style={{ animationDelay: `${((i * 7 + j) * 0.37) % 3}s` }}
              />
            ))}
          </g>
        </g>
      ))}
    </svg>
  );
}

/** A handful of sparks off the moon as the day lands. Fixed angles, so it's the same every time. */
function Sparks({ size }: { size: number }) {
  const angles = [0, 32, 68, 104, 140, 176, 212, 248, 284, 320];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {angles.map((a, i) => (
        <span
          key={a}
          className="streak-spark absolute top-1/2 left-1/2 -mt-1 -ml-1 h-2 w-2 rounded-full"
          style={{
            background: i % 3 === 0 ? "#34d399" : "#d1fae5",
            ["--a" as string]: `${a}deg`,
            ["--d" as string]: `${size * (0.62 + (i % 3) * 0.09)}px`,
            animationDelay: `${(i % 4) * 30}ms`,
          }}
        />
      ))}
    </div>
  );
}

/** Placed by a fixed sequence, so the sky is the same every time. */
function Stars() {
  const stars: { x: number; y: number; o: number }[] = [];
  let seed = 3;
  const next = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 40; i++) stars.push({ x: next() * 100, y: 6 + next() * 38, o: 0.3 + ((i * 7) % 10) / 14 });
  return (
    <div aria-hidden className="absolute inset-0">
      {stars.map((s, i) => (
        <span
          key={i}
          className="streak-star absolute h-0.5 w-0.5 rounded-full bg-white"
          style={{ left: `${s.x}%`, top: `${s.y}dvh`, opacity: s.o, animationDelay: `${(i % 9) * 0.15}s` }}
        />
      ))}
    </div>
  );
}
