"use client";

import { useRef, useState } from "react";

/**
 * A row that slides sideways under the thumb to reveal one action — swipe
 * right on a recitation to add it to the queue, swipe left in the queue to
 * take one out, as Spotify does both.
 *
 * Pointer events with `touch-action: pan-y`, so the browser keeps vertical
 * scrolling and hands over only what moves sideways. A touch becomes a swipe
 * once it has travelled `DECIDE_PX` and more across than down; until then it
 * is still a tap or a scroll, and after it the row's own buttons are kept from
 * firing on the lift — otherwise every swipe that ended over the play button
 * started a recitation too.
 */
const DECIDE_PX = 10;
/** Far enough that a sideways flick while scrolling doesn't commit. */
const COMMIT_PX = 84;
/** Past this the row stops following and only stretches, so it reads as "that's enough". */
const MAX_PX = 140;

export default function SwipeRow({
  direction,
  action,
  tone,
  onCommit,
  removeOnCommit = false,
  className = "",
  frameClassName = "rounded-lg",
  children,
}: {
  /** Which way the row moves to reveal the action. */
  direction: "left" | "right";
  /** Icon and a word or two, drawn in the space the row leaves behind. */
  action: React.ReactNode;
  /** Colour behind the action: green for adding, red for taking away. */
  tone: "add" | "remove";
  onCommit: () => void;
  /** Slide the row away before calling onCommit, for a row that is about to go. */
  removeOnCommit?: boolean;
  className?: string;
  /** The corners of the row and of the action behind it; a row inside a card takes the card's. */
  frameClassName?: string;
  children: React.ReactNode;
}) {
  const [dx, setDx] = useState(0);
  const [settling, setSettling] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiping = useRef(false);
  const swallowClick = useRef(false);
  const sign = direction === "right" ? 1 : -1;

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Sheets opened from this row (its menu, Edit, Trim, Review) render
    // inside it or bubble through it as React children, so a sideways drag
    // in one of them used to swipe the row underneath and queue the track.
    // Only a dialog *inside* the row, though: the queue is itself a dialog,
    // and asking for any dialog above the touch made every queue row refuse
    // to swipe, so "swipe left to remove" did nothing at all (found in the
    // Simulator, Nov 22 2026).
    const target = e.target as Element;
    const dialog = target.closest('[role="dialog"]');
    if (!e.currentTarget.contains(target) || (dialog && e.currentTarget.contains(dialog))) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    swiping.current = false;
    swallowClick.current = false;
    setSettling(false);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (!swiping.current) {
      if (Math.abs(mx) < DECIDE_PX && Math.abs(my) < DECIDE_PX) return;
      // Down, or the other way: a scroll, or nothing this row does.
      if (Math.abs(my) >= Math.abs(mx) || Math.sign(mx) !== sign) {
        start.current = null;
        return;
      }
      swiping.current = true;
      swallowClick.current = true;
      capture(e);
    }
    const along = Math.max(0, mx * sign);
    const eased = along > MAX_PX ? MAX_PX + (along - MAX_PX) * 0.25 : along;
    setDx(eased * sign);
  }

  function finish() {
    const s = start.current;
    start.current = null;
    if (!s || !swiping.current) return;
    swiping.current = false;
    setSettling(true);
    if (Math.abs(dx) >= COMMIT_PX) {
      if (removeOnCommit) {
        setDx(sign * window.innerWidth);
        window.setTimeout(() => {
          onCommit();
          // If the row is still here (the removal was refused — the queue
          // moved on during the slide), bring it back instead of leaving it
          // off-screen. Unmounted rows ignore this.
          setSettling(true);
          setDx(0);
        }, 180);
        return;
      }
      onCommit();
    }
    setDx(0);
  }

  return (
    <div className={`relative overflow-hidden ${frameClassName}`}>
      <div
        aria-hidden
        className={`absolute inset-0 flex items-center px-6 text-xs font-semibold ${
          direction === "right" ? "justify-start" : "justify-end"
        } ${tone === "add" ? "bg-accent text-black" : "bg-red-500 text-white"}`}
        style={{ opacity: dx === 0 ? 0 : 1 }}
      >
        <span
          className="flex flex-col items-center gap-1 transition-transform"
          style={{ transform: `scale(${Math.abs(dx) >= COMMIT_PX ? 1.1 : 1})` }}
        >
          {action}
        </span>
      </div>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onClickCapture={(e) => {
          if (swallowClick.current) {
            e.preventDefault();
            e.stopPropagation();
            swallowClick.current = false;
          }
        }}
        // An opaque layer under the row's own background, which is often
        // see-through (the playing row's tint): without it the action's colour
        // shows through the row being dragged. The page's colour, unless
        // the list sits on something else and says so (`--swipe-row-bg`: a
        // list inside a sheet, where page-coloured rows read as dark bands).
        className="relative touch-pan-y bg-[var(--swipe-row-bg,var(--color-bg))]"
        style={{
          transform: dx ? `translateX(${dx}px)` : undefined,
          transition: settling ? "transform 180ms ease-out" : undefined,
        }}
      >
        <div className={className}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Keeps the pointer's moves coming here once the finger leaves the element.
 * Throws for a pointer the browser no longer counts as down, which a fast
 * lift can be; losing capture then is harmless, losing the gesture is not.
 */
function capture(e: React.PointerEvent<Element>) {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    /* the move handlers still run while the finger is over the element */
  }
}
