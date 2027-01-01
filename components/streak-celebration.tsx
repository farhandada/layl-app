"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import StreakMoon, { litPath, MoonTally } from "@/components/streak-moon";
import StreakWeek from "@/components/streak-week";
import { StreakWon } from "@/components/streak-restore";
import {
  bump,
  easeIn,
  easeInOut,
  easeOut,
  LandingRing,
  leavingAt,
  MOON_AT,
  NIGHT_SKY,
  Sea,
  seg,
  Stars,
  useGoOn,
  useLeaving,
} from "@/components/streak-scene";
import { useStreak } from "@/components/use-streak";
import { usePlayer } from "@/components/player-provider";
import { useAccountId, useRole } from "@/components/role-provider";
import { localDateKey } from "@/lib/local-date";
import { onPlayError, onStreakEarned } from "@/lib/streak-event";
import { useToast } from "@/components/toast-provider";
import { ReminderOffer } from "@/components/daily-reminder";
import { FULL_MOON_DAYS, isMilestone, moonDay, moonFraction, sundayWeek } from "@/lib/streak";
import { trackDisplayTitle } from "@/lib/types";
import { nowPlayingHeld } from "@/lib/now-playing";

/**
 * The moment the day's goal is met: the screen goes to the night sky, the
 * light comes up on the horizon, the moon rises grey and waits, then catches
 * today's light; the count above it ticks over and today lands in the week.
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
/** Apart from the day's own moment: a day begun at one and then restored has both. */
const WON_BASE = "layl:streak-won";

type Earned = { streakDays: number; wonBack?: boolean };
type Pending = Earned & { date: string };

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
  const [showing, setShowing] = useState<Earned | null>(null);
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
    // Shown at most once a day, however many tabs or reloads.
    const show = ({ streakDays, wonBack }: Earned) => {
      const SHOWN_KEY = `${wonBack ? WON_BASE : SHOWN_BASE}:${who}`;
      const today = localDateKey();
      if (read<string>(SHOWN_KEY) === today) return;
      write(SHOWN_KEY, today);
      write(PENDING_KEY, null);
      setShowing({ streakDays, wonBack });
    };
    const showPending = () => {
      if (document.visibilityState !== "visible") return;
      const pending = read<Pending>(PENDING_KEY);
      if (!pending) return;
      if (pending.date === localDateKey()) show(pending);
      else write(PENDING_KEY, null);
    };

    const stop = onStreakEarned((earned) => {
      if (document.visibilityState === "visible") show(earned);
      else write(PENDING_KEY, { date: localDateKey(), ...earned } satisfies Pending);
    });
    // Through a microtask so no state is set in the effect body itself.
    queueMicrotask(showPending);
    // Development only: /?streak-demo=3 plays the moment for a 3-day streak,
    // so the animation can be watched in the iOS Simulator, where there's no
    // console to fire the event from. Production builds drop this branch.
    if (process.env.NODE_ENV === "development") {
      const asked = new URLSearchParams(window.location.search);
      const demo = Number(asked.get("streak-demo"));
      if (demo > 0) queueMicrotask(() => setShowing({ streakDays: demo }));
      const won = Number(asked.get("won-demo"));
      if (won > 0) queueMicrotask(() => setShowing({ streakDays: won, wonBack: true }));
    }
    document.addEventListener("visibilitychange", showPending);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", showPending);
    };
  }, [who]);

  if (showing === null) return null;
  const close = () => setShowing(null);
  return createPortal(
    showing.wonBack ? (
      <StreakWon days={showing.streakDays} onClose={close} />
    ) : (
      <Moment days={showing.streakDays} onClose={close} />
    ),
    document.body,
  );
}

/**
 * The beats, in milliseconds from opening — Duolingo's build-up in Layl's
 * night (the owner's pick, "Week on the water", from
 * mockups/streak-moment/horizons.html, Nov 28 2026). The light comes up on
 * the horizon before anything else; the moon rises grey, at yesterday's
 * phase, with yesterday's count greyed above it; it waits, today's slice a
 * dashed outline, trembling more and more; then it catches its light with a
 * jump and a burst, the count rolls over, today lands in the week, and the
 * button comes up. A tap anywhere skips to the end.
 */
