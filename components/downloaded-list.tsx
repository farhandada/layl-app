"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine } from "lucide-react";
import TrackList from "@/components/track-list";
import PlayAllButton from "@/components/play-all-button";
import ShuffleButton from "@/components/shuffle-button";
import { useDownloads } from "@/components/use-downloads";
import { downloadedTrackMeta, formatBytes, rememberTrack } from "@/lib/downloads";
import type { PlayerTrack } from "@/lib/types";

/**
 * Every saved recitation, from the details kept beside each file; a file saved
 * before those were kept is looked up once from the server and remembered,
 * so the next open needs no signal.
 */
export default function DownloadedList() {
  const { saved, bytes } = useDownloads();
  const [fetched, setFetched] = useState<Record<string, PlayerTrack>>({});

  const known = useMemo(() => {
    const meta = { ...downloadedTrackMeta(), ...fetched };
    return [...saved].map((key) => ({ key, track: meta[key] ?? null }));
  }, [saved, fetched]);

  const missing = known.filter((k) => !k.track).map((k) => k.key);
  const missingKey = missing.join("|");

  useEffect(() => {
    if (!missingKey) return;
    const keys = missingKey.split("|");
    const q = keys.map((k) => `u=${encodeURIComponent(k)}`).join("&");
    let cancelled = false;
    fetch(`/api/tracks/by-audio?${q}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks: PlayerTrack[] } | null) => {
        if (cancelled || !data) return;
        const found: Record<string, PlayerTrack> = {};
        for (const t of data.tracks) {
          const key = keys.find((k) => k === t.audioUrl || new URL(k).pathname === t.audioUrl);
          if (!key) continue;
          found[key] = t;
          rememberTrack(key, t);
        }
        setFetched((f) => ({ ...f, ...found }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  const tracks = known.flatMap((k) => (k.track ? [k.track] : []));

  return (
    <>
      <header className="mb-6 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:text-left">
        <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-accent shadow-2xl sm:h-44 sm:w-44">
          <ArrowDownToLine size={48} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Downloaded</h1>
          {/* No "0 recitations" over "Nothing downloaded": one says it. */}
          {saved.size > 0 && (
            <p className="mt-2 text-sm text-muted tabular-nums">
              {saved.size} {saved.size === 1 ? "recitation" : "recitations"}
              {bytes > 0 && ` · ${formatBytes(bytes)}`}
            </p>
          )}
        </div>
      </header>
      {tracks.length > 1 && (
        <div className="mb-4 flex justify-center gap-3 sm:justify-start">
          <PlayAllButton tracks={tracks} />
          <ShuffleButton tracks={tracks} />
        </div>
      )}
      <TrackList tracks={tracks} showReciter emptyMessage="Nothing downloaded" />
    </>
  );
}
