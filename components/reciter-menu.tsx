"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, MoreVertical, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import { removeDownload } from "@/lib/downloads";

/**
 * Actions on the reciter themselves, kept away from anything on a track.
 *
 * Deleting from here removes the profile *and* every recitation attributed to
 * them, which is a much larger action than the delete on a track row — so it
 * lives behind its own menu rather than sitting next to controls that affect
 * one recording.
 */
export default function ReciterMenu({
  reciterId,
  name,
  trackCount,
  draftCount = 0,
}: {
  reciterId: string;
  name: string;
  /** Drafts included: they go with the reciter too. */
  trackCount: number;
  draftCount?: number;
}) {
  const router = useRouter();
  const toast = useToast();
  const { removeFromQueue } = usePlayer();

  const [panel, setPanel] = useState<"menu" | "confirm" | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setPanel(null);
    setPassword("");
    setError(null);
  }

  async function deleteReciter() {
    if (busy || password.length === 0) return;

    setBusy(true);
    setError(null);

    const res = await fetch(`/api/reciters/${reciterId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }).catch(() => null);

    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setBusy(false);
      // Stays open with the field cleared: a wrong password is a retry, not a
      // reason to make them find the menu again.
      setPassword("");
      setError(data?.error ?? "Couldn't delete that reciter.");
      return;
    }

    const data = await res.json().catch(() => ({}));

    // The queue holds tracks by id, and every one of these is now a dead URL.
    for (const id of data.trackIds ?? []) removeFromQueue(id);
    // Their downloads too, or Settings went on counting space no screen can
    // reach any more; only "Remove all" cleared it.
    for (const url of (data.audioUrls ?? []) as string[]) void removeDownload(url).catch(() => {});

    // Before navigating, not after: the toast belongs to the provider up in the
    // layout, but queuing it behind a route change means setting state while
    // this component is on its way out, and the update can be dropped.
    toast(
      data.trackCount === 1
        ? `Deleted ${data.name} and 1 recitation`
        : `Deleted ${data.name} and ${data.trackCount} recitations`,
    );

    // Away from a page that no longer exists, before the refresh 404s it.
    router.replace("/");
    router.refresh();
  }

  // Drafts are named because the page doesn't list them: "all 12" under a
  // header that says 9 reads as a mistake unless the other 3 are accounted for.
  const countLabel =
    `${trackCount} ${trackCount === 1 ? "recitation" : "recitations"}` +
    (draftCount > 0 ? ` (${draftCount} ${draftCount === 1 ? "draft" : "drafts"})` : "");

  return (
    <>
      <button
        type="button"
        onClick={() => setPanel("menu")}
        aria-label={`More options for ${name}`}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-text"
      >
        <MoreVertical size={20} />
      </button>

      {panel === "menu" && (
        <BottomSheet title={name} onClose={close}>
          <SheetRow
            icon={<Trash2 size={18} />}
            label="Delete reciter"
            hint={`Removes this profile and all ${countLabel}`}
            danger
            onClick={() => {
              setPanel("confirm");
              setError(null);
            }}
          />
        </BottomSheet>
      )}

      {panel === "confirm" && (
        <BottomSheet title={`Delete ${name}?`} onClose={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              deleteReciter();
            }}
            className="px-5 pb-4"
          >
            <p className="text-[15px] text-text">
              Delete <span className="font-semibold">{name}</span> and all{" "}
              <span className="font-semibold">{countLabel}</span>? This can&rsquo;t be
              undone.
            </p>

            <label
              htmlFor="reciter-delete-password"
              className="mt-4 block text-xs text-muted"
            >
              Enter the confirmation password
            </label>
            <input
              id="reciter-delete-password"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              autoComplete="off"
              autoFocus
              aria-invalid={error !== null}
              aria-describedby={error ? "reciter-delete-error" : undefined}
              className="mt-1.5 min-h-12 w-full rounded-xl border border-border bg-surface-2 px-3 text-base outline-none transition focus:border-accent"
            />

            {error && (
              <p
                id="reciter-delete-error"
                role="alert"
                className="mt-2 text-sm text-red-400"
              >
                {error}
              </p>
            )}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={close}
                className="min-h-12 flex-1 rounded-xl bg-surface-2 text-sm font-medium text-muted transition hover:text-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || password.length === 0}
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-red-500/15 text-sm font-semibold text-red-400 transition hover:bg-red-500/25 disabled:opacity-40"
              >
                {busy && <Loader2 size={15} className="animate-spin" />}
                Delete
              </button>
            </div>
          </form>
        </BottomSheet>
      )}
    </>
  );
}
