"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSidewaysPager } from "@/components/use-sideways-pager";
import { localDateKey } from "@/lib/local-date";
import { useToast } from "@/components/toast-provider";
import { GOAL_MINUTES, type MonthDay, type MonthDayStatus, type ProfileStreak } from "@/lib/streak";
import DaySheet, { dayOpens, dayTime } from "@/components/day-sheet";
import { emitGoalChanged, emitStreakEarned, type StreakEarned } from "@/lib/streak-event";
import { useDownloads } from "@/components/use-downloads";
import { formatBytes, removeAllDownloads } from "@/lib/downloads";

/**
 * The account screen's numbers and this month's calendar (the owner's picks,
 * 2 and 2 of mockups/profile/board-stats.png and board-body.png, Dec 5 2026):
 * time listened large, the streak in green, then plays, days listened and the
 * best streak; under it the month, each day the goal was met lit and a
 * forgiven day ringed, the way Home's week strip draws a grace.
 *
 * The streak and the calendar hang on the phone's own date, so they come
 * with the page when the time-zone cookie is set (getAccountStreak) and are
 * fetched otherwise — and re-read on mount either way, so a page served from
 * cache corrects itself. Unknown is drawn blank, never as zero.
 */
export function ListeningCard({
  listened,
  plays,
  daysListened,
  initial,
}: {
  listened: string;
  plays: number;
  daysListened: number;
  initial: ProfileStreak | null;
}) {
  const [streak, setStreak] = useState<ProfileStreak | null>(initial);

  useEffect(() => {
    fetch(`/api/plays/stats?date=${localDateKey()}&record=1`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ProfileStreak | null) => {
        if (data && Array.isArray(data.record?.month)) setStreak(data);
      })
      .catch(() => {});
  }, []);

  const best = streak?.record.bestDays ?? 0;
  return (
    <>
      <section className="mt-6 rounded-[20px] bg-surface px-[18px] pt-[18px] pb-4">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-muted">Listened</p>
            <p className="text-[44px] leading-[1.05] font-bold tracking-[-0.035em] tabular-nums">{listened}</p>
          </div>
          <div className={`text-right ${streak === null ? "invisible" : ""}`}>
            <p className="text-xs text-muted">Streak</p>
            {streak?.streakDays ? (
              <p className="text-[22px] font-bold text-accent">{dayCount(streak.streakDays)}</p>
            ) : (
              <p className="text-[17px] font-semibold text-muted">None yet</p>
            )}
          </div>
        </div>
        <div className="mt-4 flex justify-between border-t border-border pt-3 text-[13px] text-muted">
          <span>
            <b className="font-semibold text-text tabular-nums">{plays.toLocaleString("en-GB")}</b>{" "}
            {plays === 1 ? "play" : "plays"}
          </span>
          <span>
            <b className="font-semibold text-text tabular-nums">{daysListened.toLocaleString("en-GB")}</b>{" "}
            {daysListened === 1 ? "day" : "days"}
          </span>
          <span className={streak === null ? "invisible" : ""}>
            Best <b className="font-semibold text-text tabular-nums">{best}</b> {best === 1 ? "day" : "days"}
          </span>
        </div>
      </section>
      {streak && (
        <MonthCalendar months={streak.record.months ?? [streak.record.month]} joined={streak.record.joined ?? null} />
      )}
    </>
  );
}

