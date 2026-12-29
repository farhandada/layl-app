"use client";

import { useId, useState } from "react";
import PhoneAlert from "@/components/phone-alert";
import StreakMoon from "@/components/streak-moon";
import { useToast } from "@/components/toast-provider";
import { tapHaptic } from "@/lib/haptic";
import { localDateKey } from "@/lib/local-date";
import { FULL_MOON_DAYS, GOAL_MINUTES, moonFraction, type StreakView } from "@/lib/streak";
import { emitGoalChanged, emitStreakEarned, type StreakEarned } from "@/lib/streak-event";

/**
 * The streak sheet's Daily goal: a line with four stops, the streak's moon
 * for a thumb, and an iPhone alert that asks before the goal changes (the
 * owner's picks, Dec 14 2026: the alert from four named references, then 2 of
 * mockups/goal-change's slider board). It was four mint pills that changed
 * the goal on the tap; five rounds of sheets and buttons in their place all
 * read "too AI", and what didn't was a control with some weight to it.
 *
 * The control underneath is a real `<input type="range">`, unseen over the
 * drawn line, as Auto scroll's switch is: it is a slider to VoiceOver and to
 * the keyboard, and a sheet already leaves a range input's drags alone
 * (use-swipe-to-close.ts). Nothing is asked until the finger lets go, and
 * nothing at all when it lets go where it began.
 *
 * When a change starts is the server's rule (setGoalMinutes): a day already
 * met keeps its goal and the new one waits for tomorrow; otherwise it is
 * today's at once. The alert says which before the yes, from the same two
 * numbers the server will use, and the line afterwards is the server's own
 * answer. `nextGoalSeconds` keeps "starting tomorrow" on a sheet opened later.
 */
export default function DailyGoal({ view, className = "" }: { view: StreakView; className?: string }) {
  const toast = useToast();
  const id = useId();
  /** Minutes under the finger, while it is down. */
  const [drag, setDrag] = useState<number | null>(null);
  const [alert, setAlert] = useState<{ minutes: number; leaving: boolean } | null>(null);
  /** What the last save here answered, until the sheet is closed. */
  const [saved, setSaved] = useState<{ minutes: number; startsTomorrow: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const settled = saved?.minutes ?? Math.round((view.nextGoalSeconds ?? view.goalSeconds) / 60);
  const tomorrow = saved ? saved.startsTomorrow : view.nextGoalSeconds !== undefined;
  const shown = drag ?? (alert && !alert.leaving ? alert.minutes : settled);
  const at = Math.max(0, (GOAL_MINUTES as readonly number[]).indexOf(shown));
  const last = GOAL_MINUTES.length - 1;
  // Where the real thumb's centre can be: 24px in from each end.
  const x = `calc(24px + (100% - 48px) * ${at / last})`;
  const metToday = view.todaySeconds >= view.goalSeconds;

  function letGo(input: HTMLInputElement) {
    // After the event: a tap on the line moves the value as the finger lifts.
    setTimeout(() => {
      const minutes = GOAL_MINUTES[Number(input.value)] ?? settled;
      setDrag(null);
      if (minutes !== settled) setAlert((a) => a ?? { minutes, leaving: false });
    }, 0);
  }

  function dismiss() {
    setAlert((a) => (a ? { ...a, leaving: true } : a));
    setTimeout(() => setAlert(null), 180);
  }

  function change(minutes: number) {
    if (busy) return;
    setBusy(true);
    fetch("/api/streak/goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minutes, localDate: localDateKey() }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { startsTomorrow?: boolean; streakEarned?: StreakEarned };
        setSaved({ minutes, startsTomorrow: !!data.startsTomorrow });
        emitGoalChanged();
        if (data.streakEarned) emitStreakEarned(data.streakEarned);
      })
      .catch(() => toast("Couldn't change the goal. Try again.", { failed: true }))
      .finally(() => {
        setBusy(false);
        dismiss();
      });
  }

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between text-sm">
        <span id={id}>Daily goal</span>
        <span data-goal-says className="text-muted">
          {tomorrow && drag === null && !alert ? `${settled} min starting tomorrow` : `${shown} min`}
        </span>
      </div>
      <div className="relative mt-1 h-12">
        <span aria-hidden className="absolute inset-x-6 top-[23px] h-0.5 rounded-full bg-[#243140]" />
        <span
          aria-hidden
          className="goal-fill absolute top-[23px] left-6 h-0.5 rounded-full bg-[#a7d9c2]"
          style={{ width: `calc((100% - 48px) * ${at / last})` }}
        />
        {GOAL_MINUTES.map((m, i) => (
          <span
            key={m}
            aria-hidden
            className="absolute top-6 size-[5px] -translate-1/2 rounded-full"
            style={{
              left: `calc(24px + (100% - 48px) * ${i / last})`,
              background: i <= at ? "#d1fae5" : "#5b6774",
              boxShadow: i <= at ? "0 0 6px #d1fae5" : undefined,
            }}
          />
        ))}
        <span
          aria-hidden
          data-goal-moon
          className="goal-moon absolute top-6 block size-[34px] -translate-1/2 rounded-full bg-surface shadow-[0_0_18px_rgb(209_250_229/0.35)]"
          style={{ left: x }}
        >
          {/* The streak's own moon, never emptier than a crescent: at 0 days
              it is a dark disc, and a thumb has to be seen. */}
          <StreakMoon fraction={Math.max(moonFraction(view.streakDays), 3 / FULL_MOON_DAYS)} size={34} />
        </span>
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={at}
          aria-labelledby={id}
          aria-valuetext={`${shown} minutes`}
          onChange={(e) => {
            const minutes = GOAL_MINUTES[Number(e.target.value)];
            if (minutes !== shown) tapHaptic();
            setDrag(minutes);
          }}
          onPointerUp={(e) => letGo(e.currentTarget)}
          onPointerCancel={(e) => letGo(e.currentTarget)}
          onKeyUp={(e) => letGo(e.currentTarget)}
          className="goal-range absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
        />
      </div>
      <div aria-hidden className="relative h-[18px] text-[12.5px] text-muted">
        {GOAL_MINUTES.map((m, i) => (
          <span
            key={m}
            className={`absolute -translate-x-1/2 ${i === at ? "font-semibold text-text" : ""}`}
            style={{ left: `calc(24px + (100% - 48px) * ${i / last})` }}
          >
            {m}
          </span>
        ))}
      </div>
      {alert && (
        <PhoneAlert
          title="Change daily goal?"
          line={`${alert.minutes} min starting ${metToday ? "tomorrow" : "today"}.`}
          other={{ label: "Cancel", onPick: dismiss }}
          main={{ label: "Change", onPick: () => change(alert.minutes) }}
          leaving={alert.leaving}
          busy={busy}
          onDismiss={dismiss}
        />
      )}
    </div>
  );
}
