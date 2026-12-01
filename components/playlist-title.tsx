"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { useToast } from "@/components/toast-provider";

/**
 * The playlist name, edited in place.
 *
 * Playlists are created with a generated name, so this is where naming actually
 * happens — tap the title, type, done. Keeping it here rather than as a field on
 * the library screen means renaming works the same whenever you decide to do it.
 */
export default function PlaylistTitle({
  playlistId,
  name,
}: {
  playlistId: string;
  name: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [editing, setEditing] = useState(false);
  // Only exists while editing, so there's no copy of `name` to keep in step
  // with the server — the prop stays the single source of truth.
  const [draft, setDraft] = useState("");
  /** Shown instead of the prop between saving and the refresh landing. */
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  function beginEdit() {
    setDraft(pending ?? name);
    setEditing(true);
  }

  async function save() {
    const trimmed = draft.trim();
    setEditing(false);

    if (!trimmed || trimmed === (pending ?? name)) return;

    setPending(trimmed);
    const res = await fetch(`/api/playlists/${playlistId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    }).catch(() => null);

    if (!res?.ok) {
      // Back to the name it still has, and said: it used to snap back with
      // nothing to say why.
      setPending(null);
      toast("Couldn't rename it. Check your connection and try again.", { failed: true });
      return;
    }
    router.refresh();
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
          if (e.key === "Escape") setEditing(false);
        }}
        // "Title" for the reason the new-playlist box gives: "name" in the
        // label has iOS offer AutoFill Contact.
        aria-label="Playlist title"
        autoComplete="off"
        maxLength={100}
        className="w-full rounded-lg border border-accent bg-surface-2 px-2 py-1 text-3xl font-bold tracking-tight focus:outline-none sm:text-4xl"
      />
    );
  }

  return (
    // Wraps to two lines and then clips, inside the page's width. It was one
    // unbroken line in a column that centres its children, so nothing held
    // it to the screen: a long name ran off both edges and made the whole
    // page scroll sideways (821px of page on a 390px phone, Nov 2026).
    // 48px tall at least, where the text alone was 36.
    <button
      type="button"
      onClick={beginEdit}
      aria-label={`Rename ${name}`}
      className="group inline-flex min-h-12 max-w-full items-center gap-2 text-center sm:text-left"
    >
      <span className="line-clamp-2 min-w-0 text-3xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">
        {pending ?? name}
      </span>
      <Pencil
        size={15}
        className="shrink-0 text-muted opacity-60 transition group-hover:opacity-100"
      />
    </button>
  );
}
