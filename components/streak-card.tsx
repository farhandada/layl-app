"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import StreakMoon, { MoonBeads } from "@/components/streak-moon";
import StreakWeek from "@/components/streak-week";
import { DailyGoalPicker } from "@/components/account-client";
import { RemindMeRow } from "@/components/daily-reminder";
import { useStreak } from "@/components/use-streak";
import { FULL_MOON_DAYS, moonFraction, type StreakView } from "@/lib/streak";

/**
 * Home's streak, as one line: the moon at its phase with today's progress as
 * a ring around it, the count, and the last seven days as dots. Tapping it
 * opens the full view (StreakSheet).
 *
 * One line because Home's job is "what do I play next": the card this
 * replaced (Nov 2026, same day it shipped) took a third of the first screen
 * and pushed "Pick up where you left off" below the middle. The full-screen
 * moment does the celebrating; this only has to say where you are.
 */
export default function StreakCard({ initial = null }: { initial?: StreakView | null }) {
  const [view] = useStreak(initial);
  const [open, setOpen] = useState(false);

  const days = view?.streakDays ?? 0;
  const goal = view?.goalSeconds ?? 300;
  const today = view?.todaySeconds ?? 0;
  const doneToday = today >= goal;
  const left = Math.max(1, Math.ceil((goal - today) / 60));

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={
          view
            ? `${days}-day streak${doneToday ? ", today's goal met" : `, ${left} minutes to go today`}. Open streak.`
            : "Streak"
        }
        className="flex h-14 w-full items-center gap-3 rounded-2xl border border-[#1c2b3a] bg-[#0e1822] px-3.5 text-left transition active:scale-[0.99]"
      >
        <MoonWithRing days={days} progress={Math.min(1, today / goal)} size={34} />
        {/* Two lines, not one: side by side with the count, "5 min to go"
            was cut to "5 min to …" at 375px, beside seven dots that can't
            give way (seen at phone size, Nov 2026). */}
        <span className={`min-w-0 flex-1 leading-tight ${view ? "" : "invisible"}`}>
          <span className="block truncate text-[17px] font-extrabold tracking-tight">
            {days === 0 ? "Start a streak" : `${days}-day streak`}
          </span>
          {!doneToday && view && (
            <span className="block truncate text-[12px] text-muted">
              {left} min to go
            </span>
          )}
        </span>
        {/* Inline styles, not arbitrary classes: in the iOS Simulator's
            Safari the dots drew nothing at all while Chrome drew them. */}
        <span aria-hidden className="flex shrink-0 items-center" style={{ gap: 5 }}>
          {(view?.week ?? []).map((d) => {
            const today = d.status === "today";
            return (
              <span
                key={d.date}
                style={{
                  display: "block",
                  width: today ? 9 : 7,
                  height: today ? 9 : 7,
                  borderRadius: 9999,
                  boxSizing: "border-box",
                  background:
                    d.status === "met" ? "#bfe9d6" : d.status === "grace" ? "#5b6774" : today ? "transparent" : "#24323f",
                  border: today ? "2px solid var(--color-accent)" : undefined,
                }}
              />
            );
          })}
        </span>
      </button>
      {open && view && <StreakSheet view={view} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The small moon with today's progress drawn as a ring around it. */
function MoonWithRing({ days, progress, size }: { days: number; progress: number; size: number }) {
  const r = 47;
  const length = 2 * Math.PI * r;
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }}>
      <StreakMoon fraction={moonFraction(days)} size={size} />
      <svg aria-hidden width={size} height={size} viewBox="0 0 100 100" className="absolute inset-0">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#1c2b3a" strokeWidth="6" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - progress)}
          transform="rotate(-90 50 50)"
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
    </span>
  );
}