const GLOW_AT = 200;
const RISE_AT = 1100;
const RISEN_AT = 2300;
const WIND_AT = 2400;
const IGNITE_AT = 3050;
const TICK_AT = 3300;
const CHECK_AT = 3850;
const BUTTON_AT = 4350;
/** Today's slice stays lit in the accent this long after it lands, then settles. */
const HIGHLIGHT_UNTIL = IGNITE_AT + 1500;
const HIGHLIGHT_FADE_MS = 900;
/** Nothing moves after this; the clock stops. */
const END_AT = HIGHLIGHT_UNTIL + HIGHLIGHT_FADE_MS;

/**
 * Milliseconds since the moment opened, one render a frame until END_AT.
 * `skip` jumps to the end.
 */
function useMomentClock(reduce: boolean) {
  const [t, setT] = useState(reduce ? END_AT : 0);
  const skipped = useRef(false);
  useEffect(() => {
    if (reduce) return;
    let raf = 0;
    let start = 0;
    const frame = (now: number) => {
      if (!start) start = now;
      const next = skipped.current ? END_AT : Math.min(END_AT, now - start);
      setT(next);
      if (next < END_AT) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [reduce]);
  const skip = useCallback(() => {
    skipped.current = true;
  }, []);
  return [t, skip] as const;
}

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
  const [reduce] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [t, skip] = useMomentClock(reduce);
  const rootRef = useRef<HTMLDivElement>(null);
  const moonRef = useRef<HTMLDivElement>(null);
  const { leaving, landing, close, o, landed } = useLeaving({ rootRef, moonRef, reduce, onClose });
  const goOn = useGoOn();

  const keepListening = () => {
    if (leaving) return;
    goOn();
    close();
  };

  const lit = t >= IGNITE_AT;
  const rolled = t >= TICK_AT;
  const checked = t >= CHECK_AT;
  const big = isMilestone(days);
  const size = big ? 196 : 172;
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

  // The week as it stood before today was earned, until today lands in it —
  // and met from then on, whether or not the streak has been fetched again
  // since: this moment only opens once today's goal is met.
  const week =
    view &&
    sundayWeek(
      view.week.map((d, i) =>
        i === view.week.length - 1 ? { ...d, status: checked ? ("met" as const) : ("today" as const) } : d,
      ),
    );

  // The moon: up out of the water, then the wind-up — it sinks a touch,
  // squashes and trembles, more and more — then a jump as it lights.
  const glowUp = seg(t, GLOW_AT, RISE_AT + 500);
  const risen = easeOut(seg(t, RISE_AT, RISEN_AT));
  const wind = seg(t, WIND_AT, IGNITE_AT);
  const squash = lit ? 0 : 0.04 * easeInOut(wind);
  const shake = lit ? 0 : Math.sin(t / 24) * 2.4 * easeIn(wind);
  const jump = bump(t, IGNITE_AT, IGNITE_AT + 420);
  // Grey until it lights: yesterday's moon, waiting.
  const light = easeOut(seg(t, IGNITE_AT, IGNITE_AT + 260));
  const fraction = from + (to - from) * easeOut(seg(t, IGNITE_AT, IGNITE_AT + 450));
  const highlight = lit ? 1 - seg(t, HIGHLIGHT_UNTIL, HIGHLIGHT_UNTIL + HIGHLIGHT_FADE_MS) : 0;
  const outline = t > RISEN_AT && !lit ? 0.3 + 0.7 * Math.abs(Math.sin((t - RISEN_AT) / 180)) : 0;
  const slice = litPath(to);
  const footIn = easeOut(seg(t, BUTTON_AT, BUTTON_AT + 450));

  const { wordsOut, skyOut, fly, settle, drop, flight } = leavingAt(o, landing);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${days}-day streak`}
      onClick={t < END_AT ? skip : undefined}
      // The top runs from the page's own colour: Safari paints the strip
      // behind the status bar in the theme colour (#080d13), and a sky that
      // began navy there met it in a hard line — the moment looked cut off
      // at the top (the owner's iPhone, Nov 28 2026).
      className={`streak-moment fixed inset-0 z-[90] overflow-hidden text-text ${landed ? "pointer-events-none" : ""}`}
    >
      {/* The sky on a layer of its own: it clears while the moon stays. */}
      <div aria-hidden className={`absolute inset-0 ${NIGHT_SKY}`} style={{ opacity: skyOut }}>
        <Stars dim={0.4 * glowUp} />
      </div>
      {/* The light on the horizon, before the moon. */}
      <div
        aria-hidden
        className="absolute inset-x-[-15%] top-[calc(57dvh-110px)] h-[220px] bg-[radial-gradient(50%_50%_at_50%_50%,rgba(209,250,229,.38),rgba(52,211,153,.10)_45%,transparent_70%)]"
        style={{ opacity: easeInOut(glowUp) * (1 - 0.45 * seg(t, IGNITE_AT, IGNITE_AT + 1500)) * wordsOut }}
      />

      {/* The count, in the sky between the clock and the moon: yesterday's in
          grey, rolled over to today's. Centred in that gap (110px is the
          count and its label; the island ends 11px above the safe area's
          edge; the disc is 0.4 of the moon's box above its centre). It sat
          18px under the island, and the owner found it "too high" (Dec 1
          2026; 1 of mockups/streak-moon, with the moon lowered too). */}
      <div
        className="absolute inset-x-0 text-center"
        style={{
          top: `calc((max(env(safe-area-inset-top), 20px) - 11px + ${MOON_AT} - ${0.4 * size}px - 110px) / 2)`,
          opacity: wordsOut,
          transform: leaving ? `translateY(${(wordsOut - 1) * 14}px)` : undefined,
        }}
      >
        <div className="relative mx-auto h-[78px] overflow-hidden" aria-live="polite">
          <p
            aria-hidden={rolled}
            className={`absolute inset-x-0 text-[78px] leading-none font-black tracking-[-0.05em] text-[#4d5a66] tabular-nums ${
              rolled ? (reduce ? "opacity-0" : "streak-roll-out") : ""
            }`}
          >
            {Math.max(0, days - 1)}
          </p>
          {rolled && (
            <p className={`absolute inset-x-0 text-[78px] leading-none font-black tracking-[-0.05em] tabular-nums ${reduce ? "" : "streak-roll-in"}`}>
              {days}
            </p>
          )}
        </div>
        <p className={`mt-1 text-xl font-bold transition-colors duration-300 ${rolled ? "text-text" : "text-[#4d5a66]"}`}>day streak</p>
      </div>

      {/* In front of the water once it is leaving: it falls past it. */}
      <div
        className="absolute left-1/2"
        style={{ top: MOON_AT, width: 0, height: 0, transform: flight, zIndex: leaving && landing ? 1 : undefined }}
      >
        <div
          ref={moonRef}
          className="absolute"
          style={{
            opacity: settle,
            width: size,
            height: size,
            left: -size / 2,
            top: -size / 2,
            transform: `translate(${shake}px, calc(${(1 - risen) * 20}dvh + ${(1 - risen) * (size / 2 + 30) + squash * 40 - 18 * jump}px)) scale(${1 + squash + 0.1 * jump}, ${1 - squash + 0.12 * jump})`,
          }}
        >
          {/* The filter on the moon alone: today's outline below stays green. */}
          <div style={{ filter: light < 1 ? `grayscale(${1 - light}) brightness(${0.55 + 0.45 * light})` : undefined }}>
            <StreakMoon
              fraction={fraction}
              from={from}
              highlight={highlight * (1 - fly)}
              size={size}
              glow={big ? 1 : 0.3 + 0.6 * bump(t, IGNITE_AT, IGNITE_AT + 1500)}
              dark="#0f1b24"
            />
          </div>
          {outline > 0 && slice && (
            <svg aria-hidden viewBox="0 0 100 100" className="absolute inset-0" style={{ width: size, height: size, opacity: outline }}>
              <path d={slice} fill="none" stroke="#34d399" strokeWidth={1.6} strokeDasharray="3 3" />
            </svg>
          )}
        </div>
        <LandingRing o={o} landing={landing} size={size} />
        {lit && !reduce && !leaving && (
          <>
            {/* A ring of moonlight thrown off as the day lands. */}
            <span aria-hidden className="streak-burst pointer-events-none absolute rounded-full border-[3px] border-[#34d399]" style={{ width: size * 0.8, height: size * 0.8, left: -size * 0.4, top: -size * 0.4 }} />
            <span aria-hidden className="streak-burst pointer-events-none absolute rounded-full border-2 border-[#d1fae5]" style={{ width: size * 0.8, height: size * 0.8, left: -size * 0.4, top: -size * 0.4, animationDelay: "120ms" }} />
            <Sparks size={size} />
          </>
        )}
      </div>

      {/* The water, in front of the moon so it rises out of it: the sign-in
          screen's navy sea, not the green it was. */}
      <div className="absolute inset-x-0 top-[57dvh] bottom-0 flex flex-col" style={{ transform: leaving ? drop : undefined }}>
        <Sea />
        <div className="-mt-px flex-1 bg-[linear-gradient(#0f1e31_0,#0c1828_150px,#080d13_420px)]" />
      </div>

      {/* The week, on a band of darker water. Room is kept while it loads, so nothing jumps. */}
      <div
        className="absolute inset-0"
        style={{ transform: leaving ? drop : undefined, opacity: 1 - easeOut(seg(o, 60, 320)), pointerEvents: "none" }}
      >
      <div className="streak-week-in absolute inset-x-4 top-[calc(57dvh+68px)] rounded-[20px] border border-[#d1fae5]/[0.08] bg-[#040a12]/55 px-2 pt-3 pb-2.5">
        <div className="h-[52px]">
          {week && (
            <StreakWeek
              week={week}
              streakDays={checked ? days : Math.max(0, days - 1)}
              popToday={checked && !reduce}
              ringToday={checked}
            />
          )}
        </div>
        <p
          className="mt-2.5 flex items-center justify-center gap-2.5 border-t border-[#d1fae5]/[0.08] pt-2.5 text-[13px] text-muted transition-opacity duration-300"
          style={{ opacity: rolled ? 1 : 0.4 }}
        >
          {line}
          {/* The moon just finished, going into the count: it lands with today. */}
          {earned > 0 && checked && (
            <MoonTally count={earned} className={`text-[15px] text-text ${reduce ? "" : "streak-pop"}`} />
          )}
        </p>
      </div>
      </div>

      <div
        className="absolute inset-x-6 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-2.5"
        style={{
          opacity: footIn * wordsOut,
          transform: leaving ? drop : `translateY(${(1 - footIn) * 14}px)`,
          pointerEvents: footIn > 0.5 && !leaving ? undefined : "none",
        }}
      >
        {/* Only on a screen tall enough to hold it clear of the week above.
            Shorter phones still have it in Settings. */}
        <ReminderOffer className="hidden pb-1.5 [@media(min-height:800px)]:flex" />
        <button
          onClick={keepListening}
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
 * A handful of sparks off the moon as the day lands. Fixed angles, so it's
 * the same every time; kept short of the count above the moon.
 */
function Sparks({ size }: { size: number }) {
  const angles = [0, 32, 68, 104, 140, 176, 212, 248, 284, 320];
  return (
    <div aria-hidden className="pointer-events-none absolute">
      {angles.map((a, i) => (
        <span
          key={a}
          className="streak-spark absolute -mt-1 -ml-1 h-2 w-2 rounded-full"
          style={{
            background: i % 3 === 0 ? "#34d399" : "#d1fae5",
            ["--a" as string]: `${a}deg`,
            ["--d" as string]: `${size * (0.5 + (i % 3) * 0.06)}px`,
            animationDelay: `${(i % 4) * 30}ms`,
          }}
        />
      ))}
    </div>
  );
}
