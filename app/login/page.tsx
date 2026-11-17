import LoginForm from "@/components/login-form";

export const metadata = { title: "Sign in · Layl" };

/**
 * Sign-in, as the home-screen icon blown up to fill the top of the screen.
 *
 * Chosen in Nov 2026 from four "bold and branded" concepts (Figma file
 * "Layl sign-in — bold"). It is the icon at full width, so a launch
 * straight into it needs no launch cover of its own (components/
 * launch-screen.tsx, hidden here in globals.css): iOS's launch image is the
 * icon, and the next thing drawn is the same picture, larger. The scene is the
 * icon's own geometry (public/icons/icon.svg: moon at 50/48 r22, water from
 * 58), stretched; `xMidYMax slice` keeps the waterline and moon anchored at
 * the bottom of the band on any width and crops only sky.
 *
 * It moves (app/globals.css, "Sign-in scene"): the moon rises out of the water
 * on arrival, its light shimmers on the bands, stars come out, and the copy
 * settles in under it — from the first frame, which is a finished picture
 * rather than an empty one. CSS only — no library, nothing to load — and none of it
 * under Reduce Motion, where the scene simply stands as the icon does.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;

  // Only allow same-site redirects, so a crafted ?next= can't bounce elsewhere.
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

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
          <radialGradient id="login-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0.55" stopColor="#10b981" stopOpacity="0.35" />
            <stop offset="1" stopColor="#10b981" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="390" height="470" fill="#09090b" />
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
          <circle cx="195" cy="230" r="170" fill="url(#login-glow)" className="login-glow" />
          <circle cx="195" cy="230" r="112" fill="#10b981" />
        </g>
        <rect y="282" width="390" height="188" fill="#0a4d38" />
        <rect y="342" width="390" height="128" fill="#0c6e50" />
        <rect y="402" width="390" height="68" fill="#0e9468" />
        {/* The moon's light on the water: streaks under it, drifting. */}
        <g className="login-shimmer" fill="#34d399">
          <rect x="120" y="296" width="150" height="4" rx="2" />
          <rect x="146" y="318" width="98" height="3" rx="1.5" style={{ animationDelay: "1.5s" }} />
          <rect x="132" y="358" width="126" height="3.5" rx="1.75" style={{ animationDelay: "2.2s" }} />
          <rect x="164" y="382" width="62" height="3" rx="1.5" style={{ animationDelay: "2.9s" }} />
          <rect x="150" y="420" width="90" height="3" rx="1.5" style={{ animationDelay: "1s" }} />
        </g>
      </svg>

      <div className="login-copy mx-auto flex w-full max-w-md flex-1 flex-col justify-end px-7 pt-8 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        <h1 className="mt-3 mb-7 text-[44px] leading-none font-black tracking-[-0.04em]">
          Your reciters.
          <br />
          One place.
        </h1>
        <LoginForm next={target} initialError={error ? "Incorrect password" : null} />
      </div>
    </main>
  );
}
