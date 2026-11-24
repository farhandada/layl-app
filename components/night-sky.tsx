"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ayahOfTheDay, hijriOf, meaning, reference, type Today } from "@/lib/ayah-of-the-day";
import { glade, wavePath } from "@/lib/moon-water";
import { sunsetMinutes } from "@/lib/sunset";

/**
 * The welcome, sign-in and invite pages' scene: today's ayah in a starry
 * sky, over the moon rising out of the water.
 *
 * The owner's pick, Nov 23 2026: U on the mock-up canvas, "sky over the
 * water". The moon over water is the home-screen icon's picture and stays;
 * the night sky (deep blue, many stars, a shooting star) and an ayah chosen
 * for the day (lib/ayah-of-the-day.ts: Al-Kahf on Jumu'ah, Ramadan's own, and
 * so on) were added over it. T, the sky alone with tonight's moon phase, was
 * shipped first by mistake and replaced the same hour.
 *
 * Laid out as a column so the two never overlap: the ayah at the top, the
 * moon and water filling what is left, anchored to the bottom, so a short
 * screen (or the sign-in keyboard) loses sky above the moon, never the ayah
 * or the waterline. The moon is drawn smaller than the old scene's for the
 * same reason: the ayah, the moon and the welcome under them have to fit one
 * phone screen.
 *
 * Every frame is a finished picture (globals.css, "Sign-in scene", on why):
 * the server draws a day too, by its own clock, and the phone moves to its
 * own on hydration through useSyncExternalStore, which is the one way to
 * change it without a mismatch. Words light one at a time as follow-along
 * does, rest lit, and go round again; under Reduce Motion they are simply lit.
 */
export default function NightSky({ className = "" }: { className?: string }) {
  const key = useSyncExternalStore(subscribeMinute, clientKey, serverKey);
  const ayah = useMemo(() => {
    const [dateKey, zone] = key.split("|");
    return ayahOfTheDay(todayIn(zone || undefined, dateKey));
  }, [key]);

  const lit = useLitWord(ayah.words.length, key);
  const size = ayah.words.length <= 5 ? "text-[30px]" : ayah.words.length <= 9 ? "text-[25px]" : "text-[20px]";

  return (
    <div className={`night-sky relative flex w-full flex-col overflow-hidden ${className}`}>
      <svg aria-hidden viewBox="0 0 390 470" preserveAspectRatio="xMidYMin slice" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id="night-tail" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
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
          <line x1="300" y1="40" x2="358" y2="6" stroke="url(#night-tail)" strokeWidth="2" strokeLinecap="round" />
        </g>
      </svg>

      <div className="relative flex flex-col items-center gap-1.5 px-6 pt-[calc(env(safe-area-inset-top)+1.25rem)] text-center">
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

      <MoonOverWater />
    </div>
  );
}

/**
 * The moon rising out of four drifting swells, its light broken on the two
 * furthest. Navy, not the icon's green (the owner, Nov 23 2026: the green
 * read as grassy hills; navy "works with all the other colors" and reads as
 * sea under a full moon): the icon's scene (lib/moon-water.ts, the geometry the streak
 * moment shares), at a size that leaves room above it for the ayah.
 */
const SCENE = { w: 390, h: 300 };
const MOON = { cx: 195, cy: 150, r: 74 };
const WATER = 186;
const CRATERS: [number, number, number][] = [
  [-0.42, -0.38, 0.17], [0.3, -0.55, 0.11], [0.05, -0.18, 0.08], [0.52, -0.12, 0.14],
  [-0.68, 0.05, 0.09], [-0.15, -0.7, 0.07], [0.7, -0.42, 0.06], [-0.3, 0.22, 0.12],
  [-0.05, -0.48, 0.05], [-0.55, -0.62, 0.05], [0.12, -0.85, 0.045], [-0.82, -0.25, 0.04],
];
const WAVES = [
  { top: WATER, amp: 2.5, len: 130, phase: 0.4, fill: "#13243a", drift: 26 },
  { top: WATER + 28, amp: 4.5, len: 170, phase: 1.8, fill: "#0f1e31", drift: 21 },
  { top: WATER + 60, amp: 6.5, len: 220, phase: 3.1, fill: "#0c1828", drift: 17 },
  { top: WATER + 88, amp: 8, len: 260, phase: 0.9, fill: "#0a1422", drift: 14 },
].map((w) => ({ ...w, d: wavePath(w.top, w.amp, w.len, w.phase, SCENE.w, SCENE.h) }));
const GLADE = [glade(2, WATER + 5, WATER + 26, 110, 56, MOON.cx), glade(3, WATER + 33, WATER + 58, 72, 40, MOON.cx)];

