"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { HONORIFIC_OPTIONS } from "@/lib/honorifics";

const OTHER = "__other__";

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

  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState(() =>
    (HONORIFIC_OPTIONS as readonly string[]).includes(honorific)
      ? honorific
      : OTHER,
  );
  const [custom, setCustom] = useState(
    (HONORIFIC_OPTIONS as readonly string[]).includes(honorific) ? "" : honorific,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = (choice === OTHER ? custom : choice).trim();

  async function save() {
    if (!value || busy) return;

    setBusy(true);
    setError(null);

    const res = await fetch(`/api/reciters/${reciterId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ honorific: value }),
    }).catch(() => null);

    setBusy(false);

    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Couldn't save that.");
      return;
    }

    setEditing(false);
    router.refresh();
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`Honorific: ${honorific}. Change it.`}
        className="group inline-flex items-center gap-1.5 text-sm font-medium tracking-wide text-accent transition hover:text-accent/80"
      >
        {honorific}
        <Pencil
          size={11}
          className="opacity-0 transition group-hover:opacity-60"
        />
      </button>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2 sm:items-start">
      <div className="flex items-center gap-2">
        <select
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
          aria-label="Honorific"
          className="rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-sm focus:border-accent focus:outline-none"
        >
          {HONORIFIC_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
          <option value={OTHER}>Other…</option>
        </select>

        {choice === OTHER && (
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="Honorific"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
            className="w-32 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-sm focus:border-accent focus:outline-none"
          />
        )}

        <button
          type="button"
          onClick={save}
          disabled={busy || !value}
          aria-label="Save honorific"
          className="rounded-lg bg-accent p-1.5 text-black transition hover:brightness-110 disabled:opacity-40"
        >
          {busy ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Check size={14} />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setEditing(false);
            setError(null);
          }}
          aria-label="Cancel"
          className="rounded-lg p-1.5 text-muted transition hover:text-text"
        >
          <X size={14} />
        </button>
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
