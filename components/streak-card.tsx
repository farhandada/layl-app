"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import StreakMoon, { MoonBeads, MoonTally } from "@/components/streak-moon";
import StreakWeek from "@/components/streak-week";
import StreakWaiting from "@/components/streak-waiting";
import DailyGoal from "@/components/daily-goal";
import { RemindMeRow } from "@/components/daily-reminder";
import { usePlayFirst } from "@/components/home-play";
import { usePlayer } from "@/components/player-provider";
import { useAccountId } from "@/components/role-provider";
import { RIM, StreakRestore, type LostStreak } from "@/components/streak-restore";
import { useToast } from "@/components/toast-provider";
import { useStreak } from "@/components/use-streak";
import { localDateKey } from "@/lib/local-date";
import { emitStreakEarned, onStreakEarned, type StreakEarned } from "@/lib/streak-event";
import type { PlayerTrack } from "@/lib/types";
import { FULL_MOON_DAYS, moonDay, moonFraction, sundayWeek, type StreakView } from "@/lib/streak";

/** The day this account's lost streak last opened by itself: once, then it is the card's. */
const askedKey = (accountId: string) => `layl:streak-lost:${accountId}`;
/** Looked at again this often while another sheet has the screen. */
const AGAIN_MS = 1200;
/** Restore's scene is gone by then; a message under it would never be read. */
const SCENE_MS = 3500;

/**
 * The top of Home: one night card holding the streak and, under it, whatever
 * `children` gives it to play (components/home-play.tsx). The owner's picks
 * from mockups/home, Nov 26 2026: a small moon at its phase, the count, how
 * much of today's goal is left, the week as dots with the full moons earned
 * under them — then the play pill in the same card. Tapping the streak opens
 * the full view (StreakSheet).
 *
 * The moon is 40px and has no ring of beads here: filling it earns a
 * celebration and nothing else ("do we rly need it to be that big?"), so on
 * Home it must not out-shout the thing you came to play. The beads and the
 * big moon are in the sheet. Today's progress was a ring round the moon; the
 * line under the count says the same and the sheet still draws it.
 *
 * It was a one-line strip above a separate resume card until then, and
 * before that (Nov 2026, for a day) a card that took a third of the screen.
 */
