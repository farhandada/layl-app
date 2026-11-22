"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Plus, Share, Trash2 } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";
import { formatInviteCode, inviteLink, inviteMessage } from "@/lib/invite-code";
import type { TesterRow } from "@/lib/testers";

/**
 * Settings → Testers: each tester's name, when they last opened the app, and
 * an on/off switch — the owner's pick (Nov 2026) of what to see, so whether
 * the link worked and whether it's used, without any of their listening.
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
                  <span className="truncate text-xs text-muted">
                    {enabled ? lastOpened(t.lastSeenAt) : "Off"}
                    {/* The owner's first question about a round of testers
                        is whether they come back daily: days the goal was
                        met, of the last fourteen, and the minutes behind
                        them. Nothing until there is something to count. */}
                    {t.minutes > 0 && ` · ${t.daysMet} of 14 days · ${t.minutes} min`}
                  </span>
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

function TesterSheet({
  tester,
  onClose,
  onDelete,
}: {
  tester: TesterRow;
  onClose: () => void;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <BottomSheet title={tester.name} onClose={onClose}>
      <Invite tester={tester} />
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
      .catch(() => toast("Couldn't copy"));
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
        <p className="truncate font-mono text-xs text-muted">{link}</p>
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

function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      // 48px target around a 30px-tall track.
      className="flex h-12 w-16 shrink-0 items-center justify-center"
    >
      <span
        className={`relative h-[30px] w-[50px] rounded-full transition-colors ${
          on ? "bg-accent" : "bg-surface-2 ring-1 ring-border"
        }`}
      >
        <span
          // left-0, or the knob sits where text would: a button centres its
          // text, which put the knob half a track to the right, off its end.
          className={`absolute top-[3px] left-0 h-6 w-6 rounded-full bg-white shadow transition-transform ${
            on ? "translate-x-[23px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
}

function lastOpened(iso: string | null): string {
  if (!iso) return "Never opened";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 2) return "Opened just now";
  if (minutes < 60) return `Opened ${minutes} min ago`;
  if (minutes < 24 * 60) return `Opened ${Math.round(minutes / 60)}h ago`;
  return `Opened ${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}
