/**
 * The shapes a page draws while its own data is still on the wire.
 *
 * Every page in the app is rendered on demand — none of them can be served
 * from a cache, because all of them are a view onto the library as it stands
 * right now. That is the right trade for correctness and the wrong one for
 * feel: without a loading boundary a tap on a tab blocks on the round trip
 * with nothing at all happening on screen, which reads as an unresponsive
 * button rather than as a page being fetched.
 *
 * These are what the `loading.tsx` beside each page draws instead, so the
 * navigation commits on the tap and the request fills it in. They are laid
 * out to the same measurements as the real thing — same container, same row
 * heights, same first-section position — so arriving content replaces them
 * rather than shoving them around.
 *
 * `motion-safe:` rather than relying on the global reduced-motion rule: that
 * one clamps every animation to 0.01ms, which stops a transition dead but
 * turns an infinite pulse into a flicker.
 */
export function Skeleton({ className = "" }: { className?: string }) {
  // The default corner only when the caller names none. Both set
  // border-radius, and with both on one element the stylesheet's order wins,
  // not the caller: every `rounded-full` here (avatars, reciter photos) was
  // drawn as a rounded square until Nov 27 2026, and became a circle when
  // the page arrived.
  const corner = /(^|\s)rounded(-|\s|$)/.test(className) ? "" : "rounded-md ";
  return (
    <span
      aria-hidden
      className={`block ${corner}bg-surface-2 motion-safe:animate-pulse ${className}`}
    />
  );
}

/**
 * A recitation list as TrackList draws it: 61px rows, the 48px picture with
 * its rounded corners, two lines, and the ⋮ at the right. Measured on a
 * surah page and on Recently played, so a list lands where these were.
 */
export function SkeletonTrackRows({ count = 6 }: { count?: number }) {
  return (
    <div>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex h-[61px] items-center gap-3 px-1">
          <Skeleton className="h-12 w-12 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="mr-4 h-4 w-1 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** The page container every route in the group shares. */
export function SkeletonPage({ children }: { children: React.ReactNode }) {
  return (
    // Announced rather than silent: a tab tap moves focus to a new page, and
    // without this a screen reader has nothing to say until the data lands.
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto max-w-5xl px-4 pt-4 md:px-8 md:pt-10"
    >
      {children}
    </div>
  );
}

/** A track or reciter list: avatar, two lines of text, a trailing figure. */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="divide-y divide-border/60">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-1 py-2.5">
          <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            {/* The title line runs long and the reciter under it doesn't, the
                way a real row does. */}
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-3 w-10 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/**
 * The horizontally-scrolling strip of square cards on home: a 128px cover,
 * then the title, the Arabic, the reciter, a progress bar and the time left —
 * 223px in all, measured on the page, so the strip doesn't grow when it lands.
 */
export function SkeletonStrip({ count = 3 }: { count?: number }) {
  return (
    <div className="-mx-4 flex gap-3 overflow-hidden px-4 md:-mx-8 md:px-8">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-[223px] w-32 shrink-0">
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="mt-2 h-3.5 w-4/5" />
          <Skeleton className="mt-1.5 h-5 w-1/3" />
          <Skeleton className="mt-1 h-3 w-1/2" />
          <Skeleton className="mt-2.5 h-1 w-full" />
          <Skeleton className="mt-1.5 h-3 w-2/5" />
        </div>
      ))}
    </div>
  );
}

/** Home's On repeat: two to a row of 56px tiles. */
export function SkeletonTiles({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  );
}

/** A section's heading: the icon and the title beside it. */
export function SkeletonHeading({ width = "w-48" }: { width?: string }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <Skeleton className="h-[18px] w-[18px] rounded" />
      <Skeleton className={`h-5 ${width}`} />
    </div>
  );
}
