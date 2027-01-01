"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import StreakMoon, { litPath } from "@/components/streak-moon";
import StreakWeek from "@/components/streak-week";
import { MOON_AT, NIGHT_SKY, Sea, Stars } from "@/components/streak-scene";
import { usePlayer } from "@/components/player-provider";
import { moonDay, moonFraction, sundayWeek, type StreakView } from "@/lib/streak";

/**
 * What the streak reminder opens (the owner's pick 3, "Moon waiting", of
 * mockups/streak-reminder, Dec 14 2026): the streak moment's own night,
 * before the goal. The moon sits grey at yesterday's phase with today's
 * slice drawn as a dashed line, the count above it, the week on the water
 * with today still open, and the one thing to play at the bottom. Play
 * starts the recitation and the scene goes; once the goal is met the
 * celebration lights that same moon in that same scene
 * (components/streak-celebration.tsx). It was plain Home: the reminder said
 * "Listen for 5 minutes today" and the tap showed nothing about it.
 *
 * Opened by `#streak` on Home's address (lib/push.ts). A hash, not a query:
 * the worker matches a kept page by its address, so `/?…` missed the kept
 * Home and opened on the network, and a tap with Layl already on Home is a
 * jump within the page, not a reload.
 *
 * Not opened when today is already met (the reminder was sent before a
 * listen), nor while something sounds (it is already being done), and it
 * closes itself if the goal is met under it. The close button is not in the
 * picture the owner picked: without it, someone who wanted to play
 * something else had no way back but Play.
 */
export const STREAK_HASH = "#streak";


/** The moon's box, the celebration's (not a milestone's). */
const SIZE = 172;

export default function StreakWaiting({
  view,
  play,
  onRestore,
}: {
  view: StreakView | null;
  play: React.ReactNode;
  /** Yesterday's streak can still be won back: that is what the tap is about, not the goal. */
  onRestore: () => void;
}) {
  const [asked, setAsked] = useState(false);
  const { isPlaying } = usePlayer();
  // Read as the tap arrives, not as a dependency: Play starting sound under
  // the scene is what closes it, not a reason not to open it.
  const sounding = useRef(isPlaying);
  useEffect(() => {
    sounding.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const check = () => {
      if (window.location.hash !== STREAK_HASH) return;
      // Off the address, so a reload or Back doesn't open it again.
      history.replaceState(history.state, "", window.location.pathname + window.location.search);
      // Already listening: today is being done, there is nothing to ask.
      if (!sounding.current) setAsked(true);
    };
    // Through a microtask so no state is set in the effect body itself.
    queueMicrotask(check);
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);

  const restoring = asked && !!view?.winBack;
  useEffect(() => {
    if (!restoring) return;
    queueMicrotask(() => {
      setAsked(false);
      onRestore();
    });
  }, [restoring, onRestore]);

  const met = view ? view.todaySeconds >= view.goalSeconds : false;
  if (!asked || !view || met || restoring) return null;
  return createPortal(
    <Waiting view={view} play={play} onClose={() => setAsked(false)} />,
    document.body,
  );
}

function Waiting({
  view,
  play,
  onClose,
}: {
  view: StreakView;
  play: React.ReactNode;
  onClose: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const [reduce] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);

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

  const days = view.streakDays;
  // The moon the celebration opens on: yesterday's, except that the day
  // after a full moon begins the next one from nothing.
  const next = days + 1;
  const from = moonDay(next) === 1 ? 0 : moonFraction(days);
  const slice = litPath(moonFraction(next));
  const left = Math.max(1, Math.ceil((view.goalSeconds - view.todaySeconds) / 60));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${days}-day streak, ${left} min to go today`}
      className={`streak-moment fixed inset-0 z-[85] overflow-hidden ${NIGHT_SKY} text-text ${leaving ? "streak-leave" : ""}`}
    >
      <Stars />
      {/* The light on the horizon, as the celebration has it before the moon. */}
      <div
        aria-hidden
        className="absolute inset-x-[-15%] top-[calc(57dvh-110px)] h-[220px] bg-[radial-gradient(50%_50%_at_50%_50%,rgba(209,250,229,.38),rgba(52,211,153,.10)_45%,transparent_70%)] opacity-70"
      />

      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="absolute top-[max(env(safe-area-inset-top),20px)] left-3 z-10 flex h-12 w-12 items-center justify-center rounded-full text-[#8b96a3] transition active:opacity-60"
      >
        <X size={22} />
      </button>

      {/* The count where the celebration has it (see its comment). */}
      <div
        className="absolute inset-x-0 text-center"
        style={{ top: `calc((max(env(safe-area-inset-top), 20px) - 11px + ${MOON_AT} - ${0.4 * SIZE}px - 110px) / 2)` }}
      >
        <p className="text-[78px] leading-none font-black tracking-[-0.05em] tabular-nums">{days}</p>
        <p className="mt-1 text-xl font-bold">day streak</p>
      </div>

      {/* Grey and waiting, today's slice a dashed line that breathes: the
          celebration's frame just before it lights. */}
      <div className="absolute left-1/2" style={{ top: MOON_AT, width: 0, height: 0 }}>
        <div
          className={`absolute ${reduce ? "" : "streak-wait-rise"}`}
          style={{ width: SIZE, height: SIZE, left: -SIZE / 2, top: -SIZE / 2 }}
        >
          <div style={{ filter: "grayscale(1) brightness(0.55)" }}>
            <StreakMoon fraction={from} size={SIZE} glow={0.3} dark="#0f1b24" />
          </div>
          {slice && (
            <svg aria-hidden viewBox="0 0 100 100" className={`absolute inset-0 ${reduce ? "" : "streak-wait-breathe"}`} style={{ width: SIZE, height: SIZE }}>
              <path d={slice} fill="none" stroke="#34d399" strokeWidth={1.6} strokeDasharray="3 3" />
            </svg>
          )}
        </div>
      </div>

      <div className="absolute inset-x-0 top-[57dvh] bottom-0 flex flex-col">
        <Sea />
        <div className="-mt-px flex-1 bg-[linear-gradient(#0f1e31_0,#0c1828_150px,#080d13_420px)]" />
      </div>

      <div className="streak-week-in absolute inset-x-4 top-[calc(57dvh+68px)] rounded-[20px] border border-[#d1fae5]/[0.08] bg-[#040a12]/55 px-2 pt-3 pb-2.5">
        {/* On a short screen the week folds away so the pill below stays
            clear of it; the minutes left are what the reminder asked. */}
        <div className="h-[52px] [@media(max-height:620px)]:hidden">
          <StreakWeek week={sundayWeek(view.week)} streakDays={days} />
        </div>
        <p className="mt-2.5 border-t border-[#d1fae5]/[0.08] pt-2.5 [@media(max-height:620px)]:mt-0 [@media(max-height:620px)]:border-t-0 [@media(max-height:620px)]:pt-0 text-center text-[13px] font-semibold text-accent tabular-nums">
          {left} min to go today
        </p>
      </div>

      {/* The pill's own tap starts the sound (it has to be inside the tap on
          iPhone); the scene steps aside as that tap bubbles up here. */}
      <div
        onClick={close}
        className="streak-week-in absolute inset-x-5 bottom-[calc(1.25rem+env(safe-area-inset-bottom))]"
        style={{ animationDelay: "120ms" }}
      >
        {play}
      </div>
    </div>
  );
}
