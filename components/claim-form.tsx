"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { ROLES, ROLE_LABEL, WANTS, WANTS_LABEL } from "@/lib/rights-form";

/**
 * "Is this yours?" (lib/rights-requests.ts), drawn once for both doors: the
 * public page a reciter or masjid opens with no invite (app/claim), and the
 * sheet from Credits, which already knows the recitation and so asks for no
 * link.
 *
 * One filled button, at the app's 12px with no icon (the owner turned down
 * full-width pills with icons, Dec 10 2026). No field is labelled "name":
 * iOS offers a contact card for that word.
 */
type Role = (typeof ROLES)[number];
type Wants = (typeof WANTS)[number];

function Choice({ label, on, onPick }: { label: string; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onPick}
      className="flex min-h-12 w-full items-center gap-3 px-5 text-left transition active:bg-surface-2"
    >
      <span
        className={`flex size-[22px] shrink-0 items-center justify-center rounded-full ${
          on ? "bg-text text-bg" : "border-[1.5px] border-border"
        }`}
      >
        {on && <Check size={14} strokeWidth={3} aria-hidden />}
      </span>
      <span className="text-[15px]">{label}</span>
    </button>
  );
}

const fieldClass =
  "mt-1 h-12 w-full rounded-xl bg-surface-2 px-3.5 text-[16px] outline-none placeholder:text-muted";

export default function ClaimForm({
  trackId,
  onSent,
}: {
  /** From Credits: the recitation is known, so no link is asked for. */
  trackId?: string;
  onSent: (email: string) => void;
}) {
  const [link, setLink] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [wants, setWants] = useState<Wants | null>(null);
  const [account, setAccount] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = Boolean(role && wants && account.trim().length >= 2 && /\S+@\S+\.\S+/.test(email) && (trackId || link.trim()));

  async function send() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ link: link.trim(), trackId, role, wants, account: account.trim(), email: email.trim() }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) return onSent(email.trim());
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(body?.error ?? "Couldn't send. Check your connection and try again.");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {!trackId && (
        <label className="block px-5 pt-3.5">
          <span className="text-[13px] text-muted">Link to the recitation</span>
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="youtube.com/watch?v=…"
            className={fieldClass}
          />
        </label>
      )}
      <p className="px-5 pt-3.5 pb-0.5 text-[13px] text-muted">You are</p>
      <div role="radiogroup" aria-label="You are">
        {ROLES.map((r) => (
          <Choice key={r} label={ROLE_LABEL[r]} on={role === r} onPick={() => setRole(r)} />
        ))}
      </div>
      <p className="px-5 pt-3.5 pb-0.5 text-[13px] text-muted">You&apos;d like</p>
      <div role="radiogroup" aria-label="You'd like">
        {WANTS.map((w) => (
          <Choice key={w} label={WANTS_LABEL[w]} on={wants === w} onPick={() => setWants(w)} />
        ))}
      </div>
      <label className="block px-5 pt-3.5">
        <span className="text-[13px] text-muted">Your channel or account</span>
        <input
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          placeholder="youtube.com/@yourchannel"
          className={fieldClass}
        />
      </label>
      <label className="block px-5 pt-3.5">
        <span className="text-[13px] text-muted">Email for our reply</span>
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          className={fieldClass}
        />
      </label>
      {error && <p className="px-5 pt-3 text-sm text-red-400">{error}</p>}
      <div className="px-5 pt-5 pb-2">
        <button
          type="submit"
          disabled={!ready || busy}
          className="h-12 w-full rounded-xl bg-accent text-[15px] font-semibold text-black transition active:scale-[0.99] disabled:opacity-40"
        >
          {busy ? "Sending…" : "Send request"}
        </button>
      </div>
    </form>
  );
}

/** What both doors show once it's sent. */
export function ClaimSent({ email, children }: { email: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-5 pt-4 pb-2 text-center">
      <Check size={28} aria-hidden />
      <p className="mt-2.5 text-xl font-semibold">Request sent</p>
      <p className="mt-1 text-sm text-muted">Reply to {email}</p>
      {children}
    </div>
  );
}
