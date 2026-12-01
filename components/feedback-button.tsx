"use client";

import { useState } from "react";
import { MessageSquarePlus, Mic } from "lucide-react";
import FeedbackSheet from "@/components/feedback-sheet";
import type { FeedbackKind } from "@/lib/feedback";

/**
 * A tester's two buttons, top right of Home: Request a reciter and Feedback.
 *
 * Feedback was the owner's ask the day the first tester was invited ("it's
 * hard to find … put maybe on like the top right"); it had been one row on
 * the account screen, two taps and a scroll from where anyone is when they
 * have something to say. Reciter was the next day's ("another one, that
 * would say like request a reciter"): a request for a reciter is the note a
 * listener is likeliest to have, and the app's library is what a test round
 * most needs told about. It opens the same sheet straight on that field.
 *
 * Words and not icons alone, the way a test build of most apps carries a
 * labelled Feedback button on its main screen: these are the controls whose
 * whole job in a test round is to be found, and a speech bubble in a corner
 * reads as messages. It was "Reciter" for a day, to fit beside the name; the
 * owner found it unclear ("make the recital button a little more
 * intuitive"), so it says what it does and the name gave way on a tester's
 * Home. Home renders this for a tester only; the owner's notes arrive under
 * Settings → Feedback. 32px pills inside 48px targets.
 *
 * Outlined since Nov 22 2026 (the owner's pick, B of three mock-ups): filled
 * green they were the loudest thing on Home, above the streak and the
 * recitation they were there to serve. Outlined like Follow, so the app has
 * one secondary button.
 */
export default function FeedbackButton() {
  const [open, setOpen] = useState<{ startOn: FeedbackKind | null } | null>(null);
  return (
    <>
      <div className="flex shrink-0 items-center gap-2">
        <Pill icon={<Mic size={14} />} label="Request a reciter" onClick={() => setOpen({ startOn: "reciter" })} />
        <Pill icon={<MessageSquarePlus size={14} />} label="Feedback" onClick={() => setOpen({ startOn: null })} />
      </div>
      {/* Unmounted while closed, so each opening starts where its button says. */}
      {open && <FeedbackSheet startOn={open.startOn} onClose={() => setOpen(null)} />}
    </>
  );
}

function Pill({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-12 shrink-0 items-center transition active:scale-95">
      <span className="flex h-8 items-center gap-1.5 rounded-full border border-text/25 px-3 text-[13px] font-medium whitespace-nowrap text-text/85">
        {icon}
        {label}
      </span>
    </button>
  );
}
