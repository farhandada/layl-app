"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronRight, Flag, Smartphone } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { PlatformMark } from "@/components/credit-line";
import ReciterAvatar from "@/components/reciter-avatar";
import { formatOpensAt, type CreditSource } from "@/lib/credits";
import type { PlayerTrack } from "@/lib/types";

/**
 * Credits (the owner's pick, Dec 10 2026, option 1 of three: a row in ⋮, as
 * Spotify keeps its credits): who recited it, and where it was first posted,
 * opening the original at the moment this recitation starts.
 *
 * Rows, not buttons. A full-width green "Watch on YouTube" pill was drawn
 * first and turned down ("dont make the buttons look AI"): leaving the app
 * is a row with ↗ at its end, like every other row in a sheet.
 *
 * The reciter row paints from the track the player already has; the source
 * row keeps its height while /api/tracks/[id]/credits answers, so nothing
 * moves when it fills.
 */

type Credits = { source: CreditSource | null };

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function CreditsSheet({
  track,
  onClose,
  onClaim,
}: {
  track: PlayerTrack;
  onClose: () => void;
  /** "Is this yours?" */
  onClaim: () => void;
}) {
  const router = useRouter();
  const [credits, setCredits] = useState<Credits | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/tracks/${track.id}/credits`)
      .then((r) => (r.ok ? r.json() : { source: null }))
      .catch(() => ({ source: null }))
      .then((c: Credits) => live && setCredits(c));
    return () => {
      live = false;
    };
  }, [track.id]);

  const source = credits?.source ?? null;
  const posted = source?.postedAt ? dateFormat.format(new Date(source.postedAt)) : null;
  // "YouTube, 13 Jun 2019" under the account; with no account fetched the
  // platform is the first line and the date, if any, the second.
  const second = source?.who ? [source.where, posted].filter(Boolean).join(", ") : posted;

  const sourceRow = !credits ? (
    // Held open at the row's height while the answer comes.
    <div className="min-h-[60px]" aria-hidden />
  ) : source ? (
    (() => {
      const inner = (
        <>
          <span className="flex w-11 shrink-0 justify-center text-text">
            <PlatformMark platform={source.platform} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-semibold">{source.who ?? source.where}</span>
            {second && <span className="block truncate text-[13px] text-muted">{second}</span>}
          </span>
          {source.opensAt !== null && (
            <span className="shrink-0 text-sm text-muted tabular-nums">from {formatOpensAt(source.opensAt)}</span>
          )}
          {source.href && <ArrowUpRight size={18} className="shrink-0 text-muted" aria-hidden />}
        </>
      );
      return source.href ? (
        <a
          href={source.href}
          target="_blank"
          rel="noopener noreferrer"
          data-usage="credits:original"
          className="flex min-h-[60px] w-full items-center gap-3 px-5 py-2 text-left transition active:bg-surface-2"
        >
          {inner}
        </a>
      ) : (
        <div className="flex min-h-[60px] w-full items-center gap-3 px-5 py-2">{inner}</div>
      );
    })()
  ) : (
    <div className="flex min-h-[60px] w-full items-center gap-3 px-5 py-2">
      <span className="flex w-11 shrink-0 justify-center text-muted">
        <Smartphone size={22} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">No link given</span>
        <span className="block text-[13px] text-muted">Sent as a file</span>
      </span>
    </div>
  );

  return (
    <BottomSheet usage="sheet:credits" title="Credits" onClose={onClose}>
      <p className="px-5 pt-2 pb-0.5 text-[13px] text-muted">Recited by</p>
      <button
        type="button"
        onClick={() => {
          onClose();
          router.push(`/reciter/${track.reciterId}#track-${track.id}`);
        }}
        className="flex min-h-[60px] w-full items-center gap-3 px-5 py-2 text-left transition active:bg-surface-2"
      >
        <ReciterAvatar name={track.reciterName} src={track.reciterPhotoUrl} className="h-11 w-11 shrink-0 rounded-full object-cover" />
        <span className="min-w-0 flex-1 truncate text-base font-semibold">{track.reciterName}</span>
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
      </button>
      <div className="mx-5 h-px bg-border/60" />
      <p className="px-5 pt-3.5 pb-0.5 text-[13px] text-muted">Original</p>
      {sourceRow}
      <div className="mx-5 h-px bg-border/60" />
      <button
        type="button"
        data-usage="credits:claim"
        onClick={onClaim}
        className="flex min-h-[52px] w-full items-center gap-3 px-5 text-left transition active:bg-surface-2"
      >
        <span className="flex w-11 shrink-0 justify-center text-muted">
          <Flag size={18} aria-hidden />
        </span>
        <span className="flex-1 text-[15px]">Is this yours?</span>
      </button>
    </BottomSheet>
  );
}
