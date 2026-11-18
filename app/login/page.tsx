import LoginForm from "@/components/login-form";

export const metadata = { title: "Sign in · Layl" };

/**
 * Sign-in, as the home-screen icon blown up to fill the top of the screen.
 *
 * Chosen in Nov 2026 from four "bold and branded" concepts (Figma file
 * "Layl sign-in — bold"). It is the icon at full width, so the tap goes from
 * the icon to the same picture, larger. The scene is the
 * icon's own geometry (public/icons/icon.svg: moon at 50/48 r22, water from
 * 58), stretched; `xMidYMax slice` keeps the waterline and moon anchored at
 * the bottom of the band on any width and crops only sky.
 *
 * The moon is pale with a cratered surface rather than a flat green disc,
 * which on this scale read as a setting sun (see CRATERS); the water rolls
 * (see WAVES). The home-screen icon is this same moon over swells
 * (public/icons/icon.svg). It was put back to the flat original for a night
 * and then restored at the user's word, Nov 2026 — so the tap still goes from
 * the icon to the same picture, larger.
 *
 * It moves (app/globals.css, "Sign-in scene"): the moon rises out of the water
 * on arrival, its light shimmers on the bands, stars come out, and the copy
 * settles in under it — from the first frame, which is a finished picture
 * rather than an empty one. CSS only — no library, nothing to load — and none of it
 * under Reduce Motion, where the scene simply stands as the icon does.
 */
/** The moon's disc in the scene's own units; the water starts at y=282. */
const MOON = { cx: 195, cy: 230, r: 112 };

/**
 * Craters as [dx, dy, radius] in units of the moon's radius, from its centre.
 * Until Nov 2026 the moon was a flat green disc with a green halo, and it was
 * taken for a sun; a surface and a pale colour are what make it a moon. Chosen
 * from four drafts (cratered green, crescent, pale, gibbous) — the pale one,
 * which leaves the green to the water and the buttons. Most of these sit
 * above the waterline (dy < 0.46), which is the part anyone sees.
 */
const CRATERS: [number, number, number][] = [
  [-0.42, -0.38, 0.17], [0.3, -0.55, 0.11], [0.05, -0.18, 0.08],
  [0.52, -0.12, 0.14], [-0.68, 0.05, 0.09], [-0.15, -0.7, 0.07],
  [0.7, -0.42, 0.06], [-0.3, 0.22, 0.12], [0.25, 0.2, 0.06],
  [-0.05, -0.48, 0.05], [0.45, 0.32, 0.05], [-0.55, -0.62, 0.05],
  [0.12, -0.85, 0.045], [-0.82, -0.25, 0.04], [0.82, 0.1, 0.045],
  [-0.2, -0.05, 0.035], [0.62, -0.68, 0.035], [-0.62, 0.32, 0.04],
];

/** The maria — the darker seas that give a full moon its face — blurred soft. */
const MARIA = [
  "M150 160C170 140 205 148 212 170C220 195 196 210 176 204C152 198 136 182 150 160Z",
  "M214 196C232 184 262 190 266 212C270 232 248 246 228 240C210 234 200 210 214 196Z",
  "M120 210C132 196 156 200 160 220C163 240 140 252 126 244C112 236 110 222 120 210Z",
  "M228 140C240 130 258 136 258 150C258 164 240 170 230 162C222 156 220 146 228 140Z",
];

/**
 * The water: four swells from the horizon (282) down, the old three bands'
 * greens plus a fourth. Until Nov 2026 these were three flat bars; chosen from
 * four drafts (moonlit sea, waves, dunes, skyline). Amplitude and wavelength
 * grow toward the viewer, which is all the perspective there is. Each path runs
 * one wavelength past both edges, so drifting it by exactly one wavelength
 * (app/globals.css, login-wave) loops without a seam.
 */
const WAVES = [
  { top: 282, amp: 3, len: 130, phase: 0.4, fill: "#0a4d38", drift: 26 },
  { top: 330, amp: 6, len: 170, phase: 1.8, fill: "#0c6e50", drift: 21 },
  { top: 382, amp: 9, len: 220, phase: 3.1, fill: "#0e9468", drift: 17 },
  { top: 428, amp: 11, len: 260, phase: 0.9, fill: "#10a374", drift: 14 },
].map((w) => ({ ...w, d: wavePath(w.top, w.amp, w.len, w.phase) }));

function wavePath(top: number, amp: number, len: number, phase: number): string {
  let d = `M${-len} 470`;
  for (let x = -len; x <= 390 + len; x += 6) {
    const y = top + Math.sin((x / len) * Math.PI * 2 + phase) * amp;
    d += `L${x} ${y.toFixed(1)}`;
  }
  return `${d}L${390 + len} 470Z`;
}

/**
 * The moon's light on the two furthest swells: broken strokes, wide at the
 * horizon and narrowing toward the viewer, wobbling side to side. Every third
 * row is split in two, the way a reflection breaks on moving water.
 */
const GLADE: [number, number, number, number][][] = [
  glade(2, 288, 330, 140, 70),
  glade(3, 342, 380, 90, 50),
];

