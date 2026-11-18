"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import StreakMoon from "@/components/streak-moon";
import { usePlayer } from "@/components/player-provider";
import { useAccountId, useRole } from "@/components/role-provider";
import { localDateKey } from "@/lib/local-date";
import { onPlayError, onStreakEarned } from "@/lib/streak-event";
import { useToast } from "@/components/toast-provider";
import { FULL_MOON_DAYS, isMilestone, moonFraction } from "@/lib/streak";
import { trackDisplayTitle } from "@/lib/types";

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
const GROW_MS = 1400;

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
    document.addEventListener("visibilitychange", showPending);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", showPending);
    };
  }, [who]);

  if (showing === null) return null;
  return createPortal(<Moment days={showing} onClose={() => setShowing(null)} />, document.body);
}

function Moment({ days, onClose }: { days: number; onClose: () => void }) {
  const { current, isPlaying } = usePlayer();
  const from = moonFraction(days - 1);
  const to = moonFraction(days);
  const [fraction, setFraction] = useState(from);
  const [count, setCount] = useState(Math.max(0, days - 1));
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    button.current?.focus({ preventScroll: true });
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let start = 0;
    // After the moon has risen (the CSS animation), the phase grows and the
    // number ticks over at the end of it.
    const delay = reduce ? 0 : 700;
    const timer = window.setTimeout(() => {
      if (reduce) {
        setFraction(to);
        setCount(days);
        return;
      }
      const step = (t: number) => {
        if (!start) start = t;
        const k = Math.min(1, (t - start) / GROW_MS);
        const eased = 1 - Math.pow(1 - k, 3);
        setFraction(from + (to - from) * eased);
        if (k > 0.6) setCount(days);
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
    };
  }, [days, from, to, onClose]);

  const big = isMilestone(days);
  // A beat, not a caption. The number and the moon are the message; this is
  // only ever said on the days that are worth naming, and never explains.
  const toFull = FULL_MOON_DAYS - days;
  const line =
    days === 1
      ? "Day one"
      : days === 7
        ? "One week"
        : days === FULL_MOON_DAYS
          ? "Full moon"
          : days % 30 === 0
            ? days === 30
              ? "A whole month"
              : `${days / 30} months`
            : days < FULL_MOON_DAYS
              ? `Full moon in ${toFull} ${toFull === 1 ? "day" : "days"}`
              : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${days}-day streak`}
      className="streak-moment fixed inset-0 z-[90] overflow-hidden bg-[radial-gradient(100%_60%_at_50%_38%,#10283b_0%,#070c12_70%)] text-text"
    >
      <Stars />
      <div className="absolute inset-x-0 top-[17dvh] flex justify-center">
        <div className="streak-rise">
          <StreakMoon
            fraction={fraction}
            size={big ? 210 : 180}
            glow={big ? 1 : Math.min(1, Math.max(0, (days - FULL_MOON_DAYS) / 30))}
            rings={Math.floor(days / 30)}
            dark="#0f1b24"
          />
        </div>
      </div>
      {/* The water, in front of the moon so it rises out of it. */}
      <div className="absolute inset-x-0 top-[47dvh] bottom-0 bg-[linear-gradient(#0c6e50_0,#0a4d38_60px,#073a2b_180px,#05261d_440px)]">
        <div className="streak-glade absolute top-1.5 left-1/2 h-14 w-24 [mask-image:linear-gradient(#000,transparent)] -translate-x-1/2 opacity-35 [clip-path:polygon(15%_0,85%_0,65%_100%,35%_100%)] bg-[repeating-linear-gradient(#d1fae5_0_3px,transparent_3px_11px)]" />
      </div>

      <div className="streak-copy absolute inset-x-0 top-[54dvh] px-8 text-center">
        <p className="text-[84px] leading-none font-black tracking-[-0.05em] tabular-nums drop-shadow-[0_4px_30px_rgba(0,0,0,.4)]">
          {count}
        </p>
        <p className="mt-1 text-xl font-bold">day streak</p>
        {line && <p className="mt-2.5 text-sm leading-relaxed text-[#d1fae5]/85">{line}</p>}
      </div>

      <div className="absolute inset-x-6 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3">
        <button
          ref={button}
          onClick={onClose}
          className="flex min-h-14 w-full items-center justify-center rounded-full bg-text text-base font-extrabold text-bg transition active:scale-[0.98]"
        >
          Keep listening
        </button>
        {current && (
          <p className="flex min-h-11 items-center gap-2.5 rounded-xl bg-bg/60 px-3 text-xs text-[#cfe9df]">
            <span className="truncate">
              <b className="font-semibold text-text">{trackDisplayTitle(current)}</b>
              {isPlaying ? " · still playing" : " · paused"}
            </span>
          </p>
        )}
      </div>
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
