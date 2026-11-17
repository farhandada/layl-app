"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import StreakMoon from "@/components/streak-moon";
import { DailyGoalPicker } from "@/components/account-client";
import { useStreak } from "@/components/use-streak";
import { FULL_MOON_DAYS, moonFraction, type DayStatus, type StreakView } from "@/lib/streak";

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
export default function StreakCard() {
  const [view] = useStreak();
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
        <span className={`min-w-0 flex-1 truncate ${view ? "" : "invisible"}`}>
          <span className="text-[17px] font-extrabold tracking-tight">
            {days === 0 ? "Start a streak" : `${days}-day streak`}
          </span>
          {!doneToday && view && (
            <span className="ml-2 text-[13px] text-muted">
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
  // One line, or none: the ring beside it already says how far today is, and
  // the moon is the explanation of the moon.
  const line =
    days === 0
      ? null
      : days >= FULL_MOON_DAYS
        ? "Full moon"
        : `Full moon in ${toFull} ${toFull === 1 ? "day" : "days"}`;
  const hasGrace = view.week.some((d) => d.status === "grace");

  return (
    <BottomSheet title="Streak" onClose={onClose}>
      <div className="px-5 pb-2">
        <div className="flex items-center gap-4">
          <StreakMoon
            fraction={moonFraction(days)}
            size={72}
            glow={Math.min(1, Math.max(0, (days - FULL_MOON_DAYS) / 30))}
            rings={Math.floor(days / 30)}
          />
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

        <ol className="mt-5 flex justify-between rounded-2xl bg-bg/60 px-2 py-3">
          {view.week.map((d, i) => (
            <li
              key={d.date}
              className={`flex w-10 flex-col items-center gap-1.5 text-[10px] ${
                i === 6 ? "font-bold text-text" : "text-muted"
              }`}
            >
              <DayMark status={d.status} />
              <span>{i === 6 ? "Today" : weekday(d.date)}</span>
            </li>
          ))}
        </ol>
        {/* Only when a cloud is on screen to explain. */}
        {hasGrace && <p className="mt-2 text-xs text-muted">Cloud: a missed day the streak forgave.</p>}
      </div>
      <DailyGoalPicker className="flex w-full items-center gap-3 border-t border-border/60 px-5 pt-4 pb-2" />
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
    <div className="relative h-[62px] w-[62px] shrink-0" aria-label={done ? "Today's goal met" : `${label} of ${goalMin} minutes today`}>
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
  );
}

function DayMark({ status }: { status: DayStatus }) {
  if (status === "met") return <StreakMoon fraction={0.6} size={26} />;
  if (status === "grace") {
    return (
      <svg width="26" height="26" viewBox="0 0 100 100" aria-label="Grace day">
        <circle cx="50" cy="50" r="38" fill="#1a2733" />
        <path d="M22 62 Q22 46 38 46 Q42 32 58 34 Q74 34 76 50 Q90 52 88 64 Q86 74 72 74 L30 74 Q20 72 22 62Z" fill="#5b6774" />
      </svg>
    );
  }
  if (status === "today") {
    return (
      <svg width="26" height="26" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="38" fill="none" stroke="var(--color-accent)" strokeWidth="6" strokeDasharray="6 9" />
      </svg>
    );
  }
  return (
    <svg width="26" height="26" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="38" fill="none" stroke="#24323f" strokeWidth="6" />
    </svg>
  );
}

function weekday(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
}

function formatMinSec(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
