"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePlayer } from "@/components/player-provider";
import { glade, wavePath } from "@/lib/moon-water";
import { nowPlayingHeld } from "@/lib/now-playing";

/**
 * The night the streak's full-screen moments share: the sky, the water, and
 * the way out of them, which sends the moon home into the streak card. The
 * day's own moment (streak-celebration.tsx), the one before the goal
 * (streak-waiting.tsx), and a streak lost and won back (streak-restore.tsx)
 * are one place.
 */

/**
 * Where the moon's centre stands once risen. 37dvh until Dec 1 2026, which
 * left a band of bare sky between it and the water and pushed the count up
 * under the clock; lowered so the moon sits over the sea it rose from
 * (1 of mockups/streak-moon, the owner's pick).
 */
export const MOON_AT = "43dvh";

/**
 * The moment's sky, shared with the scene the streak reminder opens
 * (components/streak-waiting.tsx), so the two are one place.
 */
export const NIGHT_SKY =
  "bg-[linear-gradient(#080d13,rgba(8,13,19,0)_16dvh),radial-gradient(100%_60%_at_50%_38%,#10283b_0%,#070c12_70%)]";

export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const easeIn = (x: number) => x * x * x;
export const bump = (t: number, a: number, b: number) => Math.sin(Math.PI * seg(t, a, b));

/**
 * "Keep listening", in milliseconds from the tap (the owner's pick, Dec 29
 * 2026, mockups/streak-ending). It was a 220ms fade back to the screen
 * underneath: "it doesnt flow... it seems boring". Now the water goes down
 * and takes the week with it, and the moon goes home, into the streak card's
 * own small moon, at the phase just earned. It first became the play button
 * ("moon turning into pause button idk it dont fit"). Where the card can't
 * be seen (another screen, the full player, Home scrolled down) nothing is
 * opened or moved to reach it: the moon goes down with the water.
 */
export const FLY_AT = 60;
export const LAND_AT = 720;
export const GONE_AT = 1140;

export type Landing = { card: HTMLElement; dx: number; dy: number; scale: number };

/** The streak card's moon, if it can be seen under the moment, and the way to it. */
export function findLanding(root: HTMLElement, moon: HTMLElement): Landing | null {
  for (const el of document.querySelectorAll<HTMLElement>("[data-moon-lands]")) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    // On top there once the moment is gone: Home is still there, covered,
    // under the full player.
    const top = document.elementsFromPoint(x, y).find((e) => !root.contains(e));
    const card = el.closest("button");
    if (!top || !card || !card.contains(top)) continue;
    const m = moon.getBoundingClientRect();
    return { card, dx: x - (m.left + m.width / 2), dy: y - (m.top + m.height / 2), scale: r.width / m.width };
  }
  return null;
}

/** Everything the way out moves, `o` milliseconds in. Run backwards, it is the moon leaving the card. */
export function leavingAt(o: number, landing: Landing | null) {
  // The water starts slowly and is gone before the moon is down; the sky
  // clears over the second half, so the screen comes up under a moon already
  // most of the way there and its writing is never crossed.
  const sunk = easeIn(seg(o, 0, 460));
  const fly = easeInOut(seg(o, FLY_AT, LAND_AT));
  return {
    wordsOut: 1 - easeOut(seg(o, 0, 220)),
    skyOut: 1 - easeInOut(seg(o, 260, 640)),
    fly,
    settle: 1 - easeOut(seg(o, LAND_AT, LAND_AT + 160)),
    drop: `translateY(${sunk * 50}dvh)`,
    flight:
      o <= 0
        ? undefined
        : landing
          ? `translate(${landing.dx * fly}px, ${landing.dy * fly}px) scale(${1 + (landing.scale - 1) * fly})`
          : `translateY(${easeIn(seg(o, FLY_AT, 560)) * 75}dvh)`,
  };
}

