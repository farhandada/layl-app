"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/toast-provider";
import { useFollowed, writeFollow } from "@/lib/follow-state";

/**
 * Follow a reciter, Spotify's Follow on an artist: an outlined pill that reads
 * Following once on. It fills Library's reciters (the owner's pick, Nov 2026)
 * and nothing else. Changed on the tap and put back if the server says no, so
 * it never waits on a slow connection to answer the thumb.
 */
export default function FollowButton({
  reciterId,
  initial,
  compact = false,
}: {
  reciterId: string;
  initial: boolean;
  /** Narrower and 44px tall, for a reciter page's row, where it sits at the left. */
  compact?: boolean;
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
    if (busy) return;
    setBusy(true);
    setTapped(true);
    writeFollow(reciterId, !following, () =>
      toast("Couldn't update. Check your connection and try again.", { failed: true }),
    ).finally(() => setBusy(false));
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={following}
      // One Follow across the app (Library's cards, Discover, here): an
      // outlined pill to ask, a quiet ✓ Following once done (Nov 22 2026).
      data-spring
      className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border text-sm font-semibold ${compact ? "min-h-11 px-4" : "min-h-12 px-5"} ${
        following ? "border-transparent text-muted" : "border-text/30 text-text"
      }`}
    >
      {following && <Check size={15} strokeWidth={3} className={tapped ? "tick-in" : undefined} />}
      {following ? "Following" : "Follow"}
    </button>
  );
}