export default function StreakCard({
  initial = null,
  children,
  play,
  resume = null,
  start = [],
}: {
  initial?: StreakView | null;
  children?: React.ReactNode;
  /** The one thing to play, for the scene the streak reminder opens (StreakWaiting). */
  play?: React.ReactNode;
  /** The same thing, for Restore to start inside its own tap. */
  resume?: PlayerTrack | null;
  start?: PlayerTrack[];
}) {
  const [view, load, setView] = useStreak(initial);
  const [open, setOpen] = useState(false);
  const { isPlaying } = usePlayer();
  const { play: playFirst } = usePlayFirst(resume, start);
  const accountId = useAccountId();
  const toast = useToast();

  // A streak lost yesterday (lib/streak.ts, WinBack). `lost` is what the
  // scene opened on, held so nothing changes under it as the card does.
  const winBack = view?.winBack;
  const [lost, setLost] = useState<LostStreak | null>(null);
  const [taking, setTaking] = useState(false);
  const restoring = !!winBack && (winBack.taken || taking);
  const openRestore = useCallback(() => {
    if (!view?.winBack) return;
    setLost({ ...view.winBack, goalSeconds: view.goalSeconds, todaySeconds: view.todaySeconds });
    try {
      localStorage.setItem(askedKey(accountId), localDateKey());
    } catch {
      // Private browsing: it may open itself once more.
    }
  }, [view, accountId]);

  // By itself once, the first time Home is on screen that day, and never over
  // another sheet.
  const offered = !!winBack && !restoring;
  const viewDate = view?.week.at(-1)?.date;
  useEffect(() => {
    if (!offered) return;
    const look = () => {
      if (document.hidden || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      // A Home kept from yesterday has yesterday's offer until it is read again.
      if (viewDate !== localDateKey()) return;
      try {
        if (localStorage.getItem(askedKey(accountId)) === localDateKey()) return window.clearInterval(timer);
      } catch {}
      window.clearInterval(timer);
      openRestore();
    };
    const timer = window.setInterval(look, AGAIN_MS);
    queueMicrotask(look);
    return () => window.clearInterval(timer);
  }, [offered, viewDate, accountId, openRestore]);

  // Won while it was open (enough was already listened): the other moment takes over.
  useEffect(() => onStreakEarned(({ wonBack }) => wonBack && window.setTimeout(() => setLost(null), 900)), []);

  const restore = () => {
    if (!isPlaying) playFirst();
    setTaking(true);
    const from = Date.now();
    fetch("/api/streak/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localDate: localDateKey() }),
    })
      .then(async (res) => {
        // Nothing to restore any more: the day turned over, or another phone won it.
        if (res.status === 409) return load();
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { view: StreakView; streakEarned?: StreakEarned };
        setView(data.view);
        if (data.streakEarned) emitStreakEarned(data.streakEarned);
      })
      .catch(() => {
        window.setTimeout(
          () => toast("Couldn't restore your streak. Try again.", { failed: true }),
          Math.max(0, SCENE_MS - (Date.now() - from)),
        );
      })
      .finally(() => setTaking(false));
  };

  const days = view?.streakDays ?? 0;
  const goal = view?.goalSeconds ?? 300;
  const today = view?.todaySeconds ?? 0;
  const doneToday = today >= goal;
  const left = Math.max(1, Math.ceil(((restoring ? winBack.targetSeconds : goal) - today) / 60));
  const title = winBack
    ? `${restoring ? "Restoring" : "Restore"} ${winBack.days} days`
    : days === 0
      ? "Start a streak"
      : `${days}-day streak`;
  const note = offered
    ? `Listen ${Math.round(winBack.targetSeconds / 60)} min today`
    : restoring || !doneToday
      ? `${left} min to go today`
      : null;
  // Restoring, the small moon fills back to where it was as the minutes come in.
  const fraction = restoring
    ? Math.max(RIM + 0.02, moonFraction(winBack.days) * Math.min(1, today / winBack.targetSeconds))
    : moonFraction(days);
  // A view kept on the phone from before moons were counted has none.
  const moons = view?.moons?.length ?? 0;

  return (
    <>
      <div className="relative overflow-hidden rounded-[22px] border border-[#1c2b3a] bg-[linear-gradient(180deg,#0c1e33_0%,#0a1524_100%)] p-3 pt-2">
        <NightStars />
        <button
          type="button"
          onClick={winBack ? openRestore : () => setOpen(true)}
          aria-label={
            winBack
              ? `${title}. ${note}.`
              : view
              ? `${days}-day streak${doneToday ? ", today's goal met" : `, ${left} minutes to go today`}${
                  moons ? `, ${moons} full ${moons === 1 ? "moon" : "moons"} earned` : ""
                }. Open streak.`
              : "Streak"
          }
          className="relative flex min-h-[60px] w-full items-center gap-3.5 rounded-2xl pr-2 pl-2 text-left transition active:opacity-70"
        >
          {/* Where the moon of the streak's moment goes (streak-celebration.tsx). */}
          <span data-moon-lands className="shrink-0" style={{ width: 40, height: 40 }}>
            <StreakMoon fraction={fraction} size={40} dark="#14212d" />
          </span>
          <span className={`@container min-w-0 flex-1 leading-tight ${view ? "" : "invisible"}`}>
            <span
              className="block truncate text-[18px] font-extrabold tracking-tight"
              // "Restoring 12 days" is longer than a streak's own line, and came
              // out "Restoring 12 da…": sized to the room there is, at most
              // 0.52em a letter in this face.
              style={winBack && { fontSize: `clamp(12px, calc(100cqw / ${title.length * 0.52}), 18px)` }}
            >
              {title}
            </span>
            {/* Met: the streak alone, no second line (the owner, Dec 15 2026:
                "no need to put how much u listened today under streak").
                Before that "✓ N min today", and before that "Done for today".
                The button's 60px floor holds the card's height either way. */}
            {note && <span className="mt-0.5 block truncate text-[13.5px] text-[#c0c9d3]">{note}</span>}
          </span>
          <span className="flex shrink-0 flex-col items-end" style={{ gap: 8 }}>
            {/* Inline styles, not arbitrary classes: in the iOS Simulator's
                Safari the dots drew nothing at all while Chrome drew them. */}
            {/* Sunday to Saturday (sundayWeek). Each dot carries its day's letter under it (the owner, Dec 15
                2026: "make it a lil more obvious what the 7 moons are"), so
                the row reads as this week and not as a page indicator.
                Today's letter is green, as its ring is. */}
            <span aria-hidden className="flex items-start" style={{ gap: 6 }}>
              {sundayWeek(view?.week ?? []).map((d) => {
                const isToday = d.today;
                const ringed = d.status === "today";
                const future = d.status === "future";
                return (
                  <span key={d.date} className="flex flex-col items-center" style={{ width: 10, gap: 4 }}>
                    <span style={{ display: "flex", height: 10, alignItems: "center" }}>
                      <span
                        data-streak-today={isToday ? "" : undefined}
                        data-won={d.status === "won" ? "" : undefined}
                        style={{
                          display: "block",
                          width: ringed ? 10 : 8,
                          height: ringed ? 10 : 8,

                          borderRadius: 9999,
                          boxSizing: "border-box",
                          background:
                            d.status === "met" || d.status === "won"
                              ? "#bfe9d6"
                              : d.status === "grace"
                                ? "#5b6774"
                                : ringed || future
                                  ? "transparent"
                                  : "#24323f",
                          // Won back: a met day with a ring round it, clear of the dot.
                          boxShadow: d.status === "won" ? "0 0 0 1.5px #0d1b2b, 0 0 0 2.75px #bfe9d6" : undefined,
                          // Still to come this week: an outline, where a day missed is filled.
                          border: ringed ? "2px solid var(--color-accent)" : future ? "1.5px solid #34495c" : undefined,
                        }}
                      />
                    </span>
                    <span
                      style={{
                        fontSize: 9.5,
                        lineHeight: 1,
                        fontWeight: 600,
                        color: isToday ? "var(--color-accent)" : "#7d8d9b",
                      }}
                    >
                      {dayLetter(d.date)}
                    </span>
                  </span>
                );
              })}
            </span>
            <MoonTally count={moons} className="text-[14px]" />
          </span>
        </button>
        {children && <div className="relative mt-2">{children}</div>}
      </div>
      {open && view && <StreakSheet view={view} onClose={() => setOpen(false)} />}
      {play && <StreakWaiting view={view} play={play} onRestore={openRestore} />}
      {lost &&
        createPortal(
          <StreakRestore lost={lost} play={play} onRestore={restore} onClose={() => setLost(null)} />,
          document.body,
        )}
    </>
  );
}

