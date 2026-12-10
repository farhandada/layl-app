"use client";

import { useState } from "react";
import BottomSheet from "@/components/bottom-sheet";
import ClaimForm, { ClaimSent } from "@/components/claim-form";
import TrackArt from "@/components/track-art";
import type { PlayerTrack } from "@/lib/types";

/** "Is this yours?" from Credits: the recitation is known, so it heads the sheet. */
export default function ClaimSheet({ track, onClose }: { track: PlayerTrack; onClose: () => void }) {
  const [sent, setSent] = useState<string | null>(null);
  return (
    <BottomSheet title="Is this yours?" onClose={onClose}>
      {sent ? (
        <ClaimSent email={sent}>
          <button
            type="button"
            onClick={onClose}
            className="mt-6 h-12 w-full rounded-xl bg-surface-2 text-[15px] font-semibold transition active:scale-[0.99]"
          >
            Done
          </button>
        </ClaimSent>
      ) : (
        <>
          <div className="flex items-center gap-3 px-5 pt-1 pb-3">
            <TrackArt track={track} className="size-11 shrink-0 rounded-lg" />
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold">{track.title}</span>
              <span className="block truncate text-[13px] text-muted">{track.reciterName}</span>
            </span>
          </div>
          <div className="mx-5 h-px bg-border/60" />
          <ClaimForm trackId={track.id} onSent={setSent} />
        </>
      )}
    </BottomSheet>
  );
}
