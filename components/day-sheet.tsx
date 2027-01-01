"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import { useLiveToday } from "@/components/use-live-today";
import { bigTimeSize, listenTime } from "@/lib/listen-time";
import { localDateKey } from "@/lib/local-date";
import type { DayReciter } from "@/lib/listen-days";
import type { MonthDay } from "@/lib/streak";

/**
 * A length of listening inside one day. Whole minutes, floored, so "9 min"
 * never sits beside a 10-minute goal it didn't meet; under a minute in
 * seconds, because "0 min" on a day that was listened to reads as a bug
 * (the same lesson as Most listened's "0 min", lib/queries.ts).
 */
export function dayTime(seconds: number): string {
  if (seconds > 0 && seconds < 60) return `${Math.floor(seconds)} sec`;
  return listenTime(Math.floor(seconds / 60));
}

/**
 * Whether a calendar day has anything to open: something listened or
 * started, today (its goal still counting), or a day the streak forgave
 * or won back.
 * A missed day with nothing on record, one before you joined and one still
 * to come stay plain numbers.
 */
export function dayOpens(d: MonthDay): boolean {
  return !!d.seconds || !!d.plays || d.status === "today" || d.status === "grace" || d.status === "won";
}

/** Each reciter's row, so the sheet is its full height before the names arrive. */
const ROW_PX = 60;

type Loaded = { date: string; reciters: DayReciter[] | "failed" };

/**
 * One day of your own listening, opened from its circle on the account
 * calendar (the owner, Dec 14 2026: "show those stats from that day, like
 * listened, how many plays"). What the day's rows hold and nothing more:
 * time listened, the goal it was judged by, recitations started, and whose
 * they were. Not *which* recitations: no table keeps a day's tracks, and
 * TrackState's last-played is only the latest play, so a list built from it
 * would be a wrong label on every day but the last.
 *
 * The figures come with the calendar, so the sheet opens complete; only the
 * reciters' names are fetched, into rows already kept for them (the count
 * comes with the day), so nothing moves when they land. Today counts along
 * while something plays, as the streak line does (useLiveToday).
 */
export default function DaySheet({ day, joined, onClose }: { day: MonthDay; joined: boolean; onClose: () => void }) {
  const isToday = day.date === localDateKey();
  const live = useLiveToday(isToday ? (day.seconds ?? 0) : null);
  const seconds = live ?? day.seconds ?? 0;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const rows = day.reciters ?? 0;
  useEffect(() => {
    if (!rows) return;
    let gone = false;
    fetch(`/api/plays/day?date=${day.date}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { reciters: DayReciter[] }) => {
        if (!gone) setLoaded({ date: day.date, reciters: data.reciters });
      })
      .catch(() => {
        if (!gone) setLoaded({ date: day.date, reciters: "failed" });
      });
    return () => {
      gone = true;
    };
  }, [day.date, rows]);
  const reciters = loaded?.date === day.date ? loaded.reciters : null;
  // Today can gain a reciter between the calendar's read and this one: the
  // answer's own length then, or its last row would be cut off.
  const shown = Array.isArray(reciters) ? reciters.length : rows;

  const date = new Date(`${day.date}T12:00:00`);
  const title = date.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  });
  const tag = isToday ? "Today" : joined ? "Joined" : null;

  const goal = day.goalSeconds;
  const met = day.status === "met" || (isToday && goal !== undefined && seconds >= goal);
  const plays = day.plays ?? 0;

  return (
    <BottomSheet
      title={title}
      usage="sheet:day"
      header={
        <div className="px-5 pt-2">
          <h2 className="text-[22px] font-bold tracking-tight">{title}</h2>
          {tag && <p className="text-[13px] text-muted">{tag}</p>}
        </div>
      }
      onClose={onClose}
    >
      <div data-day-sheet={day.date} className="px-5 pt-4 pb-4">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-muted">Listened</p>
            {/* 140: the sheet's edges, the gap and "Goal · 15 min". */}
            <p
              data-day-listened
              className="leading-[1.05] font-bold tracking-[-0.035em] whitespace-nowrap tabular-nums"
              style={{ fontSize: bigTimeSize(dayTime(seconds), 140) }}
            >
              {dayTime(seconds)}
            </p>
          </div>
          <div className="shrink-0 text-right whitespace-nowrap">
            <p className="text-xs text-muted">{goal ? `Goal · ${Math.round(goal / 60)} min` : "Goal"}</p>
            <p data-day-goal className="text-[17px] font-semibold">
              {met ? (
                <span className="inline-flex items-center gap-1 text-accent">
                  <Check size={17} strokeWidth={3} />
                  Met
                </span>
              ) : day.status === "won" ? (
                <span className="text-accent">Restored</span>
              ) : day.status === "grace" ? (
                <span className="text-muted">Streak kept</span>
              ) : isToday && goal ? (
                <span>{dayTime(Math.ceil((goal - seconds) / 60) * 60)} to go</span>
              ) : (
                <span className="text-muted">Not met</span>
              )}
            </p>
          </div>
        </div>

        {(plays > 0 || shown > 0) && (
          <div className="mt-4 flex gap-6 border-t border-border pt-3 text-[13px] text-muted">
            {plays > 0 && (
              <span data-day-plays>
                <b className="font-semibold text-text tabular-nums">{plays.toLocaleString("en-GB")}</b>{" "}
                {plays === 1 ? "play" : "plays"}
              </span>
            )}
            {shown > 0 && (
              <span>
                <b className="font-semibold text-text tabular-nums">{shown}</b> {shown === 1 ? "reciter" : "reciters"}
              </span>
            )}
          </div>
        )}

        {shown > 0 && (
          <ul
            data-day-reciters
            className="mt-4 divide-y divide-border/60 overflow-hidden rounded-[14px] bg-surface-2/50"
            style={{ height: shown * ROW_PX + (shown - 1) }}
          >
            {reciters === "failed" ? (
              <li className="grid h-full place-items-center text-sm text-muted">Couldn&apos;t load</li>
            ) : reciters ? (
              reciters.map((r) => (
                <li key={r.id}>
                  <PrefetchLink
                    href={`/reciter/${r.id}`}
                    className="flex items-center gap-3 px-3 transition active:bg-surface-2"
                    style={{ height: ROW_PX }}
                  >
                    <ReciterAvatar name={r.name} src={r.photoUrl} className="aspect-square w-10 shrink-0 rounded-full" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.name}</span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">{dayTime(r.seconds)}</span>
                  </PrefetchLink>
                </li>
              ))
            ) : (
              Array.from({ length: rows }, (_, i) => (
                <li key={i} aria-hidden className="flex items-center gap-3 px-3" style={{ height: ROW_PX }}>
                  <span className="size-10 shrink-0 rounded-full bg-text/[0.06]" />
                  <span className="h-3 w-32 rounded-full bg-text/[0.06]" />
                </li>
              ))
            )}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
}
