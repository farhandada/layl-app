"use client";

import { useState } from "react";
import { MessageSquarePlus } from "lucide-react";
import FeedbackSheet from "@/components/feedback-sheet";
import { useRole } from "@/components/role-provider";

/**
 * Feedback, top right of Home, for a tester: the owner's ask the day the
 * first one was invited ("it's hard to find … put maybe on like the top
 * right"). It had been one row on the account screen, two taps and a scroll
 * from where anyone is when they have something to say.
 *
 * A word and not an icon alone, the way a test build of most apps carries a
 * labelled Feedback button on its main screen: this is the one control whose
 * whole job in a test round is to be found, and a speech bubble in a corner
 * reads as messages. The owner sees none; their notes arrive under Settings →
 * Testers.
 *
 * Positioned over the header's right edge, not laid out in it, so the name
 * stays centred between the picture and nothing, as it is for the owner.
 * A 36px pill inside a 48px target.
 */
export default function FeedbackButton() {
  const role = useRole();
  const [open, setOpen] = useState(false);
  if (role === "admin") return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="absolute top-0 right-0 flex h-12 items-center transition active:scale-95"
      >
        <span className="flex h-9 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-[13px] font-semibold text-accent">
          <MessageSquarePlus size={16} />
          Feedback
        </span>
      </button>
      {/* Unmounted while closed, so each opening starts on the three rows. */}
      {open && <FeedbackSheet onClose={() => setOpen(false)} />}
    </>
  );
}