/** The full view, from a tap on the line: moon, week with day names, goal. */
function StreakSheet({ view, onClose }: { view: StreakView; onClose: () => void }) {
  const days = view.streakDays;
  const goalMin = Math.round(view.goalSeconds / 60);
  const doneToday = view.todaySeconds >= view.goalSeconds;
  const toFull = FULL_MOON_DAYS - days;
  // One line, at 0 days too. It was left off there on the view that the moon
  // explains itself, but at 0 the moon is an empty disc: a grey circle beside
  // "0 days" with nothing saying it fills (the owner, Nov 22 2026, "the moon
  // space and circle"). The beads round it are drawn from 0 for the same
  // reason: fourteen dots to light is the count made visible before the
  // first one is earned.
  const line = days >= FULL_MOON_DAYS ? "Full moon" : `Full moon in ${toFull} ${toFull === 1 ? "day" : "days"}`;

  return (
    <BottomSheet title="Streak" onClose={onClose}>
      <div className="px-5 pb-2">
        <div className="mt-4 flex items-center gap-6 pl-2">
          <span className="relative shrink-0" style={{ width: 72, height: 72 }}>
            {days <= FULL_MOON_DAYS && <MoonBeads days={days} size={72} accent={doneToday} still />}
            <StreakMoon
              fraction={moonFraction(days)}
              size={72}
              glow={Math.min(1, Math.max(0, (days - FULL_MOON_DAYS) / 30))}
              rings={Math.floor(days / 30)}
            />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[34px] leading-none font-black tracking-[-0.04em]">
              {days}
              <span className="ml-1 text-[15px] font-semibold tracking-normal text-muted">
                {days === 1 ? "day" : "days"}
              </span>
            </p>
            {line && <p className="mt-1.5 text-[13px] leading-snug text-muted">{line}</p>}
          </div>
          <ProgressRing
            progress={Math.min(1, view.todaySeconds / view.goalSeconds)}
            done={doneToday}
            label={formatMinSec(view.todaySeconds)}
            goalMin={goalMin}
          />
        </div>

        <StreakWeek week={view.week} streakDays={days} className="mt-5 rounded-2xl bg-bg/60 px-2 py-3" />
      </div>
      <DailyGoalPicker className="flex w-full items-center gap-3 border-t border-border/60 px-5 pt-4 pb-2" />
      {/* The reminder beside the goal it is about (the owner, Nov 24 2026:
          "more easily accessible"); it was gear → Settings → Listening. */}
      <RemindMeRow className="mx-5 mt-2 mb-2 flex min-h-12 items-center gap-3 border-t border-border/60 pt-1 transition active:opacity-60" />
    </BottomSheet>
  );
}

function ProgressRing({
  progress,
  done,
  label,
  goalMin,
}: {
  progress: number;
  done: boolean;
  label: string;
  goalMin: number;
}) {
  const r = 26;
  const length = 2 * Math.PI * r;
  return (
    // "Today" under it: beside the moon, a second circle with a time in it
    // read as another streak figure, not as today's minutes toward the goal.
    <div className="flex shrink-0 flex-col items-center gap-1">
      <div className="relative h-[62px] w-[62px]" aria-label={done ? "Today's goal met" : `${label} of ${goalMin} minutes today`}>
        <svg width="62" height="62" viewBox="0 0 62 62" aria-hidden>
          <circle cx="31" cy="31" r={r} fill="none" stroke="#1c2b3a" strokeWidth="6" />
          <circle
            cx="31"
            cy="31"
            r={r}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={length}
            strokeDashoffset={length * (1 - progress)}
            transform="rotate(-90 31 31)"
            className="transition-[stroke-dashoffset] duration-700"
          />
        </svg>
        <span aria-hidden className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          {done ? (
            <Check size={24} strokeWidth={3} className="text-accent" />
          ) : (
            <>
              <span className="text-[14px] font-extrabold tabular-nums">{label}</span>
              <span className="mt-0.5 text-[9px] font-semibold text-muted">of {goalMin} min</span>
            </>
          )}
        </span>
      </div>
      <span aria-hidden className="text-[11px] font-semibold text-muted">Today</span>
    </div>
  );
}

function formatMinSec(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
