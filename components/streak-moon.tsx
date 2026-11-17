import { useId } from "react";

/**
 * The streak's moon: a sliver on day one, full on day fourteen
 * (lib/streak.ts, moonFraction), drawn as the sign-in moon is — pale, lit from
 * the upper left, a few craters — so the streak reads as Layl's own rather
 * than a borrowed flame. Waxing, so lit on the right, as a young crescent is.
 *
 * Past full, `glow` grows its halo, and each thirty days adds a ring: a
 * lunar month kept.
 */
export default function StreakMoon({
  fraction,
  size,
  glow = 0,
  rings = 0,
  dark = "#16222c",
  className,
}: {
  /** 0 (new moon) to 1 (full). */
  fraction: number;
  size: number;
  /** 0 to 1, extra halo once the moon is full. */
  glow?: number;
  rings?: number;
  dark?: string;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const r = 40;
  const c = 50;
  const f = Math.max(0, Math.min(1, fraction));
  // The terminator is half an ellipse whose width runs from the full radius
  // (new and full) to nothing (half), bulging into the dark side before half
  // and into the lit side after.
  const rx = Math.abs(1 - 2 * f) * r;
  const lit =
    f <= 0
      ? null
      : f >= 1
        ? `M${c} ${c - r} A${r} ${r} 0 1 1 ${c} ${c + r} A${r} ${r} 0 1 1 ${c} ${c - r}Z`
        : `M${c} ${c - r} A${r} ${r} 0 0 1 ${c} ${c + r} A${rx} ${r} 0 0 ${f < 0.5 ? 0 : 1} ${c} ${c - r}Z`;
  const showCraters = f > 0.25;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden
      className={className}
      style={{ overflow: "visible" }}
    >
      <defs>
        <radialGradient id={`${id}-lit`} cx="62%" cy="34%" r="75%">
          <stop offset="0" stopColor="#f0fdf6" />
          <stop offset="1" stopColor="#a7d9c2" />
        </radialGradient>
        <radialGradient id={`${id}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0.5" stopColor="#d1fae5" stopOpacity={0.12 + glow * 0.18} />
          <stop offset="1" stopColor="#d1fae5" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}-lit-clip`}>{lit && <path d={lit} />}</clipPath>
      </defs>
      {f > 0 && <circle cx={c} cy={c} r={r + 18 + glow * 22} fill={`url(#${id}-glow)`} />}
      {Array.from({ length: Math.min(rings, 6) }, (_, i) => (
        <circle
          key={i}
          cx={c}
          cy={c}
          r={r + 8 + i * 6}
          fill="none"
          stroke="#d1fae5"
          strokeOpacity={0.35 - i * 0.04}
          strokeWidth={1.4}
        />
      ))}
      <circle cx={c} cy={c} r={r} fill={dark} />
      {lit && <path d={lit} fill={`url(#${id}-lit)`} />}
      {showCraters && (
        <g clipPath={`url(#${id}-lit-clip)`} fill="#86b8a1" opacity={0.55}>
          <circle cx={64} cy={36} r={6} />
          <circle cx={72} cy={56} r={4} />
          <circle cx={58} cy={66} r={3.5} />
          <circle cx={42} cy={44} r={5} />
          <circle cx={36} cy={62} r={3} />
          <circle cx={52} cy={24} r={2.5} />
        </g>
      )}
    </svg>
  );
}
