"use client";

import { useEffect } from "react";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import {
  BREAK_SKIPPED_EVENT,
  setGapTimeline,
  useSkipGaps,
  type BreakSkipped,
} from "@/lib/gap-skip-state";
import { breakLength, type ConfirmedBreak, type GapAyah } from "@/lib/gap-skip";

/**
 * Keeps the timeline Skip breaks works from in step with what's playing,
 * and says so on screen when a break is jumped.
 * Renders nothing. Fetches only while the switch is on, so the library's
 * every play doesn't cost a request for a feature most plays don't use.
 *
 * Its own small fetch rather than follow-along's useAyahTimeline: pulling
 * that module (and everything it imports) into the layout stopped the app's
 * player from hydrating at all in development — every play button inert,
 * no error anywhere — and nothing here needs more than the times.
 */
export default function GapSkipLoader() {
  const { current } = usePlayer();
  const on = useSkipGaps();
  const trackId = current?.id ?? null;
  const version = current?.audioUrl ?? null;

  useEffect(() => {
    setGapTimeline(null);
    if (!on || !trackId) return;
    let cancelled = false;
    fetch(`/api/tracks/${trackId}/ayat`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ayat: GapAyah[]; breaks?: ConfirmedBreak[] } | null) => {
        // No confirmed break, nothing to skip by: most recitations.
        if (cancelled || !data?.ayat?.length || !data.breaks?.length) return;
        setGapTimeline({
          trackId,
          ayat: data.ayat.map(({ ayah, startSeconds, endSeconds }) => ({ ayah, startSeconds, endSeconds })),
          breaks: data.breaks,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [on, trackId, version]);

  // A jump with nothing said looks like the recording glitching: the time
  // leaps a minute and the reciter is somewhere else. One line when it
  // happens is the whole explanation, at the moment it is needed. Only with
  // the app on screen — a toast raised while the phone is locked would be
  // waiting, stale, when it is next opened.
  const toast = useToast();
  useEffect(() => {
    const onSkipped = (e: Event) => {
      if (document.visibilityState !== "visible") return;
      const { seconds } = (e as CustomEvent<BreakSkipped>).detail;
      toast(`Skipped a ${breakLength(seconds)} break`);
    };
    window.addEventListener(BREAK_SKIPPED_EVENT, onSkipped);
    return () => window.removeEventListener(BREAK_SKIPPED_EVENT, onSkipped);
  }, [toast]);

  return null;
}
