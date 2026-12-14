"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { AccountPicture } from "@/components/account-avatar";
import { useSidewaysPager } from "@/components/use-sideways-pager";
import { minutesOf, weekStartKey, type Ranked } from "@/lib/circle-sky";
import { parseAvatar } from "@/lib/account-identity";
import { listenParts } from "@/lib/listen-time";
import type { CircleDays } from "@/lib/circles";
import type { Role } from "@/lib/auth";

/**
 * Day by day: a week's days as chips, one picked, and everyone's time that
 * day under it, most first (the owner's pick 3 of `mockups/circle-days-2`,
 * Dec 11 2026, after the table of bare minutes read "very vague"). Whoever
 * listened most that day wears a crown (3A, theirs too), everyone tied for
 * it, no one at nothing. That is the one place a day's "winner" is marked:
 * the board itself still marks none (Nov 29 2026). The days you were the
 * most wear one over their date, the date gold (pick 2, Dec 11).
 *
 * The list swiped sideways goes back a day at a time (the owner, Dec 11
 * 2026: a swipe "goes to the previous day, not week"), from Sunday into
 * the Saturday before, the chips following; the chips swiped, or the arrows,
 * go a week and land on the end nearest where you were: back on that
 * week's Saturday, forward on its Sunday (the owner, Dec 13 2026: from Sunday
 * it "shouldn't go to the other Sunday. Rather, it should just go to like
 * the Saturday of that previous week"), so a week turned carries on from the last one. Back to the circle's first
 * day and no further (`getCircleDays`, which also leaves each member out
 * of the days before they joined). Right is earlier, as on the account
 * calendar.
 *
 * It opens at once on this week from the board's own figures and the
 * history comes in behind them, so the sheet never waits on the network.
 */
const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const ROW_PX = 62;

