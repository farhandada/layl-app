"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { litPath } from "@/components/streak-moon";
import {
  clamp,
  easeInOut,
  easeOut,
  findLanding,
  LAND_AT,
  type Landing,
  LandingRing,
  leavingAt,
  MOON_AT,
  NIGHT_SKY,
  Sea,
  seg,
  Stars,
  useGoOn,
  useLeaving,
  useMoonAway,
} from "@/components/streak-scene";
import { usePlayer } from "@/components/player-provider";
import { FULL_MOON_DAYS, moonDay, moonFraction } from "@/lib/streak";

/**
 * A streak lost, and a streak won back (the owner's own idea, Dec 31 2026;
 * mockups/streak-restore, anim.html). It replaced the cloud that forgave a
 * miss by itself.
 *
 * The moon's light fails: it catches three times, each weaker, the days
 * leaving with it, and goes out. "signifying ur moon is starting over". No
 * cracks or breaking: the owner turned those down. Then what it takes to get
 * it back, the goal and its double, and Restore. On the tap the rim catches
 * again, the 5 → 10 becomes the bar it was about, and the moon goes home to
 * the streak card, where it fills as you listen. At the double it comes back
 * up, the days climb to where they would have been, and it goes home again.
 *
 * Both are pure functions of their clock, in the mock-up's own milliseconds,
 * so a number here can be looked up there.
 */

export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (x: number) => x * x * (3 - 2 * x);
const rgb = (a: number[], b: number[], k: number) => `rgb(${a.map((v, i) => Math.round(mix(v, b[i], k))).join(",")})`;
const WHITE = [244, 245, 246];
const GREY = [93, 107, 120];

/** The moon's box; its disc is 0.8 of this, as StreakMoon's is. */
export const SIZE = 200;
/** The sliver left when the light goes, and the one that catches on Restore. */
export const RIM = 0.045;

/**
 * Where the words begin, under the water's edge: most of the way down the
 * space between it and the button, so a short phone keeps the row clear of
 * the button and a tall one isn't crowded against the sea. 88px on a 852pt
 * phone, as drawn.
 */
const WORDS_AT = "calc(57dvh + max(6px, (43dvh - 232px - env(safe-area-inset-bottom)) * 0.88))";

/** The count's top: centred between the clock and the moon (see Moment). */
const COUNT_AT = `calc((max(env(safe-area-inset-top), 20px) - 11px + ${MOON_AT} - ${0.4 * SIZE}px - 110px) / 2)`;

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Milliseconds since `running` began, a render a frame until `end`; `onFirst` and `onEnd` from inside a frame. */
export function useElapsed(running: boolean, end: number, { onFirst, onEnd }: { onFirst?: () => void; onEnd?: () => void } = {}) {
  const [t, setT] = useState(0);
  const skipped = useRef(false);
  const calls = useRef({ onFirst, onEnd });
  useEffect(() => {
    calls.current = { onFirst, onEnd };
  });
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let start = 0;
    const frame = (now: number) => {
      if (!start) {
        start = now;
        calls.current.onFirst?.();
      }
      const next = skipped.current ? end : Math.min(end, now - start);
      setT(next);
      if (next < end) raf = requestAnimationFrame(frame);
      else calls.current.onEnd?.();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [running, end]);
  const skip = useCallback(() => {
    skipped.current = true;
  }, []);
  return [t, skip] as const;
}

/* ---- the moon --------------------------------------------------------- */

/**
 * StreakMoon's face, with a light that can fail: `light` is how lit it is,
 * and `reach` how far that light spreads from the limb, so it goes out from
 * the tips in and catches from the middle out.
 */
