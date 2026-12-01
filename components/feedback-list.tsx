"use client";

import { useState } from "react";
import type { FeedbackKind } from "@/lib/feedback";
import type { FeedbackRow } from "@/lib/testers";

/** The chip each note carries, and the filters above them: one word each. */
const KIND_WORD: Record<FeedbackKind, string> = {
  reciter: "Reciter",
  feature: "Feature",
  problem: "Problem",
};

const FILTERS: { kind: FeedbackKind | null; label: string }[] = [
  { kind: null, label: "All" },
  { kind: "reciter", label: "Reciters" },
  { kind: "feature", label: "Features" },
  { kind: "problem", label: "Problems" },
];

/**
 * Settings → Feedback's list (app/(app)/account/feedback): newest first,
 * filtered by what the tester said the note was. A note sent before the
 * sheet asked has no kind and shows under All only.
 */
export default function FeedbackList({ notes, timeZone }: { notes: FeedbackRow[]; timeZone: string }) {
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const shown = kind ? notes.filter((n) => n.kind === kind) : notes;

  return (
    <>
      {/* 34px chips inside 48px targets. */}
      <div className="-mx-1 flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            aria-pressed={kind === f.kind}
            onClick={() => setKind(f.kind)}
            className="flex h-12 shrink-0 items-center px-1 transition active:scale-95"
          >
            <span
              className={`flex h-[34px] items-center rounded-full px-3.5 text-sm ${
                kind === f.kind ? "bg-text font-semibold text-bg" : "bg-surface-2 text-text"
              }`}
            >
              {f.label}
            </span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="py-8 text-sm text-muted">{notes.length === 0 ? "No feedback yet" : "None"}</p>
      ) : (
        <ul className="mt-1 divide-y divide-border/60">
          {shown.map((n) => (
            <li key={n.id} className="py-3.5">
              <p className="flex items-center gap-2 text-xs text-muted">
                {n.isNew && <span aria-label="New" className="size-2 shrink-0 rounded-full bg-accent" />}
                <span className="min-w-0 truncate">
                  {n.fromName} · {formatWhen(n.createdAt, timeZone)}
                </span>
                {n.kind && (
                  <span className="shrink-0 rounded-full border border-border px-2 py-px text-[11px] text-text">
                    {KIND_WORD[n.kind]}
                  </span>
                )}
              </p>
              <p className="mt-1.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap">{n.message}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function formatWhen(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone });
}
