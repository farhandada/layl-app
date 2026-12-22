"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/** A friend link's one button, signed in: friends at once, then their profile. */
export default function FriendAddButton({ code }: { code: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/friends", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { id?: string; error?: string } | null;
    if (!res?.ok || !data?.id) {
      setBusy(false);
      setError(data?.error ?? "Couldn't add. Try again.");
      return;
    }
    router.refresh();
    router.replace(`/friend/${data.id}`);
  }

  return (
    <>
      {error && <p role="status" className="mb-3 text-[14px] text-red-400">{error}</p>}
      <button
        type="button"
        onClick={add}
        disabled={busy}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-accent text-base font-bold text-black transition active:scale-[0.98] disabled:opacity-60"
      >
        {busy && <Loader2 size={18} className="animate-spin" />}
        Add friend
      </button>
    </>
  );
}
