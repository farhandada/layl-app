"use client";

import { Check } from "lucide-react";
import StreakMoon from "@/components/streak-moon";
import { useStreak } from "@/components/use-streak";
import { FULL_MOON_DAYS, moonFraction, type DayStatus } from "@/lib/streak";

/**
 * Home's streak: the moon at its phase, the count, today's progress toward
 * the goal as a ring, and the last seven days as small moons — lit where the
 * goal was met, clouded on a grace day, an empty ring where nothing kept it.
 * Replaces the "🔥 1-day streak" line that sat in the header until Nov 2026.
 *
 * Its shape is drawn before the numbers arrive, so Home doesn't jump when
 * they do; the numbers themselves stay blank until known.
 */
export default function StreakCard() {
  const [view] = useStreak();

  const days = view?.streakDays ?? 0;
  const goalMin = Math.round((view?.goalSeconds ?? 300) / 60);
  const today = view?.todaySeconds ?? 0;
  const goal = view?.goalSeconds ?? 300;
  const doneToday = today >= goal;
  const progress = Math.min(1, today / goal);
  const left = Math.max(1, Math.ceil((goal - today) / 60));

  const line = !view
    ? " "
    : doneToday
      ? days >= FULL_MOON_DAYS
        ? "Done for today. Full moon."
        : `Done for today · full moon in ${FULL_MOON_DAYS - days} ${FULL_MOON_DAYS - days === 1 ? "day" : "days"}`
      : days === 0
        ? `Listen ${left} ${left === 1 ? "minute" : "minutes"} to start`
        : `${left} more ${left === 1 ? "minute" : "min"} today to keep it`;

  return (
    <section
      aria-label="Listening streak"
      className="relative overflow-hidden rounded-[22px] border border-[#1c2b3a] bg-[radial-gradient(120%_90%_at_85%_0%,#14324a_0%,#0c1622_55%,#0b131c_100%)] p-4"
    >
      <div className="flex items-center gap-3.5">
        <StreakMoon
          fraction={moonFraction(days)}
          size={64}
          glow={Math.min(1, Math.max(0, (days - FULL_MOON_DAYS) / 30))}
          rings={Math.floor(days / 30)}
        />
        <div className="min-w-0 flex-1">
          <p className={`text-[34px] leading-none font-black tracking-[-0.04em] ${view ? "" : "invisible"}`}>
            {days}
            <span className="ml-1 text-[15px] font-semibold tracking-normal text-muted">
              {days === 1 ? "day" : "days"}
            </span>
          </p>
          <p className="mt-1.5 text-[13px] leading-snug text-[#9fb3c4]">{line}</p>
        </div>
        <ProgressRing progress={progress} done={doneToday} label={view ? formatMinSec(today) : ""} goalMin={goalMin} />
      </div>

      <ol className="mt-4 flex justify-between border-t border-[#1c2b3a] pt-3.5">
        {(view?.week ?? Array.from({ length: 7 }, (_, i) => ({ date: String(i), status: "missed" as DayStatus }))).map(
          (d, i) => (
            <li
              key={d.date}
              className={`flex w-10 flex-col items-center gap-1.5 text-[10px] ${
                i === 6 ? "font-bold text-text" : "text-muted"
              }`}
            >
              <DayMark status={d.status} />
              <span>{i === 6 ? "Today" : view ? weekday(d.date) : " "}</span>
            </li>
          ),
        )}
      </ol>
    </section>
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
