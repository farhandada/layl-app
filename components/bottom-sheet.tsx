"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSwipeToClose } from "@/components/use-swipe-to-close";
import { lockScroll } from "@/lib/scroll-lock";

/**
 * A sheet that slides up from the bottom edge.
 *
 * This app is used almost entirely on a phone, where a menu anchored to a row
 * ends up as a cramped panel somewhere near the top of the screen — far from
 * the thumb and too small to hit. A sheet puts its actions at the bottom where
 * the hand already is, and gives every row space to be a real target.
 *
 * On a wide screen it centres instead, so it doesn't look stranded.
 */
export default function BottomSheet({
  title,
  onClose,
  children,
}: {
  /** Read out to assistive tech, and shown as a heading when given. */
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  // It used to appear and vanish in a single frame, and the grab handle
  // promised a drag that did nothing (Nov 2026). Now it rises, follows a
  // finger down, and slides away — the same hook the player's sheet uses —
  // with the backdrop fading in step.
  const [leaving, setLeaving] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const { ref, dismiss } = useSwipeToClose({ enabled: true, onClose, scroller, handle });
  const close = useCallback(() => {
    // The keyboard leaves with the sheet, not after it: its field lets go
    // now, which starts the keyboard down and the sheet's lift with it, and
    // the two go together.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && ref.current?.contains(focused)) focused.blur();
    setLeaving(true);
    dismiss();
  }, [dismiss, ref]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  // The page behind holds still, a focused field included (lib/scroll-lock.ts).
  // Its own effect, so it is taken once per opening and not again whenever
  // `close` changes.
  useEffect(() => lockScroll(), []);

  return (
    <div
      // Padded up by the keyboard's height while it is raised
      // (components/keyboard-watch.tsx sets --keyboard-inset), so a sheet
      // with a field in it stands on the keyboard instead of behind it.
      className={`fixed inset-0 z-[70] flex items-end justify-center pb-[var(--keyboard-inset,0px)] transition-[padding] duration-[var(--keyboard-inset-ms,200ms)] sm:items-center sm:p-6 ${
        leaving ? "sheet-backdrop-out" : "sheet-backdrop-in"
      } bg-black/65`}
      onClick={close}
      role="presentation"
    >
      <div
        ref={ref}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        // Two things for the keyboard, both seen on the owner's iPhone (Nov 24
        // 2026, "New circle"). The home-bar padding goes while it is up: the
        // keyboard covers the home bar, and the padding stood as an empty
        // band under Cancel. And the sheet's colour carries on below its own
        // edge (`after:`): the inset lands a few points short of iOS's
        // floating ⌃ ⌄ ✓ bar, which is glass with open corners, so Home
        // showed through between the sheet and the keyboard. Below the
        // screen's edge when there is no keyboard; phones only, since on a
        // wider screen the sheet is centred and it would hang under it.
        className="sheet-rise relative w-full rounded-t-2xl border-t border-border bg-surface pb-safe [html[data-keyboard]_&]:pb-0 max-sm:after:pointer-events-none max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:top-full max-sm:after:h-[100vh] max-sm:after:bg-surface sm:max-w-md sm:rounded-2xl sm:border"
      >
        {/* The grab handle is the universal "this drags down to dismiss" mark,
            and doubles as somewhere to tap to close. */}
        <button
          ref={handle}
          type="button"
          onClick={close}
          aria-label="Close"
          // 44px to the thumb and 24 to the layout: the extra hangs over the
          // sheet's own title, which takes no taps. As 24px it was the
          // smallest target in every sheet in the app.
          className="relative z-10 -mb-5 flex w-full justify-center pt-3 pb-7"
        >
          <span className="h-1 w-9 rounded-full bg-border" />
        </button>

        {/* No taller than what is left above the keyboard, or its top goes
            off the screen instead of its bottom. */}
        <div
          ref={scroller}
          className="max-h-[min(80dvh,calc(100dvh-var(--keyboard-inset,0px)-5rem))] overflow-y-auto overscroll-contain"
        >
          <h2 className="px-5 pt-1 pb-2 text-sm font-medium text-muted">{title}</h2>

          <div className="pb-2">{children}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * One action in a sheet.
 *
 * Fixed at a 48px minimum height — the size a thumb can hit reliably, and the
 * thing the old dropdown got wrong.
 */
export function SheetRow({
  icon,
  label,
  hint,
  danger,
  disabled,
  trailing,
  onClick,
}: {
  icon?: React.ReactNode;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  trailing?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-12 w-full items-center gap-3 px-5 py-3 text-left transition active:bg-surface-2 disabled:opacity-40 ${
        danger ? "text-red-400" : ""
      }`}
    >
      {icon && <span className="shrink-0 text-muted">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px]">{label}</span>
        {hint && <span className="block truncate text-xs text-muted">{hint}</span>}
      </span>
      {trailing && <span className="shrink-0">{trailing}</span>}
    </button>
  );
}
