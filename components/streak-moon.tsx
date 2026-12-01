import { useId } from "react";

/**
 * The streak's moon: a sliver on day one, full on day fourteen
 * (lib/streak.ts, moonFraction), drawn as the sign-in moon is — pale, lit from
 * the upper left, a few craters — so the streak reads as Layl's own rather
 * than a borrowed flame. Waxing, so lit on the right, as a young crescent is.
 *
 * A moon is fourteen days and then a new one begins (lib/streak.ts); each one
 * finished is counted by `MoonTally`. `glow` is the full moon's halo, for the
 * moment it is earned. `rings` is left from when the moon stayed full and
 * gained a ring per thirty days; nothing passes it now.
 *
 * The disc is outlined while it fills. Without it the dark side was the sky's
 * own colour and a 3-day moon read as a "C", not as a moon three fourteenths
 * of the way to full — the owner didn't notice it filling at all (Nov 2026).
 * A full moon has no dark side to show, and goes without, as the icon does.
 *
 * Its face is the app icon's (scripts/build-icon-svg.ts), since Dec 1 2026:
 * soft seas and a few small craters, blurred, and a limb darkening to the
 * edge, at the icon's own places scaled from its r33 moon to this r40 one.
 * The owner asked for the streak's moon "better looking, more consistent";
 * it had flat crater dots of its own while the icon and the mark had this
 * face. Picked 1 of mockups/streak-moon (the icon's face as it is) over the
 * seas made stronger, and stronger with the outline kept.
 */
export default function StreakMoon({
  fraction,
  size,
  glow = 0,
  rings = 0,
  dark = "#16222c",
  from,
  highlight = 0,
  waning = false,
  smooth = false,
  className,
}: {
  /** 0 (new moon) to 1 (full). */
  fraction: number;
  size: number;
  /** 0 to 1, extra halo once the moon is full. */
  glow?: number;
  rings?: number;
  dark?: string;
  /**
   * The phase before today's: the slice between it and `fraction` is painted
   * in the accent at `highlight` strength, so the day's growth is the thing
   * you see rather than a 1/14 change in a crescent.
   */
  from?: number;
  /** 0 to 1, how bright the new slice is. */
  highlight?: number;
  /** Past full and emptying: lit on the left, the dark coming in from the right. */
  waning?: boolean;
  /**
   * For a moon whose phase is animated continuously (the first-open tour):
   * the halo comes up with the light and the craters are there from the
   * first sliver, where a still moon's switch on at a threshold — a pop,
   * once the phase is moving through it.
   */
  smooth?: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const r = 40;
  const c = 50;
  const f = clamp(fraction);
  const lit = litPath(f, c, r, waning);
  const before = from === undefined ? null : litPath(clamp(Math.min(from, f)), c, r, waning);
  const showCraters = smooth ? f > 0 : f > 0.25;
  const halo = smooth ? Math.min(1, f * 4) : 1;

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
          <stop offset="0.5" stopColor="#d1fae5" stopOpacity={(0.12 + glow * 0.18) * halo} />
          <stop offset="1" stopColor="#d1fae5" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-limb`} cx="38%" cy="34%" r="70%">
          <stop offset="0.55" stopColor="#3d6b5c" stopOpacity="0" />
          <stop offset="1" stopColor="#3d6b5c" stopOpacity="0.38" />
        </radialGradient>
        <clipPath id={`${id}-lit-clip`}>{lit && <path d={lit} />}</clipPath>
        <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.9" />
        </filter>
        <filter id={`${id}-softer`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.9" />
        </filter>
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
      {lit &&
        (before !== null && highlight > 0 ? (
          <>
            {/* Today's slice: the whole lit shape in the accent, then the
                part that was already lit drawn over it in moonlight. */}
            <path d={lit} fill={`url(#${id}-lit)`} />
            <path d={lit} fill="#34d399" opacity={highlight} />
            {before && <path d={before} fill={`url(#${id}-lit)`} />}
          </>
        ) : (
          <path d={lit} fill={`url(#${id}-lit)`} />
        ))}
      {showCraters && (
        <g clipPath={`url(#${id}-lit-clip)`}>
          <g transform="translate(50 50) scale(1.2121) translate(-50 -50)" fill="#86b8a1">
            <g filter={`url(#${id}-softer)`}>
              <ellipse cx={40} cy={38} rx={11} ry={9} opacity={0.34} />
              <ellipse cx={57} cy={47} rx={9} ry={11} opacity={0.3} />
              <ellipse cx={44} cy={62} rx={8} ry={6} opacity={0.26} />
              <ellipse cx={64} cy={66} rx={6} ry={5} opacity={0.24} />
            </g>
            <g filter={`url(#${id}-soft)`}>
              <circle cx={30} cy={54} r={3} opacity={0.3} />
              <circle cx={56} cy={27} r={2.6} opacity={0.28} />
              <circle cx={70} cy={40} r={2.2} opacity={0.26} />
              <circle cx={52} cy={73} r={2.4} opacity={0.26} />
            </g>
          </g>
          <circle cx={c} cy={c} r={r} fill={`url(#${id}-limb)`} opacity={0.8} />
        </g>
      )}
      {f < 1 && <circle cx={c} cy={c} r={r} fill="none" stroke="#d1fae5" strokeOpacity={0.28} strokeWidth={1.6} />}
    </svg>
  );
}

