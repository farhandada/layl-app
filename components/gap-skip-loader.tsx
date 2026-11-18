"use client";

import { useEffect } from "react";
import { usePlayer } from "@/components/player-provider";
import { setGapTimeline, useSkipGaps } from "@/lib/gap-skip-state";
import { ayahCount } from "@/lib/surahs";
import type { GapAyah } from "@/lib/gap-skip";

/**
 * Keeps the timeline Skip gaps works from in step with what's playing.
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
      .then((data: { surahNumber: number; ayat: GapAyah[] } | null) => {
        if (cancelled || !data?.ayat?.length) return;
        setGapTimeline({
          trackId,
          ayat: data.ayat.map(({ ayah, startSeconds, endSeconds }) => ({ ayah, startSeconds, endSeconds })),
          surahAyat: ayahCount(data.surahNumber),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [on, trackId, version]);

  return null;
}