function dayCount(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

/**
 * The month, Sunday first (the owner, Dec 13 2026: a week ends on
 * Saturday, here as in a circle), as a grid of days; swiped sideways or by its
 * arrows, every month back to the one you joined in (the owner's pick 2 of
 * `mockups/month-swipe`, Dec 11 2026). The day you joined is ringed gold,
 * and the left arrow goes grey on its month: nothing before it.
 *
 * A day with something on record is a button: it opens that day's own
 * figures (the owner, Dec 14 2026; components/day-sheet.tsx). The rows are
 * 44px for it, up from 38: the touch-target floor, on a column 50px wide.
 * A day with nothing to say stays a number, so no tap opens an empty sheet.
 */
function MonthCalendar({ months, joined }: { months: MonthDay[][]; joined: string | null }) {
  const [back, setBack] = useState(0);
  // The date, not the day: a refetch under an open sheet brings new objects.
  const [picked, setPicked] = useState<string | null>(null);
  const pickedDay = picked ? months.flat().find((d) => d.date === picked) : undefined;
  // A refetch can bring a month more or fewer; stay inside what there is.
  const shown = Math.min(back, months.length - 1);
  const month = months[months.length - 1 - shown];
  const grid = useRef<HTMLDivElement>(null);
  const turn = useSidewaysPager(grid, {
    canEarlier: shown < months.length - 1,
    canLater: shown > 0,
    onTurn: (dir) => setBack((b) => Math.min(b, months.length - 1) - dir),
  });
  const first = new Date(`${month[0].date}T12:00:00`);
  const name = first.toLocaleDateString("en-GB", {
    month: "long",
    ...(first.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  });
  // getDay() is Sunday 0, and the week here starts on Sunday.
  const lead = first.getDay();
  const metCount = month.filter((d) => d.status === "met").length;
  const joinedHere = joined !== null && joined.slice(0, 7) === month[0].date.slice(0, 7);
  return (
    <section className="mt-7" aria-label={`${name}: ${dayCount(metCount)}`}>
      <div className="-mx-1.5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => turn(-1)}
          disabled={shown >= months.length - 1}
          aria-label="Month before"
          className="grid size-12 place-items-center transition active:opacity-60 disabled:text-[#2a3542]"
        >
          <ChevronLeft size={22} />
        </button>
        <div className="text-center leading-tight">
          <h2 className="text-lg font-bold tracking-tight">{name}</h2>
          <p className="text-[13px] text-muted">
            <b className="font-semibold text-text tabular-nums">{metCount}</b> {metCount === 1 ? "day" : "days"}
            {joinedHere && ` · Joined ${ordinal(Number(joined.slice(8)))}`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => turn(1)}
          disabled={shown === 0}
          aria-label="Month after"
          className="grid size-12 place-items-center transition active:opacity-60 disabled:text-[#2a3542]"
        >
          <ChevronRight size={22} />
        </button>
      </div>
      <div ref={grid} className="mt-3 grid touch-pan-y grid-cols-7 text-center">
        {WEEKDAYS.map((d, i) => (
          <span key={i} aria-hidden className="pb-1 text-[11px] text-muted">
            {d}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {month.map((d) => {
          const circle = (
            <span
              className={`grid size-[34px] place-items-center rounded-full text-sm tabular-nums ${
                d.date === joined ? JOINED_STYLE : DAY_STYLE[d.status]
              }`}
            >
              {Number(d.date.slice(8))}
            </span>
          );
          return dayOpens(d) ? (
            <button
              key={d.date}
              type="button"
              data-day={d.date}
              onClick={() => setPicked(d.date)}
              aria-label={`${Number(d.date.slice(8))} ${name}, ${dayTime(d.seconds ?? 0)}`}
              className="grid h-11 place-items-center transition-transform duration-150 active:scale-90"
            >
              {circle}
            </button>
          ) : (
            <span key={d.date} className="grid h-11 place-items-center">
              {circle}
            </span>
          );
        })}
        {/* Six rows always, so turning to a month of five doesn't move History. */}
        {Array.from({ length: 42 - lead - month.length }, (_, i) => (
          <span key={`tail-${i}`} className="h-11" />
        ))}
      </div>
      {pickedDay && <DaySheet day={pickedDay} joined={pickedDay.date === joined} onClose={() => setPicked(null)} />}
    </section>
  );
}

/** "18th". */
function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${tail}`;
}

const JOINED_STYLE = "font-bold text-[#e8c26a] ring-[1.5px] ring-[#e8c26a] ring-inset";

const DAY_STYLE: Record<MonthDayStatus, string> = {
  met: "bg-accent/15 font-bold text-accent",
  grace: "border-[1.5px] border-dashed border-accent/45 text-muted",
  missed: "text-muted",
  today: "text-text ring-[1.5px] ring-accent ring-inset",
  future: "text-[#3a4652]",
  before: "text-[#232d38]",
};

/**
 * Settings → Daily goal: how many minutes keep the streak alive today. Per
 * sign-in, so a tester's goal is theirs. Raising it applies from today; days
 * already kept stay kept (each day stores the goal it was judged by).
 */
export function DailyGoalPicker({ className }: { className: string }) {
  const toast = useToast();
  const [goal, setGoal] = useState<number | null>(null);

  useEffect(() => {
    fetch(`/api/plays/stats?date=${localDateKey()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { goalSeconds?: number } | null) => {
        if (data?.goalSeconds) setGoal(Math.round(data.goalSeconds / 60));
      })
      .catch(() => {});
  }, []);

  // Selected on the tap, saved behind it: the pill used to wait for the
  // server before lighting, which on the VM read as a button that hadn't
  // taken the press (Nov 2026). A failed save puts the old one back.
  function pick(minutes: number) {
    if (minutes === goal) return;
    const previous = goal;
    setGoal(minutes);
    fetch("/api/streak/goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minutes, localDate: localDateKey() }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { startsTomorrow?: boolean; streakEarned?: StreakEarned };
        emitGoalChanged();
        // The lit pill already says what the goal is; only the one thing it
        // can't show is worth a toast — that today, already met, keeps its own.
        if (data.startsTomorrow) toast(`${minutes} min from tomorrow`);
        if (data.streakEarned) emitStreakEarned(data.streakEarned);
      })
      .catch(() => {
        setGoal(previous);
        toast("Couldn't change the goal. Try again.", { failed: true });
      });
  }

  return (
    <div className={className}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm">Daily goal</span>
        <span role="radiogroup" aria-label="Daily goal in minutes" className="mt-2.5 flex gap-2">
          {GOAL_MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={goal === m}
              onClick={() => pick(m)}
              className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition-[transform,background-color,color] duration-150 active:scale-95 ${
                goal === m ? "bg-accent text-black" : "bg-surface-2 text-text"
              }`}
            >
              {m} min
            </button>
          ))}
        </span>
      </span>
    </div>
  );
}


/**
 * Settings → This phone → Downloads: how much is saved for offline, and the
 * one place to clear it. Nothing downloads on its own (lib/downloads.ts), so
 * this is the whole of the storage story.
 */
export function DownloadsRow({ className, icon }: { className: string; icon?: React.ReactNode }) {
  const toast = useToast();
  const { saved, bytes } = useDownloads();
  const [confirm, setConfirm] = useState(false);
  const count = saved.size;
  return (
    <div className={className}>
      {icon}
      <span className="flex-1 text-base">Downloads</span>
      {/* The value on the right, like every other row here. */}
      <span className="text-base text-muted">
        {count === 0 ? "None" : `${count} · ${formatBytes(bytes)}`}
      </span>
      {count > 0 && (
        <button
          type="button"
          onClick={() => {
            if (!confirm) {
              setConfirm(true);
              return;
            }
            void removeAllDownloads().then(() => {
              setConfirm(false);
              toast("Downloads removed");
            });
          }}
          className={`min-h-12 shrink-0 rounded-full px-4 text-sm font-semibold ${
            confirm ? "bg-red-500/15 text-red-400" : "text-muted"
          }`}
        >
          {confirm ? "Remove all?" : "Remove all"}
        </button>
      )}
    </div>
  );
}
