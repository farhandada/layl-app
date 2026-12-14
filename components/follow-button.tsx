"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/toast-provider";
import { useFollowed, writeFollow } from "@/lib/follow-state";
import { tapHaptic } from "@/lib/haptic";

/**
 * Where the pill stands: in a reciter page's row, 44px tall at the left; or
 * on a Discover slide's picture, a 32px white pill inside a 48px target.
 */
type Place = "row" | "scene";

const FACE: Record<Place, { pill: string; gap: string; ask: string; done: string; tick: number; ghost: string }> = {
  row: {
    pill: "min-h-11 px-3 text-sm",
    gap: "gap-1.5",
    ask: "border-text/30 text-text",
    done: "border-transparent text-muted",
    tick: 15,
    // The tick and its gap, which the unseen "Following" stands in for.
    ghost: "pl-[21px]",
  },
  scene: {
    pill: "h-8 px-2 text-[13px]",
    gap: "gap-1",
    ask: "border-white/70 text-white",
    done: "border-transparent text-white/70",
    tick: 13,
    ghost: "pl-[17px]",
  },
};

/**
 * The pill as drawn: an outline to ask, a quiet ✓ Following once done (the
 * owner's pick, Nov 22 2026). **As wide as "✓ Following" in both states**
 * (Dec 14 2026): sized by its word, Shuffle slid 42px right on a reciter's
 * page as it was tapped and a slide's reciter lost 25px of their name. The
 * width is held by an unseen "Following" drawn by CSS, so the pill's own
 * text is still one word. The tour draws this too (components/tour-feed.tsx).
 */
export function FollowFace({ following, place, popped = false }: { following: boolean; place: Place; popped?: boolean }) {
  const face = FACE[place];
  return (
    <span
      className={`grid place-items-center whitespace-nowrap rounded-full border font-semibold ${face.pill} ${following ? face.done : face.ask}`}
    >
      <span aria-hidden className={`invisible col-start-1 row-start-1 before:content-['Following'] ${face.ghost}`} />
      <span className={`col-start-1 row-start-1 flex items-center ${face.gap}`}>
        {following && <Check size={face.tick} strokeWidth={3} className={popped ? "tick-in" : undefined} />}
        {following ? "Following" : "Follow"}
      </span>
    </span>
  );
}

/**
 * Follow a reciter, Spotify's Follow on an artist. The one Follow button:
 * a reciter's page and every Discover slide draw this, so they look, save
 * and fail alike (Discover had its own copy until Dec 14 2026, with no
 * guard against a second tap). Changed on the tap and put back if the
 * server says no, so it never waits on a slow connection to answer the
 * thumb.
 */
export default function FollowButton({
  reciterId,
  reciterName,
  initial,
  place = "row",
  onWrite,
}: {
  reciterId: string;
  /** Said to a screen reader: "Follow Hani Arrifai", pressed or not. */
  reciterName: string;
  initial: boolean;
  place?: Place;
  /** The write on its way, for a screen that has to wait on it or redraw. */
  onWrite?: (write: Promise<unknown>) => void;
}) {
  // A tap anywhere since the app opened outranks what this page was drawn
  // with, which may be a cached copy from before it (lib/follow-state.ts).
  const following = useFollowed(reciterId, initial);
  const [busy, setBusy] = useState(false);
  // The tick pops in on the tap that follows, not on every page that opens
  // already followed.
  const [tapped, setTapped] = useState(false);
  const toast = useToast();

  const toggle = () => {
    // One write at a time: a second tap before the first has an answer
    // would race it to the server.
    if (busy) return;
    tapHaptic();
    setBusy(true);
    setTapped(true);
    const write = writeFollow(reciterId, !following, () =>
      toast("Couldn't update. Check your connection and try again.", { failed: true }),
    ).finally(() => setBusy(false));
    onWrite?.(write);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={following}
      // The same words in both states (aria-pressed says which), so nothing
      // looking for a button called "Following" finds a pill.
      aria-label={`Follow ${reciterName}`}
      data-spring
      className={place === "scene" ? "pointer-events-auto flex h-12 shrink-0 items-center" : "flex shrink-0 items-center"}
    >
      <FollowFace following={following} place={place} popped={tapped} />
    </button>
  );
}
