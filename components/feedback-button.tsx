"use client";

import { useState } from "react";
import { MessageSquarePlus } from "lucide-react";
import FeedbackSheet from "@/components/feedback-sheet";

/**
 * A tester's Feedback button, top right of Home.
 *
 * The owner's ask the day the first tester was invited ("it's hard to find
 * … put maybe on like the top right"); it had been one row on the account
 * screen, two taps and a scroll from where anyone is when they have
 * something to say. A word and not an icon alone, the way a test build of
 * most apps carries a labelled Feedback button on its main screen: its whole
 * job in a test round is to be found, and a speech bubble in a corner reads
 * as messages. Home renders this for a tester only; the owner's notes
 * arrive under Settings → Feedback. A 32px pill inside a 48px target.
 *
 * "Request a reciter" stood beside it from the next day until Dec 14 2026,
 * when the owner picked Home 1 of `mockups/walk-dec-14/board.png`: the two
 * pills had pushed the app's name off a tester's Home, and a request is
 * made where a reciter is looked for (components/request-reciter.tsx, in
 * Search and Library).
 *
 * Outlined since Nov 22 2026 (the owner's pick, B of three mock-ups): filled
 * green it was the loudest thing on Home, above the streak and the
 * recitation it was there to serve. Outlined like Follow, so the app has
 * one secondary button.
 */
export default function FeedbackButton({ news = false }: { news?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pill
        icon={<MessageSquarePlus size={14} />}
        label="Feedback"
        news={news}
        onClick={() => setOpen(true)}
      />
      {/* Unmounted while closed, so each opening starts afresh. */}
      {open && <FeedbackSheet news={news} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * `news`: something they sent was answered since they last looked (Dec 15
 * 2026, the owner's pick 1 of mockups/feedback-flow). A green dot on the
 * pill's corner, and the composer's Yours carries it too, one tap on.
 */
function Pill({
  icon,
  label,
  news,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  news: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={news ? `${label}, an answer is waiting` : undefined}
      className="flex h-12 shrink-0 items-center transition active:scale-95"
    >
      <span className="relative flex h-8 items-center gap-1.5 rounded-full border border-text/25 px-3 text-[13px] font-medium whitespace-nowrap text-text/85">
        {icon}
        {label}
        {news && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 size-[9px] rounded-full bg-accent shadow-[0_0_0_2px_var(--color-bg)]"
          />
        )}
      </span>
    </button>
  );
}
