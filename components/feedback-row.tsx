"use client";

import { useState } from "react";
import { Check, ChevronRight, Loader2, MessageSquare } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { MAX_MESSAGE_LENGTH } from "@/lib/suggestions";

/**
 * Account → Send feedback: a tester's note to the owner, who reads it under
 * Settings → Testers with their name on it.
 *
 * A sheet for the reason every form here is one: the thought arrives while
 * listening, and a route change would take the screen that prompted it away.
 * It says "Sent" in place rather than closing, so there is a moment to see
 * that it went.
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
      {open && (
        <BottomSheet title="Send feedback" onClose={() => setOpen(false)}>
          <FeedbackForm onClose={() => setOpen(false)} />
        </BottomSheet>
      )}
    </>
  );
}

function FeedbackForm({ onClose }: { onClose: () => void }) {
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const trimmed = message.trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "sending" || !trimmed) return;
    setStatus("sending");
    setError(null);
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: trimmed }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      setStatus("idle");
      setError(body?.error ?? "Couldn't send that. Try again.");
      return;
    }
    setStatus("sent");
  }

  if (status === "sent") {
    return (
      <div className="px-5 pt-2 pb-5 text-center">
        <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Check size={22} />
        </span>
        <p className="text-[15px] font-medium">Sent</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 flex min-h-12 w-full items-center justify-center rounded-full bg-surface-2 text-sm font-medium"
        >
          Done
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 px-5 pt-1 pb-4">
      {/* 16px, or iOS zooms the page when the field takes focus. */}
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        maxLength={MAX_MESSAGE_LENGTH}
        rows={5}
        autoFocus
        aria-label="Feedback"
        placeholder="What's confusing, broken or missing"
        className="w-full resize-none rounded-xl border border-border bg-surface-2 px-4 py-3 text-[16px] leading-relaxed placeholder:text-muted focus:border-accent focus:outline-none"
      />
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={status === "sending" || !trimmed}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-sm font-semibold text-black transition active:scale-[0.98] disabled:opacity-50"
      >
        {status === "sending" && <Loader2 size={16} className="animate-spin" />}
        Send
      </button>
    </form>
  );
}