/** A few faint stars in the card's top right: it is a night sky, not a panel. */
function NightStars() {
  // Along the top edge and in the gap above the pill: clear of the count,
  // the week's dots and the moons earned, where a star read as a stray dot.
  const stars: [number, number, number][] = [
    [232, 9, 0.8],
    [318, 10, 0.6],
    [352, 69, 0.7],
    [262, 70, 0.6],
    [176, 68, 0.5],
  ];
  return (
    <svg
      aria-hidden
      viewBox="0 0 361 110"
      preserveAspectRatio="xMaxYMin meet"
      className="pointer-events-none absolute inset-x-0 top-0 h-[110px] w-full"
    >
      {stars.map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#fff" opacity={0.35 + r * 0.3} />
      ))}
    </svg>
  );
}

/** The full view, from a tap on the line: moon, week with day names, goal. */
function StreakSheet({ view, onClose }: { view: StreakView; onClose: () => void }) {
  const days = view.streakDays;
  const goalMin = Math.round(view.goalSeconds / 60);
  const doneToday = view.todaySeconds >= view.goalSeconds;
  const day = moonDay(days);
  const toFull = FULL_MOON_DAYS - day;
  const moons = view.moons ?? [];
  // One line, at 0 days too. It was left off there on the view that the moon
  // explains itself, but at 0 the moon is an empty disc: a grey circle beside
  // "0 days" with nothing saying it fills (the owner, Nov 22 2026, "the moon
  // space and circle"). The beads round it are drawn from 0 for the same
  // reason: fourteen dots to light is the count made visible before the
  // first one is earned.
  const line = toFull === 0 ? "Full moon" : `Full moon in ${toFull} ${toFull === 1 ? "day" : "days"}`;

  return (
    <BottomSheet usage="sheet:streak" title="Streak" onClose={onClose}>
      <div className="px-5 pb-2">
        <div className="mt-4 flex items-center gap-6 pl-2">
          <span className="relative shrink-0" style={{ width: 72, height: 72 }}>
            <MoonBeads days={day} size={72} accent={doneToday} still />
            <StreakMoon fraction={moonFraction(days)} size={72} glow={toFull === 0 ? 0.6 : 0} />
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

        <StreakWeek week={sundayWeek(view.week)} streakDays={days} className="mt-5 rounded-2xl bg-bg/60 px-2 py-3" />
        {moons.length > 0 && <FullMoons moons={moons} days={days} />}
      </div>
      <DailyGoal view={view} className="border-t border-border/60 px-5 pt-4 pb-2" />
      {/* The reminder beside the goal it is about (the owner, Nov 24 2026:
          "more easily accessible"); it was gear → Settings → Listening. */}
      <RemindMeRow className="mx-5 mt-2 mb-2 flex min-h-12 items-center gap-3 border-t border-border/60 pt-1 transition active:opacity-60" />
    </BottomSheet>
  );
}

