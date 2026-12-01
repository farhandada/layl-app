"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Loader2, Pencil } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { HONORIFIC_OPTIONS } from "@/lib/honorifics";

/**
 * The honorific shown above a reciter's name, and the way to change it.
 *
 * Sits beside the name rather than inside it: the name field stays canonical
 * for sorting, search and autofill matching, which is the whole reason this
 * moved out of it. Every reciter starts as "Qari" — promoting someone to
 * "Sheikh" is a deliberate act, never inferred from a video title.
 */
export default function ReciterHonorific({
  reciterId,
  honorific,
}: {
  reciterId: string;
  honorific: string;
}) {
  const router = useRouter();

  const known = (HONORIFIC_OPTIONS as readonly string[]).includes(honorific);

  const [editing, setEditing] = useState(false);
  // "Other…" opens a text field in the sheet; it starts open when the current
  // honorific is one the list doesn't offer, so it can be corrected in place.
  const [typing, setTyping] = useState(!known);
  const [custom, setCustom] = useState(known ? "" : honorific);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function close() {
    if (busy) return;
    setEditing(false);
    setError(null);
    setTyping(!known);
    setCustom(known ? "" : honorific);
  }

  async function save(raw: string) {
    const value = raw.trim();
    if (!value || busy) return;
    if (value === honorific) {
      close();
      return;
    }

    setBusy(value);
    setError(null);

    const res = await fetch(`/api/reciters/${reciterId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ honorific: value }),
    }).catch(() => null);

    setBusy(null);

    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Couldn't save that.");
      return;
    }

    setEditing(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`Honorific: ${honorific}. Change it.`}
        className="group inline-flex min-h-11 items-center gap-1.5 px-2 pl-[calc(0.5rem+0.28em)] text-[13.5px] font-bold uppercase tracking-[0.28em] text-text/55 transition hover:text-text/45"
      >
        {honorific}
        <Pencil size={11} className="opacity-60" />
      </button>

      {/* A sheet of 48px rows, where this was a native select beside two
          28px icon buttons — the one dropdown left on a page used by thumb.
          A tap on a title saves it; there is nothing else to confirm. */}
      {editing && (
        <BottomSheet title="How they're addressed" onClose={close}>
          {HONORIFIC_OPTIONS.map((option) => (
            <SheetRow
              key={option}
              label={option}
              disabled={busy !== null}
              onClick={() => save(option)}
              trailing={
                busy === option ? (
                  <Loader2 size={18} className="animate-spin text-muted" />
                ) : option === honorific ? (
                  <Check size={18} className="text-accent" />
                ) : undefined
              }
            />
          ))}

          {typing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save(custom);
              }}
              className="flex items-center gap-2 px-5 py-2"
            >
              <input
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="Another title"
                aria-label="Another honorific"
                autoCorrect="off"
                autoCapitalize="words"
                spellCheck={false}
                autoFocus={known}
                className="min-h-12 min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-3 text-base focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy !== null || !custom.trim()}
                className="flex min-h-12 shrink-0 items-center rounded-lg bg-accent px-4 text-sm font-medium text-black transition hover:brightness-110 disabled:opacity-40"
              >
                {busy !== null && busy === custom.trim() ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  "Save"
                )}
              </button>
            </form>
          ) : (
            <SheetRow
              label="Other…"
              hint="Type a different title"
              disabled={busy !== null}
              onClick={() => setTyping(true)}
            />
          )}

          {error && (
            <p role="status" className="px-5 pb-2 text-xs text-red-400">
              {error}
            </p>
          )}
        </BottomSheet>
      )}
    </>
  );
}
