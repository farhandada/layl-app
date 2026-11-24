"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import StreakMoon from "@/components/streak-moon";
import { ayahOfTheDay, hijriOf, meaning, reference, type Today } from "@/lib/ayah-of-the-day";
import { moonPhase } from "@/lib/moon-phase";
import { sunsetMinutes } from "@/lib/sunset";

/**
 * The welcome, sign-in and invite pages' sky: tonight's moon among the
 * stars, and today's ayah lit word by word under it.
 *
 * The owner's pick, Nov 23 2026 (T on the mock-up canvas), after the moon
 * over water (components/moon-scene.tsx, removed then) and a plain night sky:
 * "I really like the design of the night sky … but the ayah of the day is
 * really cool". So the sky, with two things that change daily — the moon is
 * tonight's real phase (lib/moon-phase.ts), lit on the side it really is,
 * and the ayah is chosen for the day (lib/ayah-of-the-day.ts: Al-Kahf on
 * Jumu'ah, Ramadan's own, and so on). The moon is the streak's own drawing,
 * outline and craters, which is what keeps a full one from reading as a sun.
 * No water: the drifting horizon in the mock-up read as nothing in particular.
 *
 * Every frame is a finished picture (globals.css, "Sign-in scene", on why):
 * the server draws a day too, by its own clock, and the phone moves to its
 * own on hydration through useSyncExternalStore, which is the one way to
 * change it without a mismatch. Words light one at a time as follow-along
 * does, rest lit, and go round again; under Reduce Motion they are simply lit.
 */
export default function NightSky({ className = "" }: { className?: string }) {
  const key = useSyncExternalStore(subscribeMinute, clientKey, serverKey);
  const { phase, ayah } = useMemo(() => {
    const [dateKey, zone] = key.split("|");
    const t = todayIn(zone || undefined, dateKey);
    // Tonight's moon, from the day rather than the second, so the server and
    // the phone draw the same one for the same day.
    return { phase: moonPhase(new Date(`${dateKey}T22:00:00Z`)), ayah: ayahOfTheDay(t) };
  }, [key]);

  const lit = useLitWord(ayah.words.length, key);
  const size = ayah.words.length <= 5 ? "text-[32px]" : ayah.words.length <= 9 ? "text-[26px]" : "text-[21px]";

  return (
    <div className={`night-sky relative w-full overflow-hidden ${className}`}>
      <svg aria-hidden viewBox="0 0 390 470" preserveAspectRatio="xMidYMin slice" className="absolute inset-0 h-full w-full">
        {STARS.map((s, i) => (
          <circle
            key={i}
            cx={s.x}
            cy={s.y}
            r={s.r}
            fill="#ffffff"
            className="night-twinkle"
            style={{ animationDuration: `${s.d}s`, animationDelay: `-${s.delay}s` }}
          />
        ))}
        <g className="night-shoot">
          <line x1="150" y1="58" x2="208" y2="24" stroke="url(#night-tail)" strokeWidth="2" strokeLinecap="round" />
        </g>
        <defs>
          <linearGradient id="night-tail" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>

      <span className="absolute top-[calc(env(safe-area-inset-top)+1.5rem)] left-6 text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
        Tonight · {phase.name}
      </span>
      <span className="night-moon absolute top-[calc(env(safe-area-inset-top)+1.25rem)] right-7">
        {/* Waning is lit on the left: the same drawing, turned over. */}
        <span className="block" style={{ transform: phase.waxing ? undefined : "scaleX(-1)" }}>
          <StreakMoon fraction={phase.lit} size={96} />
        </span>
      </span>

      <div className="absolute inset-x-6 bottom-6 flex flex-col items-center gap-2 text-center">
        <span className="text-[11px] font-bold tracking-[0.16em] text-accent uppercase">Today&apos;s ayah</span>
        <p
          key={key}
          dir="rtl"
          lang="ar"
          className={`night-ayah-in flex flex-wrap justify-center gap-x-3 font-arabic leading-[1.7] ${size}`}
        >
          {ayah.words.map((w, i) => (
            <span
              key={i}
              className={i === lit ? "text-accent" : i < lit ? "text-text" : "text-text/35 transition-colors duration-300"}
            >
              {w}
            </span>
          ))}
        </p>
        <p className="max-w-[320px] text-[13px] leading-snug text-[#c0c9d3]">
          {meaning(ayah)} <span className="text-muted">· {reference(ayah)}</span>
        </p>
      </div>
    </div>
  );
}

/** Lights the words one after another, rests with all of them lit, again. */
function useLitWord(count: number, key: string): number {
  const [state, setState] = useState({ key, word: -1 });
  const reduced = useSyncExternalStore(
    () => () => {},
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
  useEffect(() => {
    if (reduced) return;
    let word = -1;
    const timer = window.setInterval(() => {
      word = word >= count + 8 ? -1 : word + 1;
      setState({ key, word });
    }, 700);
    return () => window.clearInterval(timer);
  }, [count, key, reduced]);
  if (reduced) return count;
  // A new day's words start dark, not at the old day's place.
  return state.key === key ? state.word : -1;
}

function subscribeMinute(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000);
  return () => window.clearInterval(timer);
}

/** The phone's calendar day and zone, plus whether maghrib has passed. */
function clientKey(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return keyFor(zone);
}

/** The server knows no zone: it draws the day as it is in UTC. */
function serverKey(): string {
  return keyFor("UTC");
}

function keyFor(zone: string): string {
  const now = new Date();
  const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
  const t = todayIn(zone, dateKey);
  return `${dateKey}|${zone}|${t.minutes >= t.sunset ? "evening" : "day"}`;
}

function todayIn(zone: string | undefined, dateKey: string): Today {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    dateKey,
    weekday,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    sunset: sunsetMinutes(zone, dateKey),
    hijri: hijriOf(now, zone),
  };
}

/**
 * A fixed scatter, so the sky is the same picture on every open: kept clear
 * of the moon (top right) and of the ayah (the lower half).
 */
const STARS = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: { x: number; y: number; r: number; d: number; delay: number }[] = [];
  while (out.length < 34) {
    const x = rnd() * 390;
    const y = 10 + rnd() * 450;
    const r = 0.5 + rnd() * 1.2;
    const d = 2.5 + rnd() * 3;
    const delay = rnd() * 4;
    if (Math.hypot(x - 320, y - 70) < 70) continue;
    // None behind the ayah: a white dot beside Arabic reads as a vowel mark.
    if (y > 230 && x > 12 && x < 378) continue;
    out.push({ x: +x.toFixed(1), y: +y.toFixed(1), r: +r.toFixed(2), d: +d.toFixed(2), delay: +delay.toFixed(2) });
  }
  return out;
})();