function glade(seed: number, top: number, bottom: number, maxW: number, minW: number) {
  const out: [number, number, number, number][] = [];
  for (let y = top, i = 0; y < bottom; i++) {
    const t = (y - top) / (bottom - top);
    const w = maxW * (1 - t) + minW * t;
    const mid = MOON.cx + Math.sin(i * 1.7 + seed) * 10 * (1 - t * 0.5);
    const h = +(2.4 + t * 2).toFixed(1);
    if (i % 3 === 0) {
      const sw = w * 0.42;
      out.push([mid - w / 2, y, sw, h], [mid + w / 2 - sw, y, sw, h]);
    } else {
      const sw = w * (0.6 + 0.4 * Math.abs(Math.sin(i * 2.3)));
      out.push([mid - sw / 2, y, sw, h]);
    }
    y += 7 + t * 9;
  }
  return out.map((r) => r.map((n) => +n.toFixed(1)) as [number, number, number, number]);
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;

  // Only allow same-site redirects, so a crafted ?next= can't bounce elsewhere.
  // A backslash counts too: browsers read "/\evil.com" as "//evil.com".
  const target =
    next &&
    next.startsWith("/") &&
    !next.startsWith("//") &&
    !next.includes("\\") &&
    // Browsers drop tabs and newlines, so "/\t/evil.com" leaves the site.
    !/[\u0000-\u001f\u007f]/.test(next)
      ? next
      : "/";

  return (
    <main className="flex min-h-dvh flex-col bg-bg">
      <svg
        viewBox="0 0 390 470"
        preserveAspectRatio="xMidYMax slice"
        // Shrinks before the form does, so a short screen (or the keyboard)
        // costs sky, never the password field.
        className="login-scene block h-[52dvh] max-h-[470px] min-h-[200px] w-full shrink"
        aria-hidden
      >
        <defs>
          {/* A glow that fades to nothing, rather than a flat disc whose edge
              read as a dark ring and was cut off by the top of the scene. */}
          {/* Faint and pale on purpose: a strong green halo round a bright
              disc is a sunset, which is what the flat moon was taken for. */}
          <radialGradient id="login-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0.55" stopColor="#d1fae5" stopOpacity="0.16" />
            <stop offset="1" stopColor="#d1fae5" stopOpacity="0" />
          </radialGradient>
          {/* A sphere lit from the upper left, so it reads as round. */}
          <radialGradient id="login-sphere" cx="38%" cy="34%" r="75%">
            <stop offset="0" stopColor="#f0fdf6" />
            <stop offset="1" stopColor="#a7d9c2" />
          </radialGradient>
          <clipPath id="login-disc">
            <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r} />
          </clipPath>
          <filter id="login-maria-blur">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        <rect width="390" height="470" fill="#080d13" />
        {/* Stars, placed by hand so they never sit behind the moon. */}
        <g className="login-stars" fill="#ffffff">
          <circle cx="48" cy="62" r="1.3" style={{ animationDelay: "0.3s" }} />
          <circle cx="112" cy="128" r="1" style={{ animationDelay: "0.9s" }} />
          <circle cx="330" cy="70" r="1.4" style={{ animationDelay: "0.5s" }} />
          <circle cx="292" cy="150" r="0.9" style={{ animationDelay: "1.3s" }} />
          <circle cx="360" cy="196" r="1.1" style={{ animationDelay: "0.7s" }} />
          <circle cx="26" cy="210" r="1" style={{ animationDelay: "1.6s" }} />
          <circle cx="196" cy="36" r="1.2" style={{ animationDelay: "1.0s" }} />
          <circle cx="78" cy="252" r="0.8" style={{ animationDelay: "1.9s" }} />
        </g>
        {/* Drawn before the water, so rising from below the waterline it
            comes up out of the bands rather than over them. */}
        <g className="login-moon">
          <circle cx={MOON.cx} cy={MOON.cy} r="170" fill="url(#login-glow)" className="login-glow" />
          <g clipPath="url(#login-disc)">
            <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r} fill="url(#login-sphere)" />
            <g fill="#7fb59d" opacity="0.5" filter="url(#login-maria-blur)">
              {MARIA.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
            {CRATERS.map(([dx, dy, size]) => {
              const x = MOON.cx + dx * MOON.r;
              const y = MOON.cy + dy * MOON.r;
              const r = size * MOON.r;
              return (
                <g key={`${dx},${dy}`}>
                  <circle cx={x} cy={y} r={r} fill="#86b8a1" opacity="0.6" />
                  {/* The lower-right wall, catching light from the upper left. */}
                  <path
                    d={`M${x - r * 0.95} ${y + r * 0.3}A${r} ${r} 0 0 0 ${x + r * 0.3} ${y + r * 0.95}`}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={Math.max(1, r * 0.22)}
                    strokeLinecap="round"
                    opacity="0.7"
                  />
                </g>
              );
            })}
          </g>
        </g>
        {/* Swells rather than flat bands, each drifting sideways at its own
            pace; the moon's light lies on the two furthest. */}
        {WAVES.map((wave, i) => (
          <g key={wave.fill}>
            <path
              d={wave.d}
              fill={wave.fill}
              className="login-wave"
              style={{ "--wave-len": `${-wave.len}px`, animationDuration: `${wave.drift}s` } as React.CSSProperties}
            />
            {GLADE[i] && (
              <g className="login-shimmer" fill="#d1fae5">
                {GLADE[i].map(([x, y, w, h], j) => (
                  <rect
                    key={j}
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={h / 2}
                    style={{ animationDelay: `${((i * 7 + j) * 0.37) % 3}s` }}
                  />
                ))}
              </g>
            )}
          </g>
        ))}
      </svg>

      <div className="login-copy mx-auto flex w-full max-w-md flex-1 flex-col justify-end px-7 pt-8 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        <h1 className="mt-3 mb-7 text-[44px] leading-none font-black tracking-[-0.04em]">
          Your reciters.
          <br />
          One place.
        </h1>
        <LoginForm
          next={target}
          initialError={
            error === "limited"
              ? "Too many tries. Wait a few minutes."
              : error
                ? error === "invite"
                  ? "That invite isn't active"
                  : "Incorrect password or code"
                : null
          }
        />
      </div>
    </main>
  );
}
