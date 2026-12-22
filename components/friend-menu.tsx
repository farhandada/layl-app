"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreVertical } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";

/**
 * ⋮ on a friend's profile: Remove, for a friend who came by link. Someone
 * you share a circle with has no menu, since they are a friend for as long
 * as you both are in it (lib/friends.ts).
 */
export default function FriendMenu({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();

  async function remove() {
    setBusy(true);
    const res = await fetch("/api/friends", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      toast("Couldn't remove", { failed: true });
      return;
    }
    router.refresh();
    router.replace("/account/friends");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="More"
        aria-haspopup="dialog"
        className="-mr-1 flex size-11 items-center justify-center rounded-full bg-text/10 transition active:scale-95"
      >
        <MoreVertical size={21} />
      </button>
      {open && (
        <BottomSheet title={`Remove ${name}?`} busy={busy} onClose={() => setOpen(false)}>
          <div className="space-y-3 px-5 pb-3">
            <p className="text-[14px] text-muted">Your friend link changes, so the old one stops working.</p>
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-red-500 text-[15px] font-bold text-white transition active:scale-[0.98] disabled:opacity-50"
            >
              Remove friend
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted"
            >
              Cancel
            </button>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
