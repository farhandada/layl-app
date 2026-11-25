"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";

/**
 * The code Settings → Testers asks for (TESTERS_CODE, lib/auth.ts). Checked
 * by the server, which sets a 15-minute unlock; refreshing then draws the
 * list. A plain text field with no <form>: a dotted one brings iOS's "Save
 * Password?" sheet, as the sign-in field's comment measured.
 */
export default function TestersLock() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function unlock() {
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/testers/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    }).catch(() => null);
    if (res?.ok) {
      router.refresh();
      return;
    }
    const data = await res?.json().catch(() => null);
    setError(data?.error ?? "Couldn't check the code");
    setBusy(false);
  }

  return (
    <div className="flex flex-col items-center pt-16 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-surface-2">
        <Lock size={24} />
      </span>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">Testers</h1>
      <p className="mt-1 text-sm text-muted">Enter the code</p>
      <input
        type="text"
        aria-label="Code"
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        value={code}
        onChange={(e) => {
          setCode(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void unlock();
          }
        }}
        className="mt-6 h-14 w-full max-w-xs rounded-2xl border-[1.5px] border-border bg-surface px-4 text-center text-[17px] tracking-widest focus:border-accent focus:outline-none"
      />
      <p role="alert" className="mt-2 min-h-5 text-sm text-red-400">
        {error}
      </p>
      <button
        type="button"
        onClick={() => void unlock()}
        disabled={!code.trim() || busy}
        className="mt-2 flex min-h-12 w-full max-w-xs items-center justify-center rounded-full bg-accent px-5 text-[15px] font-semibold text-black transition active:scale-[0.98] disabled:opacity-40"
      >
        {busy ? "Checking…" : "Unlock"}
      </button>
    </div>
  );
}
