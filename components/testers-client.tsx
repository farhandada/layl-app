"use client";

import { useState } from "react";
import Switch from "@/components/switch";
import { useRouter } from "next/navigation";
import { Copy, Loader2, Pencil, Plus, Share, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";
import { formatInviteCode, inviteLink, inviteMessage } from "@/lib/invite-code";
import type { TesterRow } from "@/lib/testers";

/**
 * Settings → Testers: each tester's name and an on/off switch — the owner's
 * pick (Nov 24 2026: "I just want to see their name").
 *
 * An invite is a link and a code together, shared as one message: the link
 * signs them in where they tap it, and the code is for the installed app on
 * an iPhone, which doesn't share Safari's sign-in (lib/invite-code.ts).
 */
export default function TestersClient({ testers }: { testers: TesterRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<TesterRow | null>(null);
  // Optimistic switches, so a tap moves the switch before the round trip.
  const [enabledOverride, setEnabledOverride] = useState<Record<string, boolean>>({});

  async function call(url: string, init: RequestInit) {
    const res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json" },
    }).catch(() => null);
    if (!res?.ok) {
      // The 15-minute unlock ran out: the page draws the code screen again.
      if (res?.status === 423) router.refresh();
      const data = await res?.json().catch(() => null);
      throw new Error(data?.error ?? "Couldn't save that");
    }
    return res.json();
  }

  function setEnabled(t: TesterRow, enabled: boolean) {
    setEnabledOverride((m) => ({ ...m, [t.id]: enabled }));
    call(`/api/admin/testers/${t.id}`, { method: "PATCH", body: JSON.stringify({ enabled }) })
      .then(() => router.refresh())
      .catch((err: Error) => {
        setEnabledOverride((m) => ({ ...m, [t.id]: !enabled }));
        toast(err.message);
      });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setCreating(true)}
        className="mb-4 flex min-h-12 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-black transition active:scale-[0.98]"
      >
        <Plus size={18} />
        New tester
      </button>

      {testers.length === 0 ? (
        <p className="py-6 text-sm text-muted">No testers yet.</p>
      ) : (
        <ul className="divide-y divide-border/60 border-y border-border/60">
          {testers.map((t) => {
            const enabled = enabledOverride[t.id] ?? t.enabled;
            return (
              <li key={t.id} className="flex min-h-16 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setOpen(t)}
                  className="flex min-h-16 min-w-0 flex-1 flex-col justify-center px-1 text-left"
                >
                  <span className={`truncate text-[15px] ${enabled ? "" : "text-muted"}`}>
                    {t.name}
                  </span>
                  {!enabled && <span className="truncate text-xs text-muted">Off</span>}
                </button>
                <Switch
                  on={enabled}
                  label={`${t.name} ${enabled ? "on" : "off"}`}
                  onChange={(on) => setEnabled(t, on)}
                />
              </li>
            );
          })}
        </ul>
      )}

      {creating && (
        <NewTesterSheet
          onClose={() => setCreating(false)}
          onCreated={() => router.refresh()}
          create={(name) =>
            call("/api/admin/testers", { method: "POST", body: JSON.stringify({ name }) })
          }
          lookup={async (id) => {
            const { testers } = await call("/api/admin/testers", { method: "GET" });
            return (testers as TesterRow[]).find((x) => x.id === id) ?? null;
          }}
        />
      )}

      {open && (
        <TesterSheet
          tester={open}
          onClose={() => setOpen(null)}
          onRename={(name) =>
            call(`/api/admin/testers/${open.id}`, { method: "PATCH", body: JSON.stringify({ name }) }).then(() => {
              setOpen(null);
              toast(`Renamed ${name}`);
              router.refresh();
            })
          }
          onDelete={() =>
            call(`/api/admin/testers/${open.id}`, { method: "DELETE" })
              .then(() => {
                setOpen(null);
                toast(`${open.name} removed`);
                router.refresh();
              })
              .catch((err: Error) => toast(err.message))
          }
        />
      )}
    </>
  );
}

