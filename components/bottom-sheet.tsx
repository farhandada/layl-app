"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useSwipeToClose } from "@/components/use-swipe-to-close";
import { lockScroll } from "@/lib/scroll-lock";
import type { UsageEvent } from "@/lib/usage-events";
import { countUsage } from "@/lib/usage-client";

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
/** The sheet's rise when it comes with the keyboard; `sheet-rise`'s length. */
const KEYBOARD_RISE_MS = 480;

const noSubscribe = () => () => {};

export default function BottomSheet({
  title,
  header,
  onClose,
  busy = false,
  closeRef,
  usage,
  clear = false,
  children,
}: {
  /** Read out to assistive tech, and shown as a heading when given. */
  title: string;
  /**
   * Drawn in place of the small grey title, for a sheet that is a list in
   * its own right and wants a real heading (On repeat: its name, how much is
   * in it, Play and Shuffle). `title` is still what is read out.
   */
  header?: React.ReactNode;
  onClose: () => void;
  /**
   * Saving: the sheet stays put — the dim, Escape and the handle do
   * nothing and it can't be dragged. Said here, not by an `onClose` that
   * refuses: the sheet slides away first and asks after, so one that
   * refused was left open off the screen, the page under it locked and
   * its error shown to no one (bug dive, Dec 1 2026).
   */
  busy?: boolean;
  /**
   * Filled with the sheet's own way out, for a sheet that closes by what was
   * done in it rather than by a drag: it slides away and then calls
   * `onClose`, where taking it off the page would have it vanish in a frame
   * (the Add tab's file sheet, Dec 8 2026).
   */
  closeRef?: React.RefObject<(() => void) | null>;
  /** Counted once as it opens, for everyone at once (lib/usage-events.ts). */
  usage?: UsageEvent;
  /**
   * The page above stays bright and takes touches, for a sheet about what is
   * tapped there (Repeat, in Follow along). Closed by its handle, a drag
   * down, Escape or what is chosen in it: a tap on the page is the page's.
   */
  clear?: boolean;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (usage) countUsage(usage);
  }, [usage]);
  // It used to appear and vanish in a single frame, and the grab handle
  // promised a drag that did nothing (Nov 2026). Now it rises, follows a
  // finger down, and slides away — the same hook the player's sheet uses —
  // with the dark behind it thinning in step (use-swipe-to-close.ts).
  const scroller = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const { ref, dismiss } = useSwipeToClose({ enabled: !busy, onClose, scroller, handle, stretch: true });
  const close = useCallback(() => {
    if (busy) return;
    // The keyboard leaves with the sheet, not after it: its field lets go
    // now, which starts the keyboard down and the sheet's lift with it, and
    // the two go together.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && ref.current?.contains(focused)) focused.blur();
    dismiss();
  }, [busy, dismiss, ref]);

  useEffect(() => {
    if (!closeRef) return;
    closeRef.current = dismiss;
    return () => {
      closeRef.current = null;
    };
  }, [closeRef, dismiss]);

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

  // A sheet that opens with a field rises with the keyboard, as one movement
  // (the owner's ask, Nov 30 2026: "as smooth as Spotify"). The catch is the
  // field. iOS reads where a focused field is *after* the script that focused
  // it has finished, and one below where the keys will stand gets the whole
  // page scrolled to show it: on a test page in the Simulator, a field moved
  // under the keyboard straight after `focus()` scrolled the page 370pt, the
  // same as one moved there before; left alone, 45pt. So the sheet cannot
  // carry its field up from under the screen.
  //
  // The field therefore never moves. The sheet slides its whole way while the
  // field is slid the opposite way by the same amount on the same clock, which
  // leaves it exactly where it will end up, unseen; a copy of it rides up in
  // its place in the sheet, and is taken away as the real one shows. A layout
  // effect: after the field's own `autoFocus`, before anything is painted.
  useLayoutEffect(() => {
    const sheet = ref.current;
    const field = document.activeElement;
    if (!sheet || !(field instanceof HTMLElement) || !sheet.contains(field)) return;
    // Set by keyboard-watch.tsx as the field took focus by itself: the sheet
    // is already lifted to where the keyboard will be.
    if (!document.documentElement.hasAttribute("data-keyboard-coming")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // In place of `sheet-rise`, which knows nothing of the lift.
    sheet.style.animation = "none";
    const at = sheet.getBoundingClientRect();
    const from = field.getBoundingClientRect();
    const travel = Math.max(0, window.innerHeight - at.top);

    const copy = field.cloneNode(false) as HTMLElement;
    for (const name of ["id", "name", "autofocus", "aria-label"]) copy.removeAttribute(name);
    copy.setAttribute("aria-hidden", "true");
    copy.tabIndex = -1;
    if (copy instanceof HTMLInputElement && field instanceof HTMLInputElement) copy.value = field.value;
    Object.assign(copy.style, {
      position: "absolute",
      left: `${from.left - at.left}px`,
      top: `${from.top - at.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
      margin: "0",
      pointerEvents: "none",
      // The focused look it is standing in for.
      borderColor: getComputedStyle(field).borderColor,
    });
    sheet.appendChild(copy);

    const timing = { duration: KEYBOARD_RISE_MS, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
    const rise = sheet.animate(
      [{ transform: `translateY(${travel}px)` }, { transform: "translateY(0)" }],
      timing,
    );
    const hold = field.animate(
      [
        { transform: `translateY(${-travel}px)`, opacity: 0 },
        { transform: "translateY(0)", opacity: 0 },
      ],
      timing,
    );
    const done = () => copy.remove();
    rise.finished.then(done, done);
    return () => {
      rise.cancel();
      hold.cancel();
      copy.remove();
    };
  }, [ref]);

  // Drawn at the top of the page, not where it was opened. A sheet opened
  // from inside a positioned layer with a z-index is held in that layer: the
  // reciter page's camera sits in a `relative z-10` row, and its sheet (z-70)
  // came up under the tab bar (z-40) with Replace photo half covered and
  // Remove photo not on the screen (iPhone 17 Simulator, Nov 30 2026). The
  // queue, review and feedback sheets were already drawn this way. A sheet
  // that is open as the page hydrates stays where it is: there is no body to
  // draw into on the server, and a sheet opened by a tap is never that one.
  const onClient = useSyncExternalStore(noSubscribe, () => true, () => false);

  const sheet = (
    <div
      // Padded up by the keyboard's height while it is raised
      // (components/keyboard-watch.tsx sets --keyboard-inset), so a sheet
      // with a field in it stands on the keyboard instead of behind it.
      className={`fixed inset-0 z-[70] flex items-end justify-center pb-[var(--keyboard-inset,0px)] transition-[padding] duration-[var(--keyboard-inset-ms,200ms)] ease-[cubic-bezier(0.32,0.72,0,1)] ${
        clear ? "pointer-events-none" : "sm:items-center sm:p-6"
      }`}
      onClick={clear ? undefined : close}
      role="presentation"
    >
      {/* The dark behind the sheet, a layer of its own so it can come and go
          without taking the sheet's own opacity with it. */}
      {!clear && <div data-sheet-dim aria-hidden="true" className="sheet-dim-in absolute inset-0 bg-black/65" />}
      <div
        ref={ref}
        onClick={(e) => e.stopPropagation()}
        data-clear-sheet={clear ? "" : undefined}
        role="dialog"
        aria-modal={clear ? undefined : "true"}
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
        className="sheet-rise pointer-events-auto relative w-full rounded-t-2xl border-t border-border bg-surface pb-safe [html[data-keyboard]_&]:pb-0 max-sm:after:pointer-events-none max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:top-full max-sm:after:h-[100vh] max-sm:after:bg-surface sm:max-w-md sm:rounded-2xl sm:border"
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
          {header ?? <h2 className="px-5 pt-1 pb-2 text-sm font-medium text-muted">{title}</h2>}

          <div className="pb-2">{children}</div>
        </div>
      </div>
    </div>
  );
  return onClient ? createPortal(sheet, document.body) : sheet;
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
  usage,
  onClick,
}: {
  icon?: React.ReactNode;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  trailing?: React.ReactNode;
  /** Counted on each tap, for everyone at once (lib/usage-events.ts). */
  usage?: UsageEvent;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-usage={usage}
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
