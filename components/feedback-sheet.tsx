"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bug, Check, ChevronRight, Lightbulb, Loader2, Mic } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import ReciterAvatar from "@/components/reciter-avatar";
import type { ReciterSummary } from "@/lib/types";
import { FEEDBACK_KINDS, FEEDBACK_LABELS, FEEDBACK_PROMPTS, type FeedbackKind } from "@/lib/feedback";
import { MAX_MESSAGE_LENGTH } from "@/lib/suggestions";

const ICONS: Record<FeedbackKind, React.ReactNode> = {
  reciter: <Mic size={18} />,
  feature: <Lightbulb size={18} />,
  problem: <Bug size={18} />,
};

/**
 * A tester's note to the owner, who reads it under Settings → Testers with
 * their name and its kind on it. Opened by Home's Feedback button
 * (components/feedback-button.tsx) and by Account → Send feedback.
 *
 * It opens on three rows, not on a blank field. The owner's words, the day
 * the first tester was invited: "suggest a feature or suggest a reciter" —
 * they wanted those offered by name, and a box that says only "feedback"
 * gets "nice app" typed into it. It is also how apps in a test round ask
 * (Snapchat's shake menu is "I spotted a bug" / "I have a suggestion";
 * TestFlight asks what the screenshot is about): the question before the
 * field is what makes the answer usable. And a menu opens with no keyboard,
 * so a tap on Feedback by mistake costs one swipe down.
 *
 * Nothing about the phone rides along — no screen, no device, no version.
 * Test builds usually attach those; /account/privacy tells testers the owner
 * sees their name, their listening and what they write, and this keeps that
 * true.
 *
 * A sheet for the reason every form here is one: the thought arrives while
 * listening, and a route change would take the screen that prompted it away.
 * It says "Sent" in place rather than closing, so there is a moment to see
 * that it went.
 */
export default function FeedbackSheet({
  onClose,
  startOn = null,
}: {
  onClose: () => void;
  /** Open straight on one kind's field: Home's Reciter button. Back still leads to the three rows. */
  startOn?: FeedbackKind | null;
}) {
  const [kind, setKind] = useState<FeedbackKind | null>(startOn);
  return (
    <BottomSheet title={kind ? FEEDBACK_LABELS[kind] : "Feedback"} onClose={onClose}>
      {kind ? (
        // Keyed, so going back and picking another row starts a blank field.
        <FeedbackForm key={kind} kind={kind} onBack={() => setKind(null)} onClose={onClose} />
      ) : (
        <div className="pb-2">
          {FEEDBACK_KINDS.map((k) => (
            <SheetRow
              key={k}
              icon={ICONS[k]}
              label={FEEDBACK_LABELS[k]}
              trailing={<ChevronRight size={18} className="text-muted" />}
              onClick={() => setKind(k)}
            />
          ))}
        </div>
      )}
    </BottomSheet>
  );
}

function FeedbackForm({ kind, onBack, onClose }: { kind: FeedbackKind; onBack: () => void; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const trimmed = message.trim();
  const alreadyHere = useAlreadyHere(kind === "reciter" ? trimmed : "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "sending" || !trimmed) return;
    setStatus("sending");
    setError(null);
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, message: trimmed }),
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
        <p role="status" className="text-[15px] font-medium">
          Sent
        </p>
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
    <form onSubmit={submit} className="flex flex-col gap-3 px-5 pt-1 pb-3">
      {/* 16px, or iOS zooms the page when the field takes focus. */}
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        maxLength={MAX_MESSAGE_LENGTH}
        rows={4}
        autoFocus
        aria-label={FEEDBACK_LABELS[kind]}
        placeholder={FEEDBACK_PROMPTS[kind]}
        name="feedback-note"
        autoComplete="off"
        className="w-full resize-none rounded-xl border border-border bg-surface-2 px-4 py-3 text-[16px] leading-relaxed placeholder:text-muted focus:border-accent focus:outline-none"
      />
      {alreadyHere.length > 0 && (
        <div>
          <p className="px-1 pb-1 text-xs font-medium text-muted">Already in Layl</p>
          {alreadyHere.map((r) => (
            <Link
              key={r.id}
              href={`/reciter/${r.id}`}
              onClick={onClose}
              className="flex min-h-14 items-center gap-3 rounded-xl px-1 py-1.5 transition active:bg-surface-2"
            >
              <ReciterAvatar name={r.name} src={r.photoUrl} className="size-10 shrink-0 rounded-full" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium">{r.name}</span>
                <span className="block text-xs text-muted">
                  {r.trackCount} {r.trackCount === 1 ? "recitation" : "recitations"}
                </span>
              </span>
              <ChevronRight size={18} className="shrink-0 text-muted" />
            </Link>
          ))}
        </div>
      )}
      {error && (
        <p role="status" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={status === "sending" || !trimmed}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-sm font-semibold text-black transition active:scale-[0.98] disabled:opacity-50"
      >
        {status === "sending" && <Loader2 size={16} className="animate-spin" />}
        Send
      </button>
      <button
        type="button"
        onClick={onBack}
        disabled={status === "sending"}
        className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted disabled:opacity-50"
      >
        Back
      </button>
    </form>
  );
}

/**
 * Reciters already in the library that what's being typed names, so a
 * tester asking for Mishary finds him one tap away instead of waiting on a
 * request for someone they can already play. Only for a short first line,
 * the shape of a name: a sentence about a reciter would match nobody anyway
 * (every word has to land, lib/search-match.ts), and asking costs a search.
 * Asked of /api/search, the screen's own matcher, so the two never disagree.
 */
function useAlreadyHere(text: string): ReciterSummary[] {
  const line = (text.split("\n")[0] ?? "").replace(/https?:\/\/\S+/g, "").trim();
  const query = line.length >= 3 && line.length <= 40 ? line : "";
  const [found, setFound] = useState<{ query: string; reciters: ReciterSummary[] }>({ query: "", reciters: [] });
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((body: { reciters?: ReciterSummary[] } | null) => {
          if (body) setFound({ query, reciters: (body.reciters ?? []).slice(0, 2) });
        })
        .catch(() => {});
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  // What was found for what is typed now, never for what was typed before.
  return query && found.query === query ? found.reciters : [];
}
