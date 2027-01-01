import StreakMoon from "@/components/streak-moon";
import { moonFraction, type WeekDay } from "@/lib/streak";

/** A day of the row; `today` marks it where the week is Sunday to Saturday (`sundayWeek`). */
type Day = Pick<WeekDay, "date" | "status"> & { today?: boolean };

/**
 * The phase the moon had on each day of the week shown, so the row is the
 * moon filling in day by day — the thing the streak is. Every met day used to
 * draw the same half moon, which said nothing about growth and disagreed with
 * the big moon beside it (a 3-day crescent next to three half moons).
 *
 * Walked back from the newest day: a met day is the streak's count on that
 * day (one won back included), a grace day leaves the count as it was, anything else ends the run.
 */
export function phasesFor(week: Day[], streakDays: number): (number | null)[] {
  const out: (number | null)[] = week.map(() => null);
  let count = streakDays;
  for (let i = week.length - 1; i >= 0; i--) {
    const s = week[i].status;
    if (s === "met" || s === "won") {
      out[i] = moonFraction(Math.max(1, count));
      count--;
    } else if (s === "grace" || s === "today" || s === "future") {
      continue;
    } else {
      break;
    }
  }
  return out;
}

/**
 * Seven days, Sunday to Saturday when given `sundayWeek`, each a small moon at its phase. `popToday` draws
 * today's moon with the pop animation — the celebration's last beat — and is
 * otherwise off, so the sheet's row sits still.
 */
export default function StreakWeek({
  week,
  streakDays,
  popToday = false,
  ringToday = false,
  className = "",
}: {
  week: Day[];
  streakDays: number;
  popToday?: boolean;
  /** Today's day drawn in a green outline: the streak moment, once it lands. */
  ringToday?: boolean;
  className?: string;
}) {
  const phases = phasesFor(week, streakDays);
  return (
    <ol className={`flex justify-between ${className}`}>
      {week.map((d, i) => {
        const isToday = d.today ?? i === week.length - 1;
        const phase = phases[i];
        return (
          <li
            key={d.date}
            className={`relative flex w-10 flex-col items-center gap-1.5 text-[10px] ${
              isToday ? "font-bold text-text" : "text-muted"
            }`}
          >
            <span className={`relative flex h-[30px] w-[30px] items-center justify-center ${isToday && popToday ? "streak-pop" : ""}`}>
              {phase !== null ? (
                <>
                  <StreakMoon fraction={phase} size={28} />
                  {/* Won back: ringed, as on Home's card and the calendar. */}
                  {d.status === "won" && (
                    <span aria-hidden data-won="" className="absolute inset-0 rounded-full border-[1.5px] border-[#bfe9d6]" />
                  )}
                </>
              ) : d.status === "grace" ? (
                <svg width="28" height="28" viewBox="0 0 100 100" aria-label="Grace day">
                  <circle cx="50" cy="50" r="38" fill="#1a2733" />
                  <path d="M22 62 Q22 46 38 46 Q42 32 58 34 Q74 34 76 50 Q90 52 88 64 Q86 74 72 74 L30 74 Q20 72 22 62Z" fill="#5b6774" />
                </svg>
              ) : d.status === "today" ? (
                <svg width="28" height="28" viewBox="0 0 100 100" aria-hidden>
                  <circle cx="50" cy="50" r="38" fill="none" stroke="var(--color-accent)" strokeWidth="6" strokeDasharray="6 9" />
                </svg>
              ) : d.status === "future" ? (
                // Still to come this week: a small dot, where a day missed is a full empty ring.
                <svg width="28" height="28" viewBox="0 0 100 100" aria-hidden>
                  <circle cx="50" cy="50" r="9" fill="#2c3d4c" />
                </svg>
              ) : (
                <svg width="28" height="28" viewBox="0 0 100 100" aria-hidden>
                  <circle cx="50" cy="50" r="38" fill="none" stroke="#24323f" strokeWidth="6" />
                </svg>
              )}
            </span>
            <span>{isToday ? "Today" : weekday(d.date)}</span>
            {isToday && ringToday && (
              <span aria-hidden className="streak-ring-in pointer-events-none absolute -inset-x-0.5 -inset-y-1.5 rounded-xl border-[1.5px] border-accent" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function weekday(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
}
