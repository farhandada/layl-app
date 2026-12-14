"use client";

import { useState } from "react";
import { ChevronRight, Mic } from "lucide-react";
import FeedbackSheet from "@/components/feedback-sheet";
import { useCanEdit } from "@/components/role-provider";

/**
 * "Request a reciter", where someone is when they want one: under a search
 * that found nothing, and beside Find reciters on a Library that follows
 * few. It was a pill at the top of Home from Nov 2026 (the owner's ask, with
 * Feedback); on Dec 14 2026 they picked Home 1, Search 1 and Library 1 of
 * `mockups/walk-dec-14/board.png`, which moved it here and gave Home's top
 * its name back. Opens the Feedback sheet straight on the reciter field, as
 * the pill did.
 *
 * A tester's only, as the pill was: the owner's requests would arrive in
 * their own Settings.
 */
export default function RequestReciter({ as }: { as: "row" | "chip" }) {
  const owner = useCanEdit();
  const [open, setOpen] = useState(false);
  if (owner) return null;
  const sheet = open && <FeedbackSheet startOn="reciter" onClose={() => setOpen(false)} />;
  if (as === "chip") {
    return (
      // Find reciters' twin (components/library-list.tsx), in the same grid.
      <li className="min-w-0">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-16 w-full items-center gap-3 rounded-2xl border-[1.5px] border-dashed border-border p-2 pr-3 text-left text-muted"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center">
            <Mic size={18} />
          </span>
          <span className="text-[13.5px] leading-tight font-semibold">Request a reciter</span>
        </button>
        {sheet}
      </li>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-7 flex min-h-16 w-full items-center gap-3.5 rounded-2xl border border-border bg-surface px-4 text-left"
      >
        <Mic size={20} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 text-base font-semibold">Request a reciter</span>
        <ChevronRight size={20} className="shrink-0 text-muted" />
      </button>
      {sheet}
    </>
  );
}