/**
 * The fourteen nights to a full moon, as beads round it: lit up to
 * yesterday, and today's pops in green when the slice lights. The count of
 * what's left made visible, rather than only said underneath.
 */
export function MoonBeads({
  days,
  filled = true,
  accent = true,
  still = false,
  size,
}: {
  days: number;
  /** Whether today's bead is lit yet; the celebration lights it on its beat. */
  filled?: boolean;
  /** The newest bead in the accent — today's, once today's goal is met. */
  accent?: boolean;
  /** No pop: the sheet's beads sit still. */
  still?: boolean;
  size: number;
}) {
  const n = 14;
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      className="absolute"
      style={{ width: size * 1.36, height: size * 1.36, left: -size * 0.18, top: -size * 0.18 }}
    >
      {Array.from({ length: n }, (_, i) => {
        const a = (-90 + (i * 360) / n) * (Math.PI / 180);
        const x = 50 + 47 * Math.cos(a);
        const y = 50 + 47 * Math.sin(a);
        const isToday = i === days - 1;
        const lit = i < days - 1 || (isToday && filled);
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={isToday && filled && accent ? 2.9 : 2.3}
            fill={isToday && filled && accent ? "#34d399" : lit ? "#d1fae5" : "#24323f"}
            className={isToday && filled && accent && !still ? "streak-bead-pop" : undefined}
          />
        );
      })}
    </svg>
  );
}

/**
 * How many full moons have been earned: a small gold moon and a plain number.
 * Beside the week on Home and in the streak sheet. Not a disc on the moon
 * itself, which the owner turned down ("kinda dont like how the numbes
 * look", Nov 26 2026) — there it read as a notification badge.
 */
export function MoonTally({ count, size = 13, className = "" }: { count: number; size?: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={`flex items-center gap-1.5 leading-none font-bold tabular-nums ${className}`}
      aria-label={`${count} full ${count === 1 ? "moon" : "moons"} earned`}
    >
      <span
        aria-hidden
        style={{
          display: "block",
          width: size,
          height: size,
          borderRadius: 9999,
          background: "radial-gradient(circle at 62% 34%, #f6e3a6, var(--color-gold))",
          boxShadow: "0 0 6px rgba(230,196,106,.45)",
        }}
      />
      <span aria-hidden>{count}</span>
    </span>
  );
}

function clamp(n: number) {
  return Math.max(0, Math.min(1, n));
}

/**
 * The lit part of a waxing moon, in the moon's 100-unit box (centre 50,
 * radius 40). Exported for the streak moment, which outlines today's slice
 * before it is lit. The terminator is half an ellipse whose
 * width runs from the full radius (new and full) to nothing (half), bulging
 * into the dark side before half and into the lit side after.
 */
export function litPath(f: number, c = 50, r = 40, waning = false): string | null {
  if (f <= 0) return null;
  if (f >= 1) return `M${c} ${c - r} A${r} ${r} 0 1 1 ${c} ${c + r} A${r} ${r} 0 1 1 ${c} ${c - r}Z`;
  const rx = Math.abs(1 - 2 * f) * r;
  // Waning is the same shape mirrored: the left limb, and the terminator
  // bulging the other way.
  if (waning) return `M${c} ${c - r} A${r} ${r} 0 0 0 ${c} ${c + r} A${rx} ${r} 0 0 ${f < 0.5 ? 1 : 0} ${c} ${c - r}Z`;
  return `M${c} ${c - r} A${r} ${r} 0 0 1 ${c} ${c + r} A${rx} ${r} 0 0 ${f < 0.5 ? 0 : 1} ${c} ${c - r}Z`;
}
