"use client";

import { useState } from "react";
import { Check, Lightbulb, Loader2 } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { Field } from "@/components/metadata-fields";
import {
  COUNTER_THRESHOLD,
  MAX_MESSAGE_LENGTH,
  SUGGESTION_CATEGORIES,
  type SuggestionCategory,
} from "@/lib/suggestions";

/**
 * Somewhere to jot an idea, a bug or a recitation to find, without leaving
 * whatever you were listening to.
 *
 * A sheet rather than a page for the usual reason (see bottom-sheet.tsx): the
 * thought arrives mid-listen, and a route change would tear you away from the
 * screen that prompted it — you'd have to navigate back afterwards to carry on.
 *
 * It confirms in place rather than raising a toast. The toast exists for
 * actions that leave no trace on screen; a form has somewhere obvious to put
 * the answer, and closing the sheet the instant a note is sent gives you no
 * chance to see that it was.
 */

type Status = "idle" | "sending" | "sent";

const INPUT_CLASS =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none";

/**
 * `standalone` is true on the public /suggest page, where there's no sheet to
 * close and no admin to hand `pnpm suggestions:export` to — a visitor sending
 * a note doesn't have that command and shouldn't see it.
 */
export function SuggestionForm({
  onClose,
  standalone = false,
}: {
  onClose?: () => void;
  standalone?: boolean;
}) {
  const [category, setCategory] = useState<SuggestionCategory>("feature");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  const trimmed = message.trim();
  const remaining = MAX_MESSAGE_LENGTH - message.length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "sending" || trimmed.length === 0) return;

    setStatus("sending");
    setError(null);

    const res = await fetch("/api/suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category, message: trimmed, email: email.trim() }),
    }).catch(() => null);

    if (!res?.ok) {
      setStatus("idle");
      // 429 carries a message worth reading — it says when to come back —
      // whereas a 400 on a form this small means the email, the only field
      // that can be malformed once the textarea has anything in it.
      const body = await res?.json().catch(() => null);
      setError(
        body?.error ??
          (res?.status === 400
            ? "Check the email address and try again."
            : "Couldn't send that. Try again."),
      );
      return;
    }

    setStatus("sent");
  }

  if (status === "sent") {
    return (
      <div className="px-5 pt-2 pb-6 text-center">
        <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Check size={22} />
        </span>
        <p className="text-[15px] font-medium">Noted.</p>
        <p className="mt-1 text-sm text-muted">
          {standalone
            ? "Thanks — it's been sent."
            : (
              <>
                It&apos;s saved. Nothing in the app lists these — pull them out
                with <code className="text-xs">pnpm suggestions:export</code>.
              </>
            )}
        </p>

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              // Keeps the category — a run of notes is usually the same kind,
              // and re-picking it every time is the sort of friction that
              // stops you jotting the second thought at all.
              setMessage("");
              setStatus("idle");
            }}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-surface-2 px-4 text-sm font-medium transition hover:bg-surface-2/70"
          >
            Add another
          </button>
          {!standalone && (
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-sm text-muted transition hover:text-text"
            >
              Done
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 px-5 pt-2 pb-5">
      <Field label="Kind">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as SuggestionCategory)}
          className="min-h-12 w-full rounded-lg border border-border bg-surface px-3 text-sm focus:border-accent focus:outline-none"
        >
          {SUGGESTION_CATEGORIES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>

      <Field label="What's on your mind">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={MAX_MESSAGE_LENGTH}
          rows={5}
          required
          autoFocus
          placeholder="A feature you want, something that broke, a recitation worth adding…"
          className={`${INPUT_CLASS} resize-y leading-relaxed`}
        />
        {/* Only once it's close, so the common short note isn't shadowed by a
            number counting down at it. */}
        {remaining <= COUNTER_THRESHOLD && (
          <span
            className={`mt-1 block text-right text-xs ${
              remaining === 0 ? "text-red-400" : "text-muted"
            }`}
          >
            {remaining} left
          </span>
        )}
      </Field>

      <Field label="Email (optional)">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          inputMode="email"
          autoComplete="email"
          placeholder="Only if you want a reply"
          className={`${INPUT_CLASS} min-h-12`}
        />
      </Field>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={status === "sending" || trimmed.length === 0}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-bg transition disabled:opacity-40"
      >
        {status === "sending" && <Loader2 size={16} className="animate-spin" />}
        {status === "sending" ? "Sending…" : "Send suggestion"}
      </button>
    </form>
  );
}

/**
 * The entry point: a quiet row at the foot of the home page.
 *
 * Not in the tab bar — that's four tabs already, and a fifth would shrink
 * every one of them below a comfortable thumb target to make room for the
 * thing you'd tap least. Not sidebar-only either, since the sidebar is `md:`
 * and up, which is exactly the screen this app isn't used on.
 */
export default function SuggestionBox() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 items-center gap-2 text-sm text-muted transition hover:text-text"
      >
        <Lightbulb size={15} />
        Suggest a feature
      </button>

      {/* Unmounted while closed, so each opening starts on a blank note rather
          than whatever was half-typed and dismissed days ago. */}
      {open && (
        <BottomSheet usage="sheet:suggest" title="Suggest a feature" onClose={() => setOpen(false)}>
          <SuggestionForm onClose={() => setOpen(false)} />
        </BottomSheet>
      )}
    </>
  );
}
