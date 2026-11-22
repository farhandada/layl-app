"use client";

import { useState } from "react";
import { ChevronRight, MessageSquare } from "lucide-react";
import FeedbackSheet from "@/components/feedback-sheet";

/**
 * Account → Send feedback: the same sheet Home's Feedback button opens
 * (components/feedback-sheet.tsx), kept here because the account screen is
 * where people look for it second.
 */
export default function FeedbackRow({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        <MessageSquare size={18} className="text-muted" />
        <span className="flex-1 text-sm">Send feedback</span>
        <ChevronRight size={18} className="text-muted" />
      </button>
      {/* Unmounted while closed, so each opening starts blank. */}
      {open && <FeedbackSheet onClose={() => setOpen(false)} />}
    </>
  );
}
