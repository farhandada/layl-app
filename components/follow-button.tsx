"use client";

import { useState } from "react";
import { useToast } from "@/components/toast-provider";
import { useFollowed, writeFollow } from "@/lib/follow-state";

/**
 * Follow a reciter, Spotify's Follow on an artist: an outlined pill that reads
 * Following once on. It fills Library's reciters (the owner's pick, Nov 2026)
 * and nothing else. Changed on the tap and put back if the server says no, so
 * it never waits on a slow connection to answer the thumb.
 */
export default function FollowButton({ reciterId, initial }: { reciterId: string; initial: boolean }) {
  // A tap anywhere since the app opened outranks what this page was drawn
  // with, which may be a cached copy from before it (lib/follow-state.ts).
  const following = useFollowed(reciterId, initial);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const toggle = () => {
    if (busy) return;
    setBusy(true);
    writeFollow(reciterId, !following, () =>
      toast("Couldn't update. Check your connection and try again."),
    ).finally(() => setBusy(false));
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={following}
      className={`flex min-h-12 items-center rounded-full border px-5 text-sm font-semibold transition active:scale-95 ${
        following ? "border-accent text-accent" : "border-border text-text"
      }`}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
}
