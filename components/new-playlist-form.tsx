"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Plus } from "lucide-react";
import { lockScroll } from "@/lib/scroll-lock";
import { nextPlaylistName } from "@/lib/playlist-name";

/**
 * The name a new playlist is given, asked in a sheet with the next free
 * "My Playlist #N" already typed in and selected.
 *
 * Until Nov 2026 nothing was asked: a tap on + made "My Playlist #3" and
 * opened it, on the reasoning that naming a thing before it holds anything is
 * backwards. The owner's words on meeting it: "I didn't even put a name and
 * it creates it" — a stray tap was a playlist, and three stray taps were
 * three of them. This is how Spotify's + does it on a phone: the default is
 * there to accept, typing replaces it, and Cancel makes nothing.
 *
 * A name cleared to nothing is sent as no name, and the server gives the
 * default (app/api/playlists), so there is no way to make one called "".
 */
export function PlaylistNameForm({
  suggested,
  busy,
  error,
  onSubmit,
  onCancel,
  card = false,
}: {
  suggested: string;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onCancel: () => void;
  /** Drawn in the middle-of-the-screen card: Cancel and Create side by side. */
  card?: boolean;
}) {
  const [name, setName] = useState(suggested);
  const cancel = (
    <button
      type="button"
      onClick={onCancel}
      disabled={busy}
      className={
        card
          ? "flex min-h-12 items-center justify-center rounded-full bg-white/10 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-50"
          : "flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted disabled:opacity-50"
      }
    >
      Cancel
    </button>
  );
  const create = (
    <button
      type="submit"
      disabled={busy}
      className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent font-semibold text-black transition active:scale-[0.98] disabled:opacity-50 ${card ? "text-[15px]" : "text-sm"}`}
    >
      {busy && <Loader2 size={16} className="animate-spin" />}
      Create
    </button>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit(name.trim());
      }}
      className={card ? "space-y-4" : "space-y-3 px-5 pb-3"}
    >
      <input
        autoFocus
        // Selected on arrival, so the first key typed replaces the default
        // instead of adding to it.
        onFocus={(e) => e.currentTarget.select()}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={suggested}
        // "Title", not "name": iOS reads "name" in a field's label and
        // offers "AutoFill Contact" above the keyboard, and autocomplete=off
        // alone did not stop it (Simulator, Nov 2026).
        aria-label="Playlist title"
        name="playlist-title"
        maxLength={100}
        autoComplete="off"
        autoCapitalize="sentences"
        enterKeyHint="done"
        // 16px: anything smaller and iOS zooms the page when the field is focused.
        className="h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-[16px] focus:border-accent focus:outline-none"
      />
      {error && (
        <p role="status" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {card ? (
        <div className="grid grid-cols-2 gap-2.5">
          {cancel}
          {create}
        </div>
      ) : (
        <>
          {create}
          {cancel}
        </>
      )}
    </form>
  );
}


/**
 * New playlist asks in a small card in the middle of the screen, like an iOS
 * alert, not a sheet. The owner, Dec 7 2026, of the sheet: "i don't like the
 * way it goes all the way like that" — a sheet with a field stands on the
 * keyboard, so it rose half the screen with it. Of three drawn (full screen,
 * this card, one line on the keys) they picked this one
 * (mockups/playlist-create/board.png).
 *
 * The card never moves once drawn. It sits high enough (17vh) that the keys
 * stop short of Create on an iPhone 17, so iOS has no field to scroll the
 * page for (the reason BottomSheet holds its field still). Portalled to the
 * body, above the tab bar, like the sheets.
 */
function NameCard({
  busy,
  leaving,
  onLeave,
  onGone,
  children,
}: {
  busy: boolean;
  /** Cancel, the dim or Escape asked it to go; it fades, then `onGone`. */
  leaving: boolean;
  onLeave: () => void;
  onGone: () => void;
  children: React.ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const leave = useCallback(() => {
    if (!busy) onLeave();
  }, [busy, onLeave]);

  // Away the way it came, faster: gone in a single frame it flashed off
  // (`pnpm test:motion`).
  useEffect(() => {
    if (!leaving) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && card.current?.contains(focused)) focused.blur();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !card.current || !dim.current) {
      onGone();
      return;
    }
    const timing = { duration: 200, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "forwards" as const };
    const a = card.current.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.96)" }], timing);
    const b = dim.current.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    let done = false;
    const gone = () => {
      if (!done) onGone();
      done = true;
    };
    b.finished.then(gone, () => {});
    return () => {
      done = true;
      a.cancel();
      b.cancel();
    };
  }, [leaving, onGone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") leave();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [leave]);

  // The page behind holds still, a focused field included (lib/scroll-lock.ts).
  useEffect(() => lockScroll(), []);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-8 pt-[17vh]" role="presentation" onClick={leave}>
      <div ref={dim} aria-hidden="true" className="sheet-dim-in absolute inset-0 bg-black/65" />
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label="New playlist"
        onClick={(e) => e.stopPropagation()}
        className="card-in relative w-full max-w-[320px] rounded-[22px] border border-border bg-surface p-5 shadow-2xl"
      >
        <h2 className="mb-4 text-center text-[17px] font-semibold">New playlist</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Asks for a name, makes the playlist and opens it, for any button that
 * offers to: Library's +, its "New" beside the heading and its "New playlist"
 * tile share this, so they can't come to do it two ways. `names` are the
 * playlists this account already has, which is what the default is numbered
 * from. Render `sheet` somewhere; `ask` opens it.
 */
export function useNewPlaylist(names: readonly string[]): {
  ask: () => void;
  sheet: React.ReactNode;
} {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(name: string) {
    setBusy(true);
    setError(null);

    const res = await fetch("/api/playlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(name ? { name } : {}),
    }).catch(() => null);

    if (!res?.ok) {
      setBusy(false);
      setError("Couldn't create it. Check your connection and try again.");
      return;
    }

    const { playlist } = await res.json();
    setBusy(false);
    setOpen(false);
    // Library is redrawn first, while it is still the screen, and the new
    // playlist opened after: Back then finds Library with this one in it.
    // The other way round — push, then refresh, as it was — the refresh
    // landed on the navigation still in flight and it replaced Library in
    // the phone's history instead of being added after it, so Back from a
    // playlist you had just made went to Home (measured: history.length
    // stayed 3 across the +, and 4 after opening the same playlist by its
    // tile).
    router.refresh();
    router.push(`/library/${playlist.id}`);
  }

  const leave = useCallback(() => setLeaving(true), []);
  const gone = useCallback(() => {
    setOpen(false);
    setLeaving(false);
  }, []);
  const sheet = open ? (
    <NameCard busy={busy} leaving={leaving} onLeave={leave} onGone={gone}>
      <PlaylistNameForm
        card
        suggested={nextPlaylistName(names)}
        busy={busy}
        error={error}
        onSubmit={(name) => void create(name)}
        onCancel={leave}
      />
    </NameCard>
  ) : null;

  return {
    ask: () => {
      setError(null);
      setLeaving(false);
      setOpen(true);
    },
    sheet,
  };
}

/**
 * Library's +, top right, where Spotify keeps its own: a full-width "New
 * playlist" bar was the biggest thing on the screen (design review, Nov
 * 2026) for something done once a month.
 */
export default function NewPlaylistButton({ names }: { names: readonly string[] }) {
  const { ask, sheet } = useNewPlaylist(names);
  return (
    <>
      <button
        type="button"
        onClick={ask}
        aria-label="New playlist"
        className="flex h-12 w-12 items-center justify-center rounded-full text-text transition active:scale-95"
      >
        <Plus size={24} />
      </button>
      {sheet}
    </>
  );
}