function MoonOverWater() {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${SCENE.w} ${SCENE.h}`}
      preserveAspectRatio="xMidYMax slice"
      className="relative block min-h-0 w-full flex-1"
    >
      <defs>
        <radialGradient id="night-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0.55" stopColor="#d1fae5" stopOpacity="0.18" />
          <stop offset="1" stopColor="#d1fae5" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="night-sphere" cx="38%" cy="34%" r="75%">
          <stop offset="0" stopColor="#f0fdf6" />
          <stop offset="1" stopColor="#a7d9c2" />
        </radialGradient>
        <clipPath id="night-disc">
          <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r} />
        </clipPath>
        <linearGradient id="night-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#080d13" stopOpacity="0" />
          {/* Solid before the edge: at the edge itself a hairline of the
            front swell showed through as a green line under the scene. */}
          <stop offset="0.8" stopColor="#080d13" />
        </linearGradient>
      </defs>
      {/* Drawn before the water, so it rises out of the swells. */}
      <g className="night-rise">
        <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r * 1.55} fill="url(#night-glow)" className="login-glow" />
        <g clipPath="url(#night-disc)">
          <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r} fill="url(#night-sphere)" />
          {CRATERS.map(([dx, dy, size]) => {
            const x = MOON.cx + dx * MOON.r;
            const y = MOON.cy + dy * MOON.r;
            const r = size * MOON.r;
            return (
              <g key={`${dx},${dy}`}>
                <circle cx={x} cy={y} r={r} fill="#86b8a1" opacity="0.6" />
                <path
                  d={`M${x - r * 0.95} ${y + r * 0.3}A${r} ${r} 0 0 0 ${x + r * 0.3} ${y + r * 0.95}`}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={Math.max(0.8, r * 0.22)}
                  strokeLinecap="round"
                  opacity="0.7"
                />
              </g>
            );
          })}
        </g>
      </g>
      {WAVES.map((wave, i) => (
        <g key={wave.fill}>
          <path
            d={wave.d}
            fill={wave.fill}
            className="login-wave"
            style={{ "--wave-len": `${-wave.len}px`, animationDuration: `${wave.drift}s` } as React.CSSProperties}
          />
          {GLADE[i] && (
            <g className="login-shimmer" fill="#e8eef7" fillOpacity={0.55}>
              {GLADE[i].map(([x, y, w, h], j) => (
                <rect key={j} x={x} y={y} width={w} height={h} rx={h / 2} style={{ animationDelay: `${-j * 0.35}s` }} />
              ))}
            </g>
          )}
        </g>
      ))}
      {/* Into the page under it, so the welcome sits on night, not on a band. */}
      <rect y={SCENE.h - 80} width={SCENE.w} height="84" fill="url(#night-fade)" />
    </svg>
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
 * A fixed scatter, so the sky is the same picture on every open, kept clear
 * of the ayah at the top.
 */
const STARS = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: { x: number; y: number; r: number; d: number; delay: number }[] = [];
  while (out.length < 30) {
    const x = rnd() * 390;
    const y = 10 + rnd() * 450;
    const r = 0.5 + rnd() * 1.2;
    const d = 2.5 + rnd() * 3;
    const delay = rnd() * 4;
    // None behind the ayah at the top: a white dot beside Arabic reads as a
    // vowel mark. Those behind the moon are hidden by it, and by the water.
    if (y < 175 && x > 12 && x < 378) continue;
    out.push({ x: +x.toFixed(1), y: +y.toFixed(1), r: +r.toFixed(2), d: +d.toFixed(2), delay: +delay.toFixed(2) });
  }
  return out;
})();