export default function CircleDaysSheet({
  circleId,
  weekRanked,
  today,
  onClose,
}: {
  circleId: string;
  weekRanked: Ranked[];
  today: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<CircleDays>(() => fromBoard(weekRanked, today));
  // One picked day; its week is read off it, so a day's step across
  // Sunday and a week's step can't disagree about where the sheet is.
  const [picked, setPicked] = useState(today);

  useEffect(() => {
    let off = false;
    fetch(`/api/circles/${circleId}?date=${today}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((d: CircleDays | null) => {
        if (!off && d && Array.isArray(d.days)) setData(d);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [circleId, today]);

  const clamp = (key: string) => (key < data.start ? data.start : key > data.today ? data.today : key);
  const date = clamp(picked);
  const firstWeek = weekStartKey(data.start);
  const thisWeek = weekStartKey(data.today);
  const weekStart = weekStartKey(date);
  const weeksBack = dayIndex(weekStart, thisWeek) / 7;
  // The days a week may be picked on: not before the circle, not after today.
  const lo = weekStart === firstWeek ? dayIndex(weekStart, data.start) : 0;
  const hi = weekStart === thisWeek ? dayIndex(weekStart, data.today) : 6;
  const day = dayIndex(weekStart, date);

  const list = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  useSidewaysPager(list, {
    canEarlier: date > data.start,
    canLater: date < data.today,
    onTurn: (dir) => setPicked((d) => clamp(addDays(clamp(d), dir))),
  });
  const turnWeek = useSidewaysPager(strip, {
    canEarlier: weekStart > firstWeek,
    canLater: weekStart < thisWeek,
    // The week before opens on its Saturday, the week after on its Sunday.
    onTurn: (dir) => setPicked((d) => clamp(addDays(weekStartKey(clamp(d)), dir < 0 ? -1 : 7))),
  });

  const rows = standings(data, date);
  const most = rows[0]?.minutes ?? 0;

  // Your #1 days this week: a crown over the date (the owner's pick 2 of
  // `mockups/circle-days-3`, Dec 11 2026), on the same rule as the crown on
  // the name: the most that day, ties too, never at nothing.
  const mine = DAY_LETTERS.map((_, i) => {
    const r = standings(data, addDays(weekStart, i));
    const me = r.find((x) => x.me);
    return !!me && me.minutes > 0 && me.minutes === r[0].minutes;
  });

  return (
    <BottomSheet
      title="Past days"
      header={<h2 className="px-5 pt-2 text-[22px] font-bold tracking-tight">Past days</h2>}
      onClose={onClose}
    >
      <div className="pb-4">
        <div className="mx-3 flex h-12 items-center justify-between">
          <button
            type="button"
            onClick={() => turnWeek(-1)}
            disabled={weekStart <= firstWeek}
            aria-label="Week before"
            className="grid size-12 place-items-center transition active:opacity-60 disabled:text-[#2a3542]"
          >
            <ChevronLeft size={22} />
          </button>
          <div className="text-center leading-tight">
            <p className="text-[15px] font-bold">{weekTitle(weeksBack, weekStart)}</p>
            <p className="text-[12.5px] font-semibold text-muted">
              {weeksBack < 2 ? weekRange(weekStart) : weekStart === firstWeek ? "Circle started" : " "}
            </p>
          </div>
          <button
            type="button"
            onClick={() => turnWeek(1)}
            disabled={weekStart >= thisWeek}
            aria-label="Week after"
            className="grid size-12 place-items-center transition active:opacity-60 disabled:text-[#2a3542]"
          >
            <ChevronRight size={22} />
          </button>
        </div>

        <div ref={strip} data-day-strip className="touch-pan-y">
          <div className="mt-4 flex justify-between px-4">
            {DAY_LETTERS.map((letter, i) => {
              const out = i < lo || i > hi;
              return (
                <button
                  key={i}
                  type="button"
                  disabled={out}
                  onClick={() => setPicked(addDays(weekStart, i))}
                  aria-pressed={i === day}
                  aria-label={`${longDate(addDays(weekStart, i))}${mine[i] && !out ? ", you listened the most" : ""}`}
                  className={`relative flex h-[58px] w-11 flex-col items-center justify-center gap-0.5 rounded-[14px] transition active:opacity-60 ${
                    i === day ? "bg-[#1c2632]" : ""
                  }`}
                >
                  {mine[i] && !out && (
                    <span className="absolute -top-[11px] left-1/2 -translate-x-1/2" data-my-day>
                      <Crown label="" />
                    </span>
                  )}
                  <span className={`text-[11px] font-bold ${i === day ? "text-muted" : "text-[#6b7785]"}`}>{letter}</span>
                  <span
                    className={`text-[16px] font-bold tabular-nums ${
                      out ? "text-[#2a3542]" : mine[i] ? "text-[#e8c26a]" : i === day ? "text-text" : "text-[#b7c2cf]"
                    }`}
                  >
                    {Number(addDays(weekStart, i).slice(8))}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div ref={list} data-day-list className="touch-pan-y">
          <p className="px-5 pt-[18px] pb-1.5 text-[13px] font-semibold text-muted">{longDate(date)}</p>
          {/* Held at everyone's height, so a day before someone joined doesn't shrink the sheet. */}
          <ol style={{ minHeight: data.members.length * ROW_PX }}>
            {rows.map((r) => (
              <li
                key={r.accountId}
                className={`flex items-center gap-3 border-t border-border px-5 ${r.me ? "bg-accent/[0.07]" : ""}`}
                style={{ height: ROW_PX }}
              >
                <AccountPicture size={36} role={r.role as Role} name={r.name} avatar={parseAvatar(r.avatar)} />
                <div className="min-w-0 flex-1">
                  <p className={`flex items-center gap-1.5 text-[15px] font-semibold ${r.me ? "text-accent" : ""}`}>
                    <span className="truncate">{r.me ? "You" : r.name}</span>
                    {r.minutes > 0 && r.minutes === most && <Crown />}
                  </p>
                  <div className="mt-[7px] h-[5px] rounded-full bg-[#1a2430]">
                    <div
                      className={`h-full rounded-full ${r.me ? "bg-accent" : "bg-[#cfd8e3]"}`}
                      style={{ width: most ? `${(100 * r.minutes) / most}%` : 0 }}
                    />
                  </div>
                </div>
                <span className="w-[74px] text-right text-[16px] font-extrabold tabular-nums">
                  {r.minutes === 0 ? (
                    <span className="text-[#3a4652]">–</span>
                  ) : (
                    listenParts(r.minutes).map((p, i) => (
                      <span key={p.unit}>
                        {i > 0 && " "}
                        {p.value}
                        <span className="ml-0.5 text-[12px] font-semibold text-muted">{p.unit === "h" ? "h" : "m"}</span>
                      </span>
                    ))
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </BottomSheet>
  );
}

/** The day's most, gold as the board's leader is. */
function Crown({ label = "Most this day" }: { label?: string }) {
  return (
    <svg viewBox="0 0 16 12" width={16} height={12} aria-label={label || undefined} aria-hidden={!label || undefined} role={label ? "img" : undefined} className="shrink-0">
      <path d="M1 3l3.6 3L8 1l3.4 5L15 3l-1.6 8H2.6z" fill="#e8c26a" />
    </svg>
  );
}

/** Everyone in the circle on a day, most first, members only from the day they joined. */
function standings(data: CircleDays, date: string) {
  const seconds = new Map(data.days.filter((d) => d.date === date).map((d) => [d.accountId, d.seconds]));
  return data.members
    .filter((m) => m.from <= date)
    .map((m) => ({ ...m, minutes: minutesOf(seconds.get(m.accountId) ?? 0) }))
    .sort((a, b) => b.minutes - a.minutes || Number(b.me) - Number(a.me) || a.name.localeCompare(b.name));
}

/** This week from the board, before the history arrives. */
function fromBoard(weekRanked: Ranked[], today: string): CircleDays {
  const start = weekStartKey(today);
  return {
    start,
    today,
    members: weekRanked.map((r) => ({
      accountId: r.accountId,
      name: r.name,
      role: r.role,
      avatar: r.avatar,
      me: r.me,
      from: start,
    })),
    days: weekRanked.flatMap((r) =>
      r.weekDays.map((seconds, i) => ({ accountId: r.accountId, date: addDays(start, i), seconds })),
    ),
  };
}

function addDays(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function dayIndex(weekStart: string, key: string): number {
  return Math.round((Date.parse(`${key}T12:00:00Z`) - Date.parse(`${weekStart}T12:00:00Z`)) / 86_400_000);
}

const fmt = (key: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });

/** "Dec 6 – 12", or "Nov 29 – Dec 5" across a month. */
function weekRange(start: string): string {
  const end = addDays(start, 6);
  const a = fmt(start, { month: "short", day: "numeric" });
  return start.slice(5, 7) === end.slice(5, 7) ? `${a} – ${Number(end.slice(8))}` : `${a} – ${fmt(end, { month: "short", day: "numeric" })}`;
}

function weekTitle(weeksBack: number, start: string): string {
  if (weeksBack === 0) return "This week";
  if (weeksBack === 1) return "Last week";
  return weekRange(start);
}

/** "Sunday, Dec 7". */
function longDate(key: string): string {
  return fmt(key, { weekday: "long", month: "short", day: "numeric" });
}
