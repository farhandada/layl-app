"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Globe } from "lucide-react";
import { creditLine, formatOpensAt, type CreditSource, type Platform } from "@/lib/credits";

/**
 * Who posted a recitation, under the reciter's name (the owner's pick 1,
 * Dec 11 2026: Credits behind ⋮ wasn't found, "make it a lil more obvious…
 * maybe not even go onto the 3 dots"). In the full player and on Discover.
 *
 * One tap opens the original, at the moment this recitation (or this
 * Discover passage) starts, which is what the ↗ promises. Credits in ⋮ keeps
 * the rest: the date, and "Is this yours?".
 *
 * The line's height is held whether or not there is anything to credit (a
 * file sent from a phone has no link), so nothing under it moves while it
 * loads or from one recitation to the next.
 */

/** Monochrome platform marks; 22 in the Credits sheet's 44px column, smaller on the line. */
export function PlatformMark({ platform, size = 22 }: { platform: Platform; size?: number }) {
  if (platform === "youtube")
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden className="shrink-0">
        <path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1c.4-1.6.5-4.8.5-4.8s0-3.2-.5-4.8zM9.8 15V9l5.7 3-5.7 3z" />
      </svg>
    );
  if (platform === "instagram")
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="shrink-0">
        <rect width="20" height="20" x="2" y="2" rx="5" />
        <circle cx="12" cy="12" r="4.2" />
        <circle cx="17.6" cy="6.4" r=".6" fill="currentColor" />
      </svg>
    );
  if (platform === "tiktok")
    return (
      <svg width={size * 0.91} height={size * 0.91} viewBox="0 0 24 24" fill="currentColor" aria-hidden className="shrink-0">
        <path d="M16.6 2h-3.4v13.3a2.9 2.9 0 1 1-2.9-2.9c.3 0 .6 0 .8.1V9a6.4 6.4 0 1 0 5.5 6.3V8.6a8 8 0 0 0 4.4 1.4V6.6A4.6 4.6 0 0 1 16.6 2z" />
      </svg>
    );
  return <Globe size={size} aria-hidden className="shrink-0" />;
}

/**
 * Each recitation's credit, asked once per page load: the player asks as it
 * opens on a recitation, and coming back to one is answered from here.
 */
const asked = new Map<string, Promise<CreditSource | null>>();

export function creditFor(trackId: string): Promise<CreditSource | null> {
  let p = asked.get(trackId);
  if (!p) {
    p = fetch(`/api/tracks/${trackId}/credits`)
      .then((r) => (r.ok ? r.json() : { source: null }))
      .then((c: { source: CreditSource | null }) => c.source ?? null)
      .catch(() => {
        // Not kept: offline now is not "no credit" later.
        asked.delete(trackId);
        return null;
      });
    asked.set(trackId, p);
  }
  return p;
}

/** The credit of the recitation the player holds, null until it answers (and for none). */
export function useTrackCredit(trackId: string | null): CreditSource | null {
  const [state, setState] = useState<{ id: string; source: CreditSource | null } | null>(null);
  useEffect(() => {
    if (!trackId) return;
    let live = true;
    void creditFor(trackId).then((source) => live && setState({ id: trackId, source }));
    return () => {
      live = false;
    };
  }, [trackId]);
  return state?.id === trackId ? state.source : null;
}

export default function CreditLine({
  source,
  reciterName,
  usage,
  className = "",
}: {
  source: CreditSource | null;
  reciterName: string;
  usage: "credits:player" | "credits:discover";
  className?: string;
}) {
  // 28px to the layout; the link's 44px is taken back in margin (as the
  // player's reciter name does), so the thumb has its target and the stack
  // stays tight.
  const box = `-my-2 flex min-h-11 max-w-full items-center gap-1.5 ${className}`;
  if (!source) return <div className="h-7" aria-hidden />;
  const text = creditLine(source, reciterName);
  const inner = (
    <>
      <PlatformMark platform={source.platform} size={15} />
      <span className="min-w-0 truncate">{text}</span>
      {source.href && source.opensAt !== null && (
        <span className="shrink-0 tabular-nums opacity-80">· from {formatOpensAt(source.opensAt)}</span>
      )}
      {source.href && <ArrowUpRight size={13} className="shrink-0" aria-hidden />}
    </>
  );
  return (
    <div className="flex h-7 items-center">
      {source.href ? (
        <a
          href={source.href}
          target="_blank"
          rel="noopener noreferrer"
          data-usage={usage}
          data-credit-line
          className={`${box} transition active:opacity-60`}
        >
          {inner}
        </a>
      ) : (
        <span data-credit-line className={box}>
          {inner}
        </span>
      )}
    </div>
  );
}
