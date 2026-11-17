"use client";

import { useRef, useState } from "react";

/**
 * Drag-by-handle reordering for a vertical list, shared by the queue and
 * playlists so the two drag the same way.
 *
 * The dragged row follows the finger and the rows it passes step aside, so
 * where it will land is visible before letting go; the move itself is made
 * once, on release, as `onMove(fromIndex, toIndex)`. Rows are assumed to be
 * one height — the dragged row's, measured as the drag starts.
 */
export function useDragReorder(
  count: number,
  onMove: (from: number, to: number) => void,
) {
  const [drag, setDrag] = useState<{ from: number; dy: number; h: number } | null>(null);
  const startY = useRef(0);

  const target = drag
    ? Math.min(Math.max(drag.from + Math.round(drag.dy / drag.h), 0), count - 1)
    : -1;

  function offsetFor(i: number): number {
    if (!drag || i === drag.from) return 0;
    if (drag.from < i && i <= target) return -drag.h;
    if (target <= i && i < drag.from) return drag.h;
    return 0;
  }

  /** For the row's own element: where it is drawn while a drag is going. */
  function rowStyle(i: number): React.CSSProperties {
    const offset = drag?.from === i ? drag.dy : offsetFor(i);
    return {
      transform: offset ? `translateY(${offset}px)` : undefined,
      transition: drag?.from === i || !drag ? undefined : "transform 150ms ease-out",
    };
  }

  /** Spread onto the handle. The row is found as the handle's closest `li`. */
  function handleProps(i: number) {
    return {
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        e.stopPropagation();
        capture(e);
        startY.current = e.clientY;
        const row = e.currentTarget.closest("li");
        setDrag({ from: i, dy: 0, h: row?.getBoundingClientRect().height ?? 64 });
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (!drag) return;
        setDrag({ ...drag, dy: e.clientY - startY.current });
      },
      onPointerUp: () => {
        if (drag && target !== drag.from) onMove(drag.from, target);
        setDrag(null);
      },
      onPointerCancel: () => setDrag(null),
    };
  }

  return { dragging: drag?.from ?? -1, rowStyle, handleProps };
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
