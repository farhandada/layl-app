import { wavePath } from "@/lib/moon-water";

/**
 * The night behind every step of first-open: sign-in's sky, kept on from
 * Get started to Home (the owner, Nov 26 2026: "make it as consistent as it
 * is, across the app … we could definitely revamp like the entire thing").
 * Until then the welcome was the night sky and every step after it a flat
 * black page, which read as two apps. One of these sits behind the steps and
 * does not move as they slide over it, so it is one sky, not a picture of a
 * sky on each page.
 */
export function SkyBackdrop() {
  return <div aria-hidden className="night-sky pointer-events-none absolute inset-0" />;
}

/**
 * The stars, for where there is sky to see them in: the tour, over its sea.
 * Not behind the steps that are words and controls (a picture to pick, times
 * to choose) — a star beside a word reads as a full stop, and one sat in
 * "8 PM" and another in "Change it any time" the first time this was drawn.
 */
export function Stars({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 390 540" preserveAspectRatio="xMidYMin slice" className={`pointer-events-none ${className}`}>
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
    </svg>
  );
}

/** Scattered once, the same on the server and the phone: no Math.random. */
const STARS = Array.from({ length: 46 }, (_, i) => {
  const rand = (k: number) => {
    const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  return {
    x: +(rand(1) * 390).toFixed(1),
    // Thinner toward the horizon, as a real sky is.
    y: +(Math.pow(rand(2), 1.3) * 520).toFixed(1),
    r: +(0.5 + rand(3) * 0.9).toFixed(2),
    d: +(2.4 + rand(4) * 2.6).toFixed(1),
    delay: +(rand(5) * 4).toFixed(1),
  };
});

/**
 * The sea under that sky: sign-in's four drifting swells (the same
 * `wavePath`, colours and drift), without its moon, fading into the page
 * below. As wide as the screen, 110 units tall of 390.
 */
const SEA = { w: 390, h: 110 };
const SWELLS = [
  { top: 6, amp: 2.5, len: 130, phase: 0.4, fill: "#13243a", drift: 26 },
  { top: 30, amp: 4, len: 170, phase: 1.8, fill: "#0f1e31", drift: 21 },
  { top: 56, amp: 6, len: 220, phase: 3.1, fill: "#0c1828", drift: 17 },
  { top: 80, amp: 7.5, len: 260, phase: 0.9, fill: "#0a1422", drift: 14 },
].map((s) => ({ ...s, d: wavePath(s.top, s.amp, s.len, s.phase, SEA.w, SEA.h) }));

export function Horizon({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${SEA.w} ${SEA.h}`}
      className={`pointer-events-none block w-full ${className}`}
      style={{ aspectRatio: `${SEA.w} / ${SEA.h}`, ...style }}
    >
      <defs>
        <linearGradient id="first-sea-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#080d13" stopOpacity="0" />
          <stop offset="0.8" stopColor="#080d13" />
        </linearGradient>
      </defs>
      {SWELLS.map((s) => (
        <path
          key={s.fill}
          d={s.d}
          fill={s.fill}
          className="login-wave"
          style={{ "--wave-len": `${-s.len}px`, animationDuration: `${s.drift}s` } as React.CSSProperties}
        />
      ))}
      <rect y={SEA.h - 72} width={SEA.w} height="76" fill="url(#first-sea-fade)" />
    </svg>
  );
}

/** The one box first-open puts things in: the pane today's ayah sits in. */
export const GLASS = "rounded-[24px] border border-white/10 bg-white/[0.055] backdrop-blur-sm";
