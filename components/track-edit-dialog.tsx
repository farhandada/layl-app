"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import DiscardPrompt from "@/components/discard-prompt";
import { AyahField, Field, SurahField } from "@/components/metadata-fields";
import type { PlayerTrack } from "@/lib/types";

type ReciterOption = { id: string; name: string };

/**
 * Corrects a recitation's metadata — the manual fallback for anything the
 * title parser couldn't work out.
 *
 * Reciters here are existing ones only. Creating a reciter belongs to the
 * import flow; this is for fixing what's already in the library.
 */
export default function TrackEditDialog({
  track,
  onClose,
}: {
  track: PlayerTrack;
  onClose: (saved: boolean) => void;
}) {
  const [title, setTitle] = useState(track.title);
  const [reciterId, setReciterId] = useState(track.reciterId);
  const [surahNumber, setSurahNumber] = useState(
    track.surahNumber ? String(track.surahNumber) : "",
  );
  const [ayahStart, setAyahStart] = useState(
    track.ayahStart ? String(track.ayahStart) : "",
  );
  const [ayahEnd, setAyahEnd] = useState(track.ayahEnd ? String(track.ayahEnd) : "");

  const [reciters, setReciters] = useState<ReciterOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askDiscard, setAskDiscard] = useState(false);

  const dirty =
    title !== track.title ||
    reciterId !== track.reciterId ||
    surahNumber !== (track.surahNumber ? String(track.surahNumber) : "") ||
    ayahStart !== (track.ayahStart ? String(track.ayahStart) : "") ||
    ayahEnd !== (track.ayahEnd ? String(track.ayahEnd) : "");

  useEffect(() => {
    fetch("/api/reciters")
      .then((r) => r.json())
      .then((d) => setReciters(d.reciters ?? []))
      .catch(() => setReciters([]));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(false);
    };
    document.addEventListener("keydown", onKey);

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;

    setBusy(true);
    setError(null);

    const res = await fetch(`/api/tracks/${track.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        reciterId,
        surahNumber: surahNumber ? Number(surahNumber) : null,
        ayahStart: ayahStart ? Number(ayahStart) : null,
        ayahEnd: ayahEnd ? Number(ayahEnd) : null,
      }),
    }).catch(() => null);

    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Could not save those changes.");
      setBusy(false);
      return;
    }

    setBusy(false);
    onClose(true);
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6"
      // Clicking the backdrop dismisses — unless something was changed, see
      // DiscardPrompt. Clicks inside must not bubble to it.
      onClick={() => (dirty && !busy ? setAskDiscard(true) : onClose(false))}
      role="presentation"
    >
      {/* Its own layer, fading in under the panel as it rises, like every
          other sheet (bottom-sheet.tsx): this dialog arrived in one frame. */}
      <div aria-hidden className="sheet-dim-in absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${track.title}`}
        className="sheet-rise relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 pb-safe sm:rounded-2xl"
      >
        {askDiscard && (
          <DiscardPrompt onKeep={() => setAskDiscard(false)} onDiscard={() => onClose(false)} />
        )}
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Edit details</h2>
          <button
            onClick={() => onClose(false)}
            aria-label="Close"
            className="rounded-full p-1.5 text-muted transition hover:text-text"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Title">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface-2 min-h-12 px-3 py-2 text-sm focus:border-accent focus:outline-none"
            />
          </Field>

          <Field label="Reciter">
            <select
              value={reciterId}
              onChange={(e) => setReciterId(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface-2 h-12 px-3 py-2 text-sm focus:border-accent focus:outline-none"
            >
              {/* Keep the current reciter selectable before the list loads. */}
              {reciters.length === 0 && (
                <option value={track.reciterId}>{track.reciterName}</option>
              )}
              {reciters.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>

          <SurahField value={surahNumber} onChange={setSurahNumber} />

          <AyahField
            surah={surahNumber}
            start={ayahStart}
            end={ayahEnd}
            onStart={setAyahStart}
            onEnd={setAyahEnd}
          />

          {/* Saving here is what publishes a draft (app/api/tracks/[id]), and
              the button only ever said "Save" — the one place that explained
              it was a paragraph on the Library page. */}
          {track.isDraft && (
            <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
              This is a draft, so it isn&rsquo;t in the library yet. Check the
              surah and range, then save to publish it.
            </p>
          )}

          {error && (
            <p role="status" className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-400">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={busy || !title.trim()}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {busy ? "Saving…" : track.isDraft ? "Save and publish" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => onClose(false)}
              className="rounded-xl px-4 py-3 text-sm text-muted transition hover:text-text"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