function NewTesterSheet({
  onClose,
  onCreated,
  create,
  lookup,
}: {
  onClose: () => void;
  onCreated: () => void;
  create: (name: string) => Promise<{ id: string }>;
  lookup: (id: string) => Promise<TesterRow | null>;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<TesterRow | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { id } = await create(name.trim());
      setMade(await lookup(id));
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (made) {
    return (
      <BottomSheet title={made.name} onClose={onClose}>
        <Invite tester={made} />
      </BottomSheet>
    );
  }

  return (
    <BottomSheet title="New tester" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 px-5 pb-3">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name"
          maxLength={40}
          autoCapitalize="words"
          className="h-12 w-full rounded-xl border border-border bg-surface-2 px-4 text-[16px] focus:border-accent focus:outline-none"
        />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={busy || !name.trim()}
          className="flex min-h-12 w-full items-center justify-center rounded-full bg-accent text-sm font-semibold text-black transition active:scale-[0.98] disabled:opacity-50"
        >
          {busy ? "Making…" : "Make invite"}
        </button>
      </form>
    </BottomSheet>
  );
}

/**
 * One tester: their invite, Rename and Delete. Rename asks in this sheet, as
 * "New playlist" does in Add to playlist (components/add-to-playlist-sheet.tsx):
 * the sheet stays and its rows give way to the field, which focuses itself so
 * the sheet rises onto the keyboard (bottom-sheet.tsx). The owner's ask, Nov
 * 30 2026. The new name reaches what they wrote before (lib/testers.ts,
 * `listFeedback`) and their own Account screen; their invite code is kept.
 */
function TesterSheet({
  tester,
  onClose,
  onRename,
  onDelete,
}: {
  tester: TesterRow;
  onClose: () => void;
  onRename: (name: string) => Promise<void>;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (renaming) {
    return (
      <BottomSheet title="Rename" onClose={onClose}>
        <RenameForm
          current={tester.name}
          busy={busy}
          error={error}
          onSubmit={(name) => {
            if (name === tester.name) return onClose();
            setBusy(true);
            setError(null);
            onRename(name).catch((err: Error) => {
              setBusy(false);
              setError(err.message);
            });
          }}
          onCancel={() => {
            setError(null);
            setRenaming(false);
          }}
        />
      </BottomSheet>
    );
  }

  return (
    <BottomSheet title={tester.name} onClose={onClose}>
      <Invite tester={tester} />
      <div className="my-1 h-px bg-border/60" />
      <SheetRow icon={<Pencil size={18} />} label="Rename" onClick={() => setRenaming(true)} />
      <div className="my-1 h-px bg-border/60" />
      <SheetRow
        icon={<Trash2 size={18} />}
        label={confirm ? `Delete ${tester.name} and their data?` : "Delete tester"}
        hint={confirm ? "Their streak, hearts and playlists go too" : undefined}
        danger
        onClick={() => (confirm ? onDelete() : setConfirm(true))}
      />
    </BottomSheet>
  );
}

/** The field Rename gives way to, with the tester's name in it, selected. */
function RenameForm({
  current,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  current: string;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(current);
  const trimmed = value.trim();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && trimmed) onSubmit(trimmed);
      }}
      className="space-y-3 px-5 pb-3"
    >
      <input
        autoFocus
        // Selected on arrival, so typing replaces it; a tap puts the caret in.
        onFocus={(e) => e.currentTarget.select()}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        // Never the word "name": iOS reads it and offers AutoFill Contact
        // over the keyboard (lib/feedback.ts, the playlist field).
        aria-label="Tester"
        maxLength={40}
        autoComplete="off"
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
        disabled={busy || !trimmed}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-sm font-semibold text-black transition active:scale-[0.98] disabled:opacity-50"
      >
        {busy && <Loader2 size={16} className="animate-spin" />}
        Save
      </button>
      <button
        type="button"
        onClick={onCancel}
        disabled={busy}
        className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted disabled:opacity-50"
      >
        Cancel
      </button>
    </form>
  );
}

/**
 * The invite as it is sent. Share hands the message to the phone's own share
 * sheet, so it goes to a person in two taps; Copy is the same words for
 * anywhere the sheet doesn't reach. What the words must not be is in
 * inviteMessage.
 */
function Invite({ tester }: { tester: TesterRow }) {
  const toast = useToast();
  const code = formatInviteCode(tester.inviteCode);
  const link = typeof window === "undefined" ? "" : inviteLink(window.location.origin, tester.inviteCode);
  const message = inviteMessage(link, tester.inviteCode);

  function copy() {
    navigator.clipboard
      .writeText(message)
      .then(() => toast("Invite copied"))
      .catch(() => toast("Couldn't copy", { failed: true }));
  }

  function share() {
    if (!navigator.share) return copy();
    // Text alone, the link inside it: given a `url` as well, the sheet
    // treats the link as the thing shared and some apps drop the words.
    navigator.share({ text: message }).catch((err: Error) => {
      // Closing the sheet is an answer, not a failure.
      if (err.name !== "AbortError") copy();
    });
  }

  return (
    <div className="px-5 pb-2">
      <div className="rounded-xl bg-surface-2 px-4 py-3">
        {/* A link works once, then only the code does: said here, so the
            owner knows a used link sent again will land on sign-in. */}
        <p className="flex items-center gap-2 text-xs text-muted">
          <span className={`min-w-0 truncate font-mono ${tester.linkUsedAt ? "line-through" : ""}`}>{link}</span>
          {tester.linkUsedAt && <span className="shrink-0 font-semibold">Link used</span>}
        </p>
        <p className="mt-1 font-mono text-lg tracking-[0.15em]">{code}</p>
      </div>
      <button
        type="button"
        onClick={share}
        className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-text text-sm font-semibold text-bg transition active:scale-[0.98]"
      >
        <Share size={16} />
        Share invite
      </button>
      <button
        type="button"
        onClick={copy}
        className="mt-1 flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold text-muted transition active:scale-[0.98]"
      >
        <Copy size={16} />
        Copy
      </button>
    </div>
  );
}
