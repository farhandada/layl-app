"use client";

import { useState } from "react";
import { ChevronRight, Copy, Link2, Share } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";
import { FRIENDS_SEE, friendLink, friendMessage } from "@/lib/friend-link";

/**
 * "Share your friend link", at the foot of Friends: whoever opens it and
 * taps Add is your friend at once, and someone not on Layl joins by it (the
 * owner's picks, Dec 21 2026). The code is made on the first tap, not with
 * the screen, so nobody has a link they never asked for. The sheet is the
 * circle's invite sheet again (components/circle-sheets.tsx).
 */
export default function FriendLinkRow() {
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function open() {
    if (busy) return;
    setBusy(true);
    const res = await fetch("/api/friends/link", { method: "POST" }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { code?: string } | null;
    setBusy(false);
    if (!res?.ok || !data?.code) return toast("Couldn't get your link", { failed: true });
    setLink(friendLink(window.location.origin, data.code));
  }

  function copy(text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => toast("Link copied"))
      .catch(() => toast("Couldn't copy", { failed: true }));
  }

  function share(text: string) {
    if (!navigator.share) return copy(text);
    // Text alone, the link inside it (components/circle-sheets.tsx).
    navigator.share({ text }).catch((err: Error) => {
      if (err.name !== "AbortError") copy(text);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        disabled={busy}
        aria-haspopup="dialog"
        className="mt-5 flex min-h-14 w-full items-center gap-3 rounded-2xl bg-surface px-3.5 text-left transition active:bg-surface-2/60 disabled:opacity-60"
      >
        <Link2 aria-hidden size={22} strokeWidth={1.8} className="shrink-0 text-muted" />
        <span className="flex-1 text-base">Share your friend link</span>
        <ChevronRight aria-hidden size={18} className="shrink-0 text-muted" />
      </button>
      {link && (
        <BottomSheet title="Your friend link" onClose={() => setLink(null)}>
          <div className="space-y-3 px-5 pb-3">
            <p className="truncate rounded-xl border border-dashed border-[#33506a] px-4 py-3.5 font-mono text-sm text-[#7cc4f5]">
              {link}
            </p>
            <p className="text-[13px] text-muted">{FRIENDS_SEE}.</p>
            <button
              type="button"
              onClick={() => share(friendMessage(link))}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98]"
            >
              <Share size={18} />
              Share link
            </button>
            <button
              type="button"
              onClick={() => copy(friendMessage(link))}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-surface-2 text-[15px] font-semibold transition active:scale-[0.98]"
            >
              <Copy size={17} />
              Copy link
            </button>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
