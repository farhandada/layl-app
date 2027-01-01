"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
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
 * **The moon is under the finger, not on the stops** (the owner, Dec 31 2026:
 * "it's not like smooth"). The input had a step of 1, so it said nothing
 * between stops and the moon stood still, then hopped a third of the line.
 * The finger is read here, not by the input: given a fine step, WebKit still
 * put its value up to 16px from the finger near the ends (its thumb isn't the
 * 48px asked for). The moon is held where it was grabbed and drawn by
 * `useGlide`, not React; let go, it settles on the nearest stop. The input
 * keeps its step of 1 for the keyboard and VoiceOver.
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
  const { line, start, glideTo, whereNow } = useGlide(at / last);
  const range = useRef<HTMLInputElement>(null);
  /** The finger on the moon, and how far from its centre it took hold. */
  const held = useRef<{ pointer: number; off: number } | null>(null);

  // Ours to move: Safari's own drag of the range would answer the finger too.
  useEffect(() => {
    const input = range.current;
    const keep = (e: Event) => e.preventDefault();
    input?.addEventListener("touchstart", keep, { passive: false });
    return () => input?.removeEventListener("touchstart", keep);
  }, []);

  // Cancel, a save, or a goal changed elsewhere: the finger isn't saying.
  useEffect(() => {
    if (held.current || !range.current) return;
    range.current.value = String(at);
    glideTo(at / last);
  }, [at, last, glideTo]);
  const metToday = view.todaySeconds >= view.goalSeconds;

  /** The finger's place on the line, 0 to 1, past the ends too. */
  function under(e: PointerEvent<HTMLInputElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return (e.clientX - box.left - 24) / (box.width - 48);
  }

  function pick(stop: number) {
    const minutes = GOAL_MINUTES[stop];
    if (minutes !== shown) tapHaptic();
    setDrag(minutes);
  }

  function take(e: PointerEvent<HTMLInputElement>) {
    if (held.current || e.button !== 0 || (alert && !alert.leaving)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const finger = under(e);
    const off = whereNow() - finger;
    // On the moon, it is held where it is; elsewhere on the line, it comes.
    const onMoon = Math.abs(off) * (e.currentTarget.getBoundingClientRect().width - 48) <= 24;
    held.current = { pointer: e.pointerId, off: onMoon ? off : 0 };
    lead(e);
  }

  function lead(e: PointerEvent<HTMLInputElement>) {
    if (held.current?.pointer !== e.pointerId) return;
    const place = Math.min(1, Math.max(0, under(e) + held.current.off));
    glideTo(place, true);
    pick(Math.round(place * last));
  }

  function letGo(e: PointerEvent<HTMLInputElement>) {
    if (held.current?.pointer !== e.pointerId) return;
    lead(e);
    const stop = Math.round(Math.min(1, Math.max(0, under(e) + held.current.off)) * last);
    held.current = null;
    ask(stop);
  }

  /** The phone took the touch for itself: nothing was chosen. */
  function lost(e: PointerEvent<HTMLInputElement>) {
    if (held.current?.pointer !== e.pointerId) return;
    held.current = null;
    setDrag(null);
    glideTo(Math.max(0, (GOAL_MINUTES as readonly number[]).indexOf(settled)) / last);
  }

  function ask(stop: number) {
    const minutes = GOAL_MINUTES[stop] ?? settled;
    setDrag(null);
    if (range.current) range.current.value = String(stop);
    glideTo(stop / last);
    if (minutes !== settled) setAlert((a) => (a && !a.leaving ? a : { minutes, leaving: false }));
  }

  function dismiss() {
    setAlert((a) => (a ? { ...a, leaving: true } : a));
    // Not one asked since: the line takes a finger while this one fades.
    setTimeout(() => setAlert((a) => (a?.leaving ? null : a)), 180);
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
      <div ref={line} className="relative mt-1 h-12" style={{ "--goal-at": start } as CSSProperties}>
        <span aria-hidden className="absolute inset-x-6 top-[23px] h-0.5 rounded-full bg-[#243140]" />
        <span
          aria-hidden
          className="absolute inset-x-6 top-[23px] h-0.5 origin-left scale-x-(--goal-at) rounded-full bg-[#a7d9c2]"
        />
        {GOAL_MINUTES.map((m, i) => (
          <span
            key={m}
            aria-hidden
            className="absolute top-6 size-[5px] -translate-1/2 rounded-full transition-[background-color,box-shadow] duration-200"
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
          className="absolute top-6 left-[calc(24px+(100%-48px)*var(--goal-at))] block size-[34px] -translate-1/2 rounded-full bg-surface shadow-[0_0_18px_rgb(209_250_229/0.35)]"
        >
          {/* The streak's own moon, never emptier than a crescent: at 0 days
              it is a dark disc, and a thumb has to be seen. */}
          <StreakMoon fraction={Math.max(moonFraction(view.streakDays), 3 / FULL_MOON_DAYS)} size={34} />
        </span>
        <input
          ref={range}
          type="range"
          min={0}
          max={last}
          step={1}
          defaultValue={start * last}
          aria-labelledby={id}
          aria-valuetext={`${shown} minutes`}
          onPointerDown={take}
          onPointerMove={lead}
          onPointerUp={letGo}
          onPointerCancel={lost}
          onMouseDown={(e) => e.preventDefault()}
          // The keyboard and VoiceOver, which move it by whole stops.
          onChange={(e) => {
            glideTo(Number(e.target.value) / last);
            pick(Number(e.target.value));
          }}
          onKeyUp={(e) => ask(Number(e.currentTarget.value))}
          className="goal-range absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
        />
      </div>
      <div aria-hidden className="relative h-[18px] text-[12.5px] text-muted">
        {GOAL_MINUTES.map((m, i) => (
          <span
            key={m}
            className={`absolute -translate-x-1/2 transition-colors duration-200 ${i === at ? "font-semibold text-text" : ""}`}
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

/**
 * A place on the line from 0 to 1, kept in `--goal-at` and moved by a spring
 * that never overshoots: tight while a finger leads it (25ms behind, enough to
 * take the jerk out of uneven touches), slower as it settles. It carries its speed from one to the
 * other, and a finger can take it back mid-way.
 */
function useGlide(at: number) {
  const line = useRef<HTMLDivElement>(null);
  const [start] = useState(at);
  const [[glideTo, whereNow, stop]] = useState(() => {
    let place = at;
    let speed = 0;
    let target = at;
    let pull = 0;
    let frame = 0;
    let then = 0;
    const draw = () => line.current?.style.setProperty("--goal-at", place.toFixed(5));
    const step = (now: number) => {
      // A frame that took long moves as far as it should, up to a tenth of a second.
      const t = Math.min(0.1, Math.max(0, now - then) / 1000);
      then = now;
      const off = place - target;
      const ease = Math.exp(-pull * t);
      const push = speed + pull * off;
      place = target + (off + push * t) * ease;
      speed = (speed - pull * push * t) * ease;
      if (Math.abs(place - target) < 0.0005 && Math.abs(speed) < 0.005) {
        place = target;
        speed = 0;
        frame = 0;
      } else frame = requestAnimationFrame(step);
      draw();
    };
    const glide = (to: number, led = false) => {
      target = to;
      pull = led ? 80 : 18;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        place = to;
        speed = 0;
        draw();
      } else if (!frame && place !== to) {
        then = performance.now();
        frame = requestAnimationFrame(step);
      }
    };
    const halt = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    return [glide, () => place, halt] as const;
  });
  useEffect(() => stop, [stop]);
  return { line, start, glideTo, whereNow };
}
