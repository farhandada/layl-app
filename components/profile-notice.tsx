"use client";

import { useEffect, useRef, useState } from "react";
import { Mic2, Moon, Repeat } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import Switch from "@/components/switch";

/** After Home has settled, and only if nothing else is up (components/circle-news.tsx). */
const AFTER_MS = 900;

/**
 * Told once what friends now see, with the switch to turn it off (the
 * owner's pick, Dec 21 2026: "one-time sheet, then on"). For someone who was
 * already in a circle when friends' profiles arrived: they joined when
 * circle-mates saw only the day's minutes. **Their profile stays shut until
 * this has been shown** (lib/friends.ts, `profileNoticeAt`), so nobody is
 * seen before being told; closing it any way is having seen it.
 */
export default function ProfileNotice() {
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState(true);
  const closeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (location.hash || document.querySelector('[role="dialog"]')) return;
      setOpen(true);
    }, AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  function closed() {
    setOpen(false);
    fetch("/api/friends/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ seen: true, show }),
      keepalive: true,
    }).catch(() => {});
  }

  if (!open) return null;
  return (
    <BottomSheet title="Friends can open your profile" header={<span />} closeRef={closeRef} onClose={closed}>
      <div className="px-5 pb-3">
        <h2 className="mt-2 text-[24px] leading-tight font-extrabold tracking-[-0.03em]">Friends can open your profile</h2>
        <p className="mt-1.5 text-sm text-muted">Your circles and anyone you add</p>
        <p className="mx-1 mt-5 mb-2 text-[13px] text-muted">They see</p>
        <ul className="overflow-hidden rounded-2xl bg-surface-2 [&>*+*]:border-t [&>*+*]:border-border/70">
          {(
            [
              [Moon, "Streak and best streak"],
              [Mic2, "Most listened reciters"],
              [Repeat, "On repeat"],
            ] as const
          ).map(([Icon, label]) => (
            <li key={label} className="flex min-h-[52px] items-center gap-3 px-3.5">
              <Icon aria-hidden size={22} strokeWidth={1.8} className="shrink-0 text-muted" />
              <span className="text-base">{label}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3.5 flex min-h-[56px] items-center rounded-2xl bg-surface-2 pr-1 pl-4">
          <span className="flex-1 text-base">Show my profile</span>
          <Switch on={show} label="Show my profile" onChange={setShow} />
        </div>
        <button
          type="button"
          onClick={() => closeRef.current?.()}
          className="mt-4 flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-text/10 text-base font-semibold transition active:scale-[0.98]"
        >
          Done
        </button>
      </div>
    </BottomSheet>
  );
}
