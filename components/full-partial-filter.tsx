"use client";

import { useState } from "react";
import { shownAsWholeSurah } from "@/lib/surahs";
import type { PlayerTrack } from "@/lib/types";

export type FullPartialKind = "all" | "full" | "partial";

const LABELS: Record<FullPartialKind, string> = {
  all: "All",
  full: "Full surahs",
  partial: "Partial",
};

/**
 * All · Full surahs · Partial over a list of recitations: the reciter page's
 * filter (Nov 30 2026), and the surah page's too (the owner, Dec 1 2026: "why
 * not similar to how we alr have it in the reciter page?"). One filter in
 * both places, so a passage is told from a whole surah the same way
 * everywhere. `both` is false when the list holds only one kind: three
 * buttons that all show the same list are noise, so the chips are left out.
 */
export function useFullPartial(tracks: PlayerTrack[]) {
  const [kind, setKind] = useState<FullPartialKind>("all");
  // As TrackList marks them: a guess or a draft is never listed as full.
  const full = tracks.filter(shownAsWholeSurah);
  const partial = tracks.filter((t) => !shownAsWholeSurah(t));
  const both = full.length > 0 && partial.length > 0;
  const shown = !both || kind === "all" ? tracks : kind === "full" ? full : partial;
  return { kind, setKind, both, shown };
}

export function FullPartialChips({
  kind,
  setKind,
}: {
  kind: FullPartialKind;
  setKind: (kind: FullPartialKind) => void;
}) {
  return (
    <div className="mb-1 mt-2 flex gap-2 px-1">
      {(["all", "full", "partial"] as const).map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={kind === k}
          onClick={() => setKind(k)}
          data-spring
          className={`flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
            kind === k ? "border-transparent bg-text text-bg" : "border-border text-muted"
          }`}
        >
          {LABELS[k]}
        </button>
      ))}
    </div>
  );
}
