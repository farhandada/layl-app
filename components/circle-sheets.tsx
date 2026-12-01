"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, Share } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";
import {
  circleCodeFrom,
  circleLink,
  circleMessage,
  MAX_NAME_LENGTH,
} from "@/lib/circle-sky";

/**
 * Making a circle and inviting to one: the two sheets every way in shares
 * (Home's "Start a circle", the board's Invite). Create opens the new board
 * with its invite sheet already up, since a circle of one is nothing until
 * the link has gone out.
 */
export function useNewCircle(): { ask: () => void; sheet: React.ReactNode } {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  // The same sheet joins one (the owner left where to me, Nov 29 2026): a
  // circle's link opens in Safari, and the Home Screen app has its own
  // sign-in, so the app needs a way in that isn't the link. One box takes
  // the code typed or the whole invite pasted.
  const [joining, setJoining] = useState(false);
  const [typed, setTyped] = useState("");

  async function join() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/circles/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: circleCodeFrom(typed) }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as {
      id?: string;
      error?: string;
    } | null;
    setBusy(false);
    if (!res?.ok || !data?.id) {
      setError(data?.error ?? "Couldn't join. Try again.");
      return;
    }
    setOpen(false);
    setTyped("");
    router.refresh();
    router.push(`/circles/${data.id}`);
  }

  function swap() {
    setError(null);
    setJoining((j) => !j);
  }

  async function create() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/circles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: title }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as {
      id?: string;
      error?: string;
    } | null;
    setBusy(false);
    if (!res?.ok || !data?.id) {
      setError(data?.error ?? "Couldn't make the circle. Try again.");
      return;
    }
    setOpen(false);
    setTitle("");
    // Refresh, then push: the other order made a new page *replace* the one
    // behind it in history (the playlist walk, Nov 2026), so Back skipped Home.
    router.refresh();
    router.push(`/circles/${data.id}?invite=1`);
  }

  const sheet = open ? (
    <BottomSheet
      title={joining ? "Join a circle" : "New circle"}
      busy={busy}
      onClose={() => setOpen(false)}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) (joining ? join : create)();
        }}
        className="space-y-3 px-5 pb-3"
      >
        {joining ? (
          <input
            key="join"
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Code or invite link"
            aria-label="Circle code or invite link"
            name="circle-code"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoCapitalize="characters"
            enterKeyHint="go"
            className="h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-[16px] focus:border-accent focus:outline-none"
          />
        ) : (
          <input
            key="new"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="The brothers"
            // "Title", never "name": iOS offers AutoFill Contact over the
            // keyboard for a field it reads as a name (CLAUDE.md, playlists).
            aria-label="Circle title"
            name="circle-title"
            maxLength={MAX_NAME_LENGTH}
            autoComplete="off"
            // Circle names are often Arabic words iOS doesn't know: it
            // "corrected" Fajr to Fair in the Simulator (Nov 24 2026).
            autoCorrect="off"
            spellCheck={false}
            autoCapitalize="words"
            enterKeyHint="go"
            className="h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-[16px] focus:border-accent focus:outline-none"
          />
        )}
        {error && (
          <p role="status" className="text-sm text-red-400">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !(joining ? typed : title).trim()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98] disabled:opacity-40"
        >
          {busy && <Loader2 size={16} className="animate-spin" />}
          {joining ? "Join circle" : "Create circle"}
        </button>
        <button
          type="button"
          onClick={swap}
          disabled={busy}
          className="flex min-h-12 w-full items-center justify-center rounded-full bg-surface-2 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-50"
        >
          {joining ? "Start a new circle" : "Join with a code"}
        </button>
      </form>
    </BottomSheet>
  ) : null;

  return {
    ask: () => {
      setJoining(false);
      setError(null);
      setOpen(true);
    },
    sheet,
  };
}

export function InviteSheet({
  name,
  code,
  onClose,
}: {
  name: string;
  code: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const link = circleLink(window.location.origin, code);
  const message = circleMessage(name, link);

  function copy() {
    navigator.clipboard
      .writeText(message)
      .then(() => toast("Invite copied"))
      .catch(() => toast("Couldn't copy", { failed: true }));
  }

  function share() {
    if (!navigator.share) return copy();
    // Text alone, the link inside it: given a `url` too, some apps drop the
    // words (components/testers-client.tsx).
    navigator.share({ text: message }).catch((err: Error) => {
      if (err.name !== "AbortError") copy();
    });
  }

  return (
    <BottomSheet title={`Invite to ${name}`} onClose={onClose}>
      <div className="space-y-3 px-5 pb-3">
        <p className="truncate rounded-xl border border-dashed border-[#33506a] px-4 py-3.5 font-mono text-sm text-[#7cc4f5]">
          {link}
        </p>
        <p className="text-[13px] text-muted">Anyone with the link can join.</p>
        <button
          type="button"
          onClick={share}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98]"
        >
          <Share size={18} />
          Share invite
        </button>
        <button
          type="button"
          onClick={copy}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-surface-2 text-[15px] font-semibold transition active:scale-[0.98]"
        >
          <Copy size={17} />
          Copy link
        </button>
      </div>
    </BottomSheet>
  );
}

/**
 * Renaming a circle, from the board's title. Any member may (lib/circles.ts).
 * The field arrives with the old name selected, so typing replaces it.
 */
export function RenameSheet({
  id,
  name,
  onClose,
}: {
  id: string;
  name: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [title, setTitle] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unchanged = title.replace(/\s+/g, " ").trim() === name;

  async function save() {
    if (unchanged) return onClose();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/circles/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: title }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as {
      name?: string;
      error?: string;
    } | null;
    setBusy(false);
    if (!res?.ok || !data?.name) {
      setError(data?.error ?? "Couldn't rename it. Try again.");
      return;
    }
    toast("Circle renamed");
    onClose();
    router.refresh();
  }

  return (
    <BottomSheet title="Rename circle" busy={busy} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) save();
        }}
        className="space-y-3 px-5 pb-3"
      >
        <input
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          // "Title", never "name": see the New circle field above.
          aria-label="Circle title"
          name="circle-title"
          maxLength={MAX_NAME_LENGTH}
          autoComplete="off"
          // Circle names are often Arabic words iOS doesn't know: it
          // "corrected" Fajr to Fair in the Simulator (Nov 24 2026).
          autoCorrect="off"
          spellCheck={false}
          autoCapitalize="words"
          enterKeyHint="done"
          className="h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-[16px] focus:border-accent focus:outline-none"
        />
        {error && (
          <p role="status" className="text-sm text-red-400">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !title.trim()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98] disabled:opacity-40"
        >
          {busy && <Loader2 size={16} className="animate-spin" />}
          Save
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted disabled:opacity-50"
        >
          Cancel
        </button>
      </form>
    </BottomSheet>
  );
}