export function FailingMoon({
  fraction,
  light,
  halo,
  reach,
  rimGlow,
  rim,
  flare,
  rings = [],
  size = SIZE,
}: {
  fraction: number;
  light: number;
  halo: number;
  reach: number;
  rimGlow: number;
  rim: number;
  flare: number;
  rings?: { r: number; width: number; opacity: number; color: string }[];
  size?: number;
}) {
  const id = useId().replace(/:/g, "");
  const u = (name: string) => `url(#${id}-${name})`;
  const d = litPath(Math.max(fraction, 0.02)) ?? undefined;
  const seas = (
    <g transform="translate(50 50) scale(1.2121) translate(-50 -50)" fill="#86b8a1">
      <g filter={u("softer")}>
        <ellipse cx={40} cy={38} rx={11} ry={9} opacity={0.34} />
        <ellipse cx={57} cy={47} rx={9} ry={11} opacity={0.3} />
        <ellipse cx={44} cy={62} rx={8} ry={6} opacity={0.26} />
        <ellipse cx={64} cy={66} rx={6} ry={5} opacity={0.24} />
      </g>
      <g filter={u("soft")}>
        <circle cx={30} cy={54} r={3} opacity={0.3} />
        <circle cx={56} cy={27} r={2.6} opacity={0.28} />
        <circle cx={70} cy={40} r={2.2} opacity={0.26} />
        <circle cx={52} cy={73} r={2.4} opacity={0.26} />
      </g>
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden style={{ overflow: "visible", display: "block" }}>
      <defs>
        <radialGradient id={`${id}-lit`} cx="62%" cy="34%" r="75%">
          <stop stopColor="#f0fdf6" />
          <stop offset="1" stopColor="#a7d9c2" />
        </radialGradient>
        <radialGradient id={`${id}-limb`} cx="38%" cy="34%" r="70%">
          <stop offset=".55" stopColor="#3d6b5c" stopOpacity="0" />
          <stop offset="1" stopColor="#3d6b5c" stopOpacity=".38" />
        </radialGradient>
        <radialGradient id={`${id}-halo`}>
          <stop offset=".40" stopColor="#d1fae5" stopOpacity=".36" />
          <stop offset=".64" stopColor="#d1fae5" stopOpacity=".11" />
          <stop offset="1" stopColor="#d1fae5" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-flare`}>
          <stop stopColor="#f0fdf6" />
          <stop offset=".25" stopColor="#d1fae5" stopOpacity=".55" />
          <stop offset="1" stopColor="#6ee7b7" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-dark`} cx="60%" cy="36%" r="75%">
          <stop stopColor="#1b2c39" />
          <stop offset="1" stopColor="#0e1922" />
        </radialGradient>
        <radialGradient id={`${id}-reach`} gradientUnits="userSpaceOnUse" cx="90" cy="50" r={Math.max(0.01, reach)}>
          <stop offset=".45" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${id}-catch`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
          <rect x="-20" y="-20" width="140" height="140" fill={u("reach")} />
        </mask>
        <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.9" />
        </filter>
        <filter id={`${id}-softer`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.9" />
        </filter>
        <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <clipPath id={`${id}-disc`}>
          <circle cx="50" cy="50" r="40" />
        </clipPath>
        <clipPath id={`${id}-lit-clip`}>
          <path d={d} />
        </clipPath>
      </defs>
      <circle cx="50" cy="50" r="78" fill={u("halo")} opacity={clamp(halo)} />
      <circle cx="50" cy="50" r="40" fill={u("dark")} />
      <g clipPath={u("disc")} opacity="0.17">
        {seas}
      </g>
      <g mask={u("catch")}>
        {rimGlow > 0 && <path d={d} fill="#d1fae5" filter={u("glow")} opacity={rimGlow} />}
        <g opacity={clamp(light)}>
          <path d={d} fill={u("lit")} />
          <g clipPath={u("lit-clip")}>
            {seas}
            <circle cx="50" cy="50" r="40" fill={u("limb")} opacity="0.8" />
          </g>
        </g>
      </g>
      <circle cx="50" cy="50" r="40" fill="none" stroke="#d1fae5" strokeOpacity={rim} />
      {rings.map((g, i) => (
        <circle key={i} cx="50" cy="50" r={g.r} fill="none" stroke={g.color} strokeWidth={g.width} opacity={g.opacity} />
      ))}
      {flare > 0 && <ellipse cx="89.5" cy="50" rx="17" ry="24" fill={u("flare")} opacity={flare} />}
    </svg>
  );
}

/* ---- the count -------------------------------------------------------- */

/** The days, rolling: `n` may be between two, and then both are on their way past. */
export function Count({ n, grey, wordsOut, top = COUNT_AT }: { n: number; grey: number; wordsOut: number; top?: string }) {
  const whole = Math.floor(n);
  const color = rgb(WHITE, GREY, grey);
  return (
    <div
      className="absolute inset-x-0 text-center"
      style={{ top, opacity: wordsOut, transform: `translateY(${(wordsOut - 1) * 14}px)`, color }}
    >
      {/* Taller than the number by what it rolls through, its edges soft, and
          short of the label so a number on its way in never crosses it. */}
      <div
        aria-hidden
        className="relative -mt-[18px] h-[98px] overflow-hidden"
        style={{ maskImage: "linear-gradient(transparent 4%,#000 22%,#000 88%,transparent 99%)", WebkitMaskImage: "linear-gradient(transparent 4%,#000 22%,#000 88%,transparent 99%)" }}
      >
        {[whole, whole + 1].map((v) =>
          Math.abs(n - v) < 1 ? (
            <p
              key={v}
              className="absolute inset-x-0 text-[78px] leading-none font-black tracking-[-0.05em] tabular-nums"
              style={{ transform: `translateY(${18 + (n - v) * 92}px)` }}
            >
              {v}
            </p>
          ) : null,
        )}
      </div>
      <p className="mt-0.5 text-xl font-bold">day streak</p>
    </div>
  );
}

/** A number that lingers on each whole day on its way. */
export const rolling = (p: number) => {
  const whole = Math.floor(p);
  return whole + smooth(smooth(p - whole));
};

export const HORIZON =
  "pointer-events-none absolute inset-x-[-15%] top-[calc(57dvh-110px)] h-[220px] bg-[radial-gradient(50%_50%_at_50%_50%,rgba(209,250,229,.38),rgba(52,211,153,.10)_45%,transparent_70%)]";
export const DEEP = "-mt-px flex-1 bg-[linear-gradient(#0f1e31_0,#0c1828_150px,#080d13_420px)]";
const HEADING = "absolute inset-x-4 text-center text-[min(28px,7.8vw)] leading-[1.12] font-extrabold tracking-[-0.025em] text-balance";
export const PILL =
  "flex min-h-14 w-full items-center justify-center rounded-full bg-text text-base font-extrabold text-bg outline-none transition-transform active:scale-[0.97]";

/* ---- lost ------------------------------------------------------------- */

/**
 * The light: dips, catches, dips lower. Three catches in 1.7s, so under two
 * a second, well inside what is safe for anyone light can hurt.
 */
const LIGHT: [number, number][] = [
  [1300, 1], [1440, 0.5], [1650, 0.91], [2000, 0.86], [2140, 0.3], [2390, 0.68], [2640, 0.6],
  [2770, 0.22], [3020, 0.5], [3500, 0.74], [3980, 0.96], [4150, 0.82], [4330, 1], [4720, 0],
];
function lightAt(t: number): number {
  if (t <= LIGHT[0][0]) return LIGHT[0][1];
  const i = LIGHT.findIndex(([at]) => t < at);
  if (i < 0) return 0;
  const [[a, from], [b, to]] = [LIGHT[i - 1], LIGHT[i]];
  const tremor = t < 4300 ? 0.035 * Math.sin(t / 37) + 0.025 * Math.sin(t / 23 + 1) : 0;
  return mix(from, to, smooth(seg(t, a, b))) * (1 + tremor);
}

/** Everything is in by here; it waits for a tap. */
const WAIT_AT = 7000;
/** Restore's own beats are in the mock-up's time, where the tap was here. */
const TAP = 8000;
/** From the tap to leaving for the streak card. */
const STAY_MS = 2200;

export type LostStreak = {
  /** What the streak was. */
  days: number;
  goalSeconds: number;
  targetSeconds: number;
  /** Listened today already; it counts. */
  todaySeconds: number;
  /** Restore was tapped before this opened: it opens on the bar. */
  taken: boolean;
};

export function StreakRestore({
  lost,
  play,
  onRestore,
  onClose,
}: {
  lost: LostStreak;
  /** What to play, offered when this is opened again with nothing playing. */
  play: React.ReactNode;
  /** Runs inside the tap, which is what lets it start the sound on an iPhone. */
  onRestore: () => void;
  onClose: () => void;
}) {
  const { isPlaying } = usePlayer();
  const [reduce] = useState(reducedMotion);
  const [tapped, setTapped] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const moonRef = useRef<HTMLDivElement>(null);
  const { leaving, landing, close, o, landed } = useLeaving({ rootRef, moonRef, reduce, onClose });
  const [intro, skip] = useElapsed(!lost.taken && !reduce, WAIT_AT);
  const [since] = useElapsed(tapped && !reduce, STAY_MS, { onEnd: close });

  const t = lost.taken ? TAP + STAY_MS : tapped ? TAP + since : reduce ? WAIT_AT : intro;
  const waiting = t >= WAIT_AT && t < TAP;
  const caught = t > TAP + 90;

  const restore = () => {
    if (tapped || leaving) return;
    onRestore();
    if (reduce) return onClose();
    setTapped(true);
  };

  // The moon.
  const full = moonFraction(lost.days);
  const fall = easeInOut(seg(t, 2700, 3950));
  const again = seg(t, TAP + 90, TAP + 760);
  const fraction = mix(full, RIM, fall) + (caught ? 0.02 * easeInOut(seg(t, TAP + 1400, TAP + STAY_MS)) : 0);
  const light = caught
    ? easeOut(seg(t, TAP + 90, TAP + 260)) * (1 + 0.5 * Math.sin(Math.PI * seg(t, TAP + 90, TAP + 900)))
    : lightAt(t);
  const area = Math.pow(fraction / full, 0.55);
  const halo = light * Math.max(area, 0.16);
  const reach = caught
    ? 210 * easeInOut(again)
    : t < 4330
      ? 400
      : 150 * Math.pow(1 - smooth(seg(t, 4330, 4720)), 1.6);
  const flare = caught
    ? 0.95 * Math.sin(Math.PI * Math.pow(seg(t, TAP + 60, TAP + 900), 0.5))
    : 0.5 * Math.sin(Math.PI * seg(t, 4380, 4790));
  // The water answers the light a moment late.
  const late = t - 70;
  const water = clamp(
    caught ? light * 0.26 : lightAt(late) * Math.pow(mix(full, RIM, easeInOut(seg(late, 2700, 3950))) / full, 0.55),
  );
  const night = seg(t, 4400, 5200) * (1 - 0.35 * easeOut(again));

  // The days leave with the light: what is left of one is what is left of the other.
  const days = rolling(t < 4380 ? mix(lost.days, 1, fall) : 1 - easeInOut(seg(t, 4380, 4800)));

  // The words, then the offer; on the tap they make way for the bar.
  const gone = easeOut(seg(t, TAP + 80, TAP + 330));
  const line = (a: number, b: number, out: number): React.CSSProperties => {
    const into = easeOut(seg(t, a, b));
    return { opacity: into * (1 - out), transform: `translateY(${(1 - into) * 12 - out * 10}px)` };
  };
  const goIn = easeOut(seg(t, TAP + 380, TAP + 820));
  const buttonIn = easeOut(seg(t, 6420, 6900));
  const buttonOut = easeInOut(seg(t, TAP + 110, TAP + 430));
  const toGo = Math.ceil((lost.targetSeconds - lost.todaySeconds) / 60);

  const { wordsOut, skyOut, fly, settle, drop, flight } = leavingAt(o, landing);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={lost.taken ? `Restoring your ${lost.days}-day streak` : "You’ve lost your streak"}
      onClick={!tapped && !lost.taken && t < WAIT_AT ? skip : undefined}
      className={`streak-moment fixed inset-0 z-[85] overflow-hidden text-text ${landed ? "pointer-events-none" : ""}`}
    >
      <div aria-hidden className={`absolute inset-0 ${NIGHT_SKY}`} style={{ opacity: skyOut }}>
        <Stars dim={0.38 * (1 - night)} />
      </div>
      <div aria-hidden className={HORIZON} style={{ opacity: (0.14 + 0.7 * water) * wordsOut }} />

      <Count n={days} grey={smooth(seg(t, 4380, 4850))} wordsOut={wordsOut} />

      <div
        className="pointer-events-none absolute left-1/2"
        style={{ top: MOON_AT, width: 0, height: 0, transform: flight, zIndex: leaving && landing ? 1 : undefined }}
      >
        <div ref={moonRef} className="absolute" style={{ width: SIZE, height: SIZE, left: -SIZE / 2, top: -SIZE / 2, opacity: settle }}>
          <FailingMoon
            fraction={fraction}
            light={light}
            halo={halo * (1 - fly)}
            reach={reach}
            rimGlow={clamp(light) * clamp(1 - fraction / 0.3) * 0.85}
            rim={0.24 + 0.1 * seg(t, 2700, 3950)}
            flare={flare}
          />
        </div>
        {/* Nothing is thrown off a dark moon. */}
        {caught && <LandingRing o={o} landing={landing} size={SIZE} />}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-[57dvh] bottom-0 flex flex-col" style={{ transform: drop }}>
        <Sea light={0.15 + 0.85 * water} />
        <div className={DEEP} />
      </div>

      <div className="pointer-events-none absolute inset-x-0" style={{ top: WORDS_AT, transform: drop, opacity: wordsOut }}>
        {t < TAP + 340 && (
          <>
            <h2 className={`${HEADING} top-0`} style={line(5080, 5560, gone)}>
              You’ve lost your streak
            </h2>
            <p
              className="absolute inset-x-4 top-10 text-center text-base font-medium text-[#a9b6c4]"
              style={line(5230, 5710, easeOut(seg(t, TAP + 110, TAP + 360)))}
            >
              Restore it by listening double today
            </p>
          </>
        )}
        {t > TAP && toGo > 0 && (
          <h2
            className={`${HEADING} top-[22px] tabular-nums`}
            style={{ opacity: goIn, transform: `translateY(${(1 - goIn) * 12}px)` }}
          >
            {toGo} min to go
          </h2>
        )}
        <Offer t={t} goal={lost.goalSeconds / 60} target={lost.targetSeconds / 60} heard={clamp(lost.todaySeconds / lost.targetSeconds)} />
      </div>

      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="absolute top-[max(env(safe-area-inset-top),20px)] left-3 z-10 flex h-12 w-12 items-center justify-center rounded-full text-[#8b96a3] transition-opacity active:opacity-60"
        style={{ opacity: seg(t, 6420, 6900) * wordsOut, pointerEvents: t > 6600 && !leaving ? undefined : "none" }}
      >
        <X size={22} />
      </button>

      <div
        className="absolute inset-x-6 bottom-[calc(1.25rem+env(safe-area-inset-bottom))]"
        style={{ transform: drop, opacity: wordsOut, pointerEvents: leaving ? "none" : undefined }}
      >
        {lost.taken ? (
          isPlaying ? (
            <button type="button" onClick={close} className={PILL}>
              Keep listening
            </button>
          ) : (
            // The pill's own tap starts the sound; this steps aside as it bubbles up.
            <div onClick={close}>{play}</div>
          )
        ) : (
          buttonOut < 1 && (
            <div style={{ opacity: buttonIn * (1 - buttonOut), transform: `translateY(${(1 - buttonIn) * 16 + buttonOut * 14}px)` }}>
              <button type="button" onClick={restore} className={PILL} style={{ pointerEvents: waiting ? undefined : "none" }}>
                Restore {lost.days} days
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
}

/**
 * 5 min → 10 min, and on the tap that same row becomes the bar: the arrow is
 * its track and the 10 its far end. Drawn 393 wide, as the mock-up is, and
 * centred. `heard` is how much of it today already has.
 */
function Offer({ t, goal, target, heard }: { t: number; goal: number; target: number; heard: number }) {
  const goalIn = easeOut(seg(t, 5480, 5900));
  const arrow = easeInOut(seg(t, 5760, 6120));
  const targetIn = easeOut(seg(t, 5980, 6340));
  const m = easeInOut(seg(t, TAP + 160, TAP + 820));
  const shown = Math.round(mix(goal, target, easeOut(seg(t, 6020, 6640))));
  const tip = 156 + 23 * arrow;
  const x0 = mix(156, 37, m);
  const x1 = mix(tip, 356, m);
  const y = mix(114, 95, easeOut(seg(t, TAP + 160, TAP + 440)));
  const head = seg(t, 5900, 6120) * (1 - seg(t, TAP + 120, TAP + 260));
  const fill = easeOut(seg(t, TAP + 700, TAP + 1000));
  const targetY = mix(128, 123, m) + (1 - targetIn) * 12;
  const bold = { fontWeight: 800 };
  const unit = { fontWeight: 700 };
  return (
    <svg
      viewBox="0 0 393 140"
      width={393}
      height={140}
      className="absolute top-0 left-1/2 -ml-[196.5px] overflow-visible tabular-nums"
      role="img"
      aria-label={`${goal} minutes, doubled to ${target}`}
    >
      <g fill="#7a8794" opacity={goalIn * (1 - seg(t, TAP + 120, TAP + 340))} transform={`translate(0 ${(1 - goalIn) * 12})`}>
        <text x="112" y="123" fontSize="26" textAnchor="end" style={bold}>
          {goal}
        </text>
        <text x="116" y="123" fontSize="13" style={unit}>
          min
        </text>
      </g>
      {arrow > 0 && (
        <path
          d={`M${x0} ${y}L${Math.max(x0 + 0.01, x1)} ${y}`}
          strokeWidth={mix(2, 10, m)}
          stroke={rgb([122, 135, 148], [26, 42, 56], m)}
          strokeLinecap="round"
        />
      )}
      {fill > 0 && (
        <path d={`M37 95L${37.01 + 319 * heard * fill} 95`} stroke="#34d399" strokeWidth={10 * fill} strokeLinecap="round" />
      )}
      {head > 0 && (
        <path
          d={`M${tip - 5.5 * head} ${y - 5.5 * head}L${tip} ${y}L${tip - 5.5 * head} ${y + 5.5 * head}`}
          fill="none"
          stroke="#7a8794"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={1 - seg(t, TAP + 120, TAP + 280)}
        />
      )}
      <g fill="#34d399" opacity={targetIn}>
        <text
          x={mix(252, 331, m)}
          y={targetY}
          fontSize={mix(46, 15, m)}
          textAnchor="end"
          style={{ ...bold, letterSpacing: `${mix(-0.04, 0, m)}em` }}
        >
          {shown}
        </text>
        <text x={mix(255, 335, m)} y={targetY} fontSize={mix(23, 15, m)} style={unit}>
          min
        </text>
      </g>
      <text x="32" y="123" fontSize="15" fill="#8b97a4" opacity={easeOut(seg(t, TAP + 620, TAP + 920))} style={unit}>
        0 min
      </text>
    </svg>
  );
}

/* ---- won back --------------------------------------------------------- */

/** Up out of the card, the days climbing, the moon whole again, the words. */
const LIFT_MS = 820;
const CLIMB_AT = 900;
const POP_AT = 1970;
const WON_END = 3050;
/** A streak that passes fourteen on its way begins the next moon: this one goes dark first. */
const TURN_AT = 1560;
const TURNED_AT = 1700;

/**
 * The double is in: yesterday counts after all. `days` is the streak with the
 * missed day and today both in it.
 */
export function StreakWon({ days, onClose }: { days: number; onClose: () => void }) {
  const [reduce] = useState(reducedMotion);
  const rootRef = useRef<HTMLDivElement>(null);
  const moonRef = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState<Landing | null>(null);
  const [began, setBegan] = useState(reduce);
  const { leaving, landing, close, o: outMs, landed } = useLeaving({ rootRef, moonRef, reduce, onClose });
  const [clock, skip] = useElapsed(!reduce, WON_END, {
    // Measured once it is laid out and before it has been seen.
    onFirst: () => {
      if (rootRef.current && moonRef.current) setFrom(findLanding(rootRef.current, moonRef.current));
      setBegan(true);
    },
  });
  const goOn = useGoOn();
  const t = reduce ? WON_END : clock;
  useMoonAway(leaving ? null : (from?.card ?? null), false);

  // The way in is the way out, backwards.
  const o = leaving ? outMs : LAND_AT * (1 - seg(t, 0, LIFT_MS));
  const { wordsOut, skyOut, fly, settle, drop, flight } = leavingAt(o, leaving ? landing : from);

  const lost = Math.max(1, days - 2);
  const before = moonFraction(lost);
  const after = moonFraction(days);
  const turns = moonDay(lost) + 2 > FULL_MOON_DAYS;
  const climb = easeInOut(seg(t, CLIMB_AT, POP_AT));
  const fraction = !turns
    ? mix(before, after, climb)
    : t < TURNED_AT
      ? mix(before, 1, easeInOut(seg(t, CLIMB_AT, TURN_AT)))
      : after;
  const light = turns ? 1 - smooth(seg(t, TURN_AT, TURNED_AT)) + smooth(seg(t, TURNED_AT, POP_AT)) : 1;
  const pop = Math.sin(Math.PI * seg(t, POP_AT - 120, POP_AT + 620));
  const rings = [
    { at: POP_AT, color: "#34d399", opacity: 0.95, width: 1.5 },
    { at: POP_AT + 130, color: "#d1fae5", opacity: 0.8, width: 1 },
  ].flatMap((g) => {
    const z = seg(t, g.at, g.at + 900);
    return z > 0 && z < 1
      ? [{ r: 40 * (1 + 0.95 * easeOut(z)), width: g.width * (1 - z * 0.6), opacity: g.opacity * Math.pow(1 - z, 1.4), color: g.color }]
      : [];
  });
  const wordsIn = easeOut(seg(t, POP_AT + 80, POP_AT + 560));
  const buttonIn = easeOut(seg(t, POP_AT + 360, POP_AT + 840));

  const keepListening = () => {
    if (leaving) return;
    goOn();
    close();
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Your streak is back: ${days} days`}
      onClick={t < WON_END ? skip : undefined}
      className={`fixed inset-0 z-[90] overflow-hidden text-text ${landed ? "pointer-events-none" : ""}`}
      style={{ visibility: began ? undefined : "hidden" }}
    >
      <div aria-hidden className={`absolute inset-0 ${NIGHT_SKY}`} style={{ opacity: skyOut }}>
        <Stars dim={0.3} />
      </div>
      <div aria-hidden className={HORIZON} style={{ opacity: (0.14 + 0.7 * mix(0.6, 1, climb)) * wordsOut }} />

      <Count n={rolling(days * climb)} grey={1 - smooth(seg(t, CLIMB_AT, CLIMB_AT + 500))} wordsOut={wordsOut} />

      <div
        className="pointer-events-none absolute left-1/2"
        style={{ top: MOON_AT, width: 0, height: 0, transform: flight, zIndex: fly > 0 && (leaving ? landing : from) ? 1 : undefined }}
      >
        <div
          ref={moonRef}
          className="absolute"
          style={{
            width: SIZE,
            height: SIZE,
            left: -SIZE / 2,
            top: -SIZE / 2,
            opacity: leaving ? settle : 1,
            transform: pop > 0 ? `translateY(${-10 * pop}px) scale(${1 + 0.06 * pop})` : undefined,
          }}
        >
          <FailingMoon
            fraction={fraction}
            light={light}
            halo={(mix(0.62, 1, climb) + 0.5 * pop) * light * (1 - fly)}
            reach={400}
            rimGlow={clamp(1 - fraction / 0.3) * 0.85 * light}
            rim={0.28}
            flare={0}
            rings={rings}
          />
        </div>
        {leaving && <LandingRing o={o} landing={landing} size={SIZE} />}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-[57dvh] bottom-0 flex flex-col" style={{ transform: drop }}>
        <Sea light={mix(0.66, 1, climb)} />
        <div className={DEEP} />
      </div>

      <div className="pointer-events-none absolute inset-x-0" style={{ top: WORDS_AT, transform: drop, opacity: wordsOut }}>
        <h2 className={`${HEADING} top-[22px]`} style={{ opacity: wordsIn, transform: `translateY(${(1 - wordsIn) * 12}px)` }}>
          Your streak is back
        </h2>
      </div>
      <div
        className="absolute inset-x-6 bottom-[calc(1.25rem+env(safe-area-inset-bottom))]"
        style={{ transform: drop, opacity: wordsOut * buttonIn, pointerEvents: buttonIn > 0.5 && !leaving ? undefined : "none" }}
      >
        <button type="button" onClick={keepListening} className={PILL} style={{ translate: `0 ${(1 - buttonIn) * 16}px` }}>
          Keep listening
        </button>
      </div>
    </div>
  );
}