/** The way out: `close` starts it, `o` is how far in it is, and `onClose` follows when it is over. */
export function useLeaving({
  rootRef,
  moonRef,
  reduce,
  onClose,
}: {
  rootRef: React.RefObject<HTMLElement | null>;
  moonRef: React.RefObject<HTMLElement | null>;
  reduce: boolean;
  onClose: () => void;
}) {
  // Milliseconds since it began; null until then.
  const [out, setOut] = useState<number | null>(null);
  const [landing, setLanding] = useState<Landing | null>(null);
  const leaving = out !== null;
  // Whoever opened this may draw again many times a second (Home does while
  // something plays), with a new onClose each time: in the effect below that
  // began the way out over again, for ever.
  const done = useRef(onClose);
  useEffect(() => {
    done.current = onClose;
  });

  const close = useCallback(() => {
    if (reduce) return onClose();
    if (leaving) return;
    setLanding(rootRef.current && moonRef.current ? findLanding(rootRef.current, moonRef.current) : null);
    setOut(0);
  }, [reduce, leaving, onClose, rootRef, moonRef]);

  useEffect(() => {
    if (!leaving) return;
    let raf = 0;
    let start = 0;
    const frame = (now: number) => {
      if (!start) start = now;
      if (now - start >= GONE_AT) return done.current();
      setOut(now - start);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [leaving]);

  const landed = (out ?? 0) >= LAND_AT;
  useMoonAway(landing?.card ?? null, landed);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  return { leaving, landing, close, o: out ?? 0, landed };
}

/**
 * The card's own moon is out of sight until this one is on it, or there are
 * two. Put back whatever way this ends.
 */
export function useMoonAway(card: HTMLElement | null, landed: boolean) {
  useEffect(() => {
    if (!card) return;
    const mark = landed ? "data-moon-landed" : "data-moon-coming";
    card.setAttribute(mark, "");
    return () => card.removeAttribute(mark);
  }, [card, landed]);
}

/** The ring of moonlight as it lands, at the size it has on the card. */
export function LandingRing({ o, landing, size }: { o: number; landing: Landing | null; size: number }) {
  if (!landing || o < LAND_AT) return null;
  const ring = seg(o, LAND_AT, GONE_AT);
  return (
    <span
      aria-hidden
      className="absolute rounded-full border-[#d1fae5]"
      style={{
        width: size * 0.8,
        height: size * 0.8,
        left: -size * 0.4,
        top: -size * 0.4,
        borderWidth: 1.5 / landing.scale,
        transform: `scale(${1 + 0.9 * easeOut(ring)})`,
        opacity: 0.8 * (1 - ring),
      }}
    />
  );
}

/**
 * "Keep listening" says so, so a recitation that had stopped goes on. Not on
 * Discover, where the sound is the feed's.
 */
export function useGoOn(): () => void {
  const { current, isPlaying, toggle } = usePlayer();
  const [clipSounding] = useState(nowPlayingHeld);
  return () => {
    if (current && !isPlaying && !clipSounding && window.location.pathname !== "/discover") toggle();
  };
}

/**
 * The horizon: the sign-in screen's sea (lib/moon-water.ts and its navy),
 * cut to the strip nearest the sky, with the moon's light broken across it.
 * The swells' fills meet the deep water's first colour at the bottom edge,
 * so there is no seam.
 */
const SEA_H = 60;
const SEA = [
  { top: 5, amp: 2.5, len: 130, phase: 0.4, from: "#1a3150", to: "#13243a", drift: 26 },
  { top: 27, amp: 4, len: 170, phase: 1.8, from: "#13243a", to: "#0f1e31", drift: 21 },
].map((w) => ({ ...w, d: wavePath(w.top, w.amp, w.len, w.phase, 390, SEA_H) }));
const SEA_LIGHT = [glade(2, 9, 25, 116, 76, 195), glade(3, 31, 46, 76, 40, 195)];

/** `light` is how much of the moon is on the water, 0 to 1. */
export function Sea({ light = 1 }: { light?: number }) {
  return (
    <svg viewBox={`0 0 390 ${SEA_H}`} className="block w-full shrink-0" aria-hidden>
      <defs>
        {SEA.map((w, i) => (
          <linearGradient key={i} id={`streak-sea-${i}`} x1="0" y1={w.top} x2="0" y2={SEA_H} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={w.from} />
            <stop offset="1" stopColor={w.to} />
          </linearGradient>
        ))}
      </defs>
      {SEA.map((w, i) => (
        <g key={i}>
          <path
            d={w.d}
            fill={`url(#streak-sea-${i})`}
            className="login-wave"
            style={{ "--wave-len": `${-w.len}px`, animationDuration: `${w.drift}s` } as React.CSSProperties}
          />
          <g className="login-shimmer" fill="#d1fae5" opacity={light}>
            {SEA_LIGHT[i].map(([x, y, width, height], j) => (
              <rect
                key={j}
                x={x}
                y={y}
                width={width}
                height={height}
                rx={height / 2}
                style={{ animationDelay: `${((i * 7 + j) * 0.37) % 3}s` }}
              />
            ))}
          </g>
        </g>
      ))}
    </svg>
  );
}

/**
 * Placed by a fixed sequence, so the sky is the same every time. `dim` fades
 * them as the light comes up on the horizon.
 */
export function Stars({ dim = 0 }: { dim?: number }) {
  const stars: { x: number; y: number; o: number }[] = [];
  let seed = 3;
  const next = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 40; i++) stars.push({ x: next() * 100, y: 6 + next() * 38, o: 0.3 + ((i * 7) % 10) / 14 });
  return (
    <div aria-hidden className="absolute inset-0" style={{ opacity: 1 - dim }}>
      {stars.map((s, i) => (
        <span
          key={i}
          className="streak-star absolute h-0.5 w-0.5 rounded-full bg-white"
          style={{ left: `${s.x}%`, top: `${s.y}dvh`, opacity: s.o, animationDelay: `${(i % 9) * 0.15}s` }}
        />
      ))}
    </div>
  );
}