/**
 * The full moons earned, each with the day it was, and the one being filled
 * now counted down beside them. Newest at the right; the row scrolls back
 * through the rest. Kept through a broken streak (lib/streak.ts).
 */
function FullMoons({ moons, days }: { moons: string[]; days: number }) {
  const day = moonDay(days);
  const toNext = FULL_MOON_DAYS - day;
  // On the day a moon is earned it is the newest tile; the next begins tomorrow.
  const filling = day > 0 && toNext > 0;
  // Opens on the newest, which is what was just earned, and then is the
  // finger's: said on every draw, it threw the row back to the newest each
  // second a recitation played (the owner, Dec 31 2026).
  const row = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (row.current) row.current.scrollLeft = row.current.scrollWidth;
  }, [moons.length]);
  return (
    <div className="mt-5">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[15px] font-bold">Full moons</h3>
        <MoonTally count={moons.length} className="text-[13px]" />
      </div>
      <ol
        ref={row}
        className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1"
      >
        {moons.map((date, i) => (
          <li key={date} className="w-[30%] min-w-[96px] shrink-0 rounded-2xl bg-bg/60 px-1 pt-3.5 pb-3 text-center">
            <span className="mx-auto block" style={{ width: 40, height: 40 }}>
              <StreakMoon fraction={1} size={40} />
            </span>
            <span className="mt-2 block text-[13px] font-semibold">{shortDate(date)}</span>
            <span className="block text-[11.5px] text-muted">{ordinal(i + 1)}</span>
          </li>
        ))}
        {filling && (
          <li className="w-[30%] min-w-[96px] shrink-0 rounded-2xl bg-bg/60 px-1 pt-3.5 pb-3 text-center">
            <span className="mx-auto block" style={{ width: 40, height: 40 }}>
              <StreakMoon fraction={moonFraction(days)} size={40} />
            </span>
            <span className="mt-2 block text-[13px] font-medium text-muted">
              In {toNext} {toNext === 1 ? "day" : "days"}
            </span>
            <span className="block text-[11.5px] text-muted">{ordinal(moons.length + 1)}</span>
          </li>
        )}
      </ol>
    </div>
  );
}

/** "M", "T", "W"… for a YYYY-MM-DD, read at noon so no zone moves it a day. */
function dayLetter(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "narrow" });
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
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
