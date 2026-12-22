"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * The passage being repeated, marked on the text itself (the owner's pick 1,
 * "On the page", Dec 22 2026): one soft green block behind its ayat, with an
 * outline and a dot at either end while it is being chosen.
 *
 * Measured off the rows, not drawn as part of them, so stretching it is one
 * movement of one block. The rows change size under it (English, the text
 * size, the font arriving), and there it is placed at once, never glided.
 */
export type Span = { from: number; to: number };

const row = (list: HTMLElement, ayah: number) => list.querySelector<HTMLElement>(`li[data-ayah="${ayah}"]`);

function useSpan(listRef: RefObject<HTMLElement | null>, layerRef: RefObject<HTMLElement | null>, span: Span | null, show: boolean) {
  const at = useRef<{ span: Span | null; shown: boolean }>({ span: null, shown: false });
  const place = (glide: boolean) => {
    const el = layerRef.current;
    const list = listRef.current;
    const s = at.current.span;
    if (!el || !list || !s) return;
    const first = row(list, s.from);
    const last = row(list, s.to);
    if (!first || !last) return;
    if (!glide) el.style.transitionProperty = "opacity, visibility";
    el.style.top = `${first.offsetTop + 4}px`;
    el.style.height = `${last.offsetTop + last.offsetHeight - first.offsetTop - 8}px`;
    if (!glide) {
      void el.offsetHeight;
      el.style.transitionProperty = "";
    }
  };
  const from = span?.from;
  const to = span?.to;
  useLayoutEffect(() => {
    // Hidden, it fades where it stood.
    if (from === undefined || to === undefined) return;
    const glide = at.current.shown && show;
    at.current = { span: { from, to }, shown: show };
    place(glide);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `place` reads refs only
  }, [from, to, show]);
  useEffect(() => {
    const rows = listRef.current?.querySelector("ul");
    if (!rows) return;
    let first = true;
    const watch = new ResizeObserver(() => {
      if (!first) place(false);
      first = false;
    });
    watch.observe(rows);
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once; `place` reads refs only
  }, [listRef]);
}

// The fade is slower than the stretch: at 200ms on the sheets' curve, two
// frames lost as the sheet leaves took half of it and the dots cut out
// (test:motion). Opacity first, so `place` can keep just the first two.
const LAYER =
  "absolute -inset-x-1.5 transition-[opacity,visibility,top,height] [transition-duration:320ms,320ms,200ms,200ms] [transition-timing-function:ease-out,ease-out,cubic-bezier(0.32,0.72,0,1),cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none";

/** Drawn before the ayat, so the text is over it (see the word patch's note on iOS). */
export function PassageBox({ listRef, span, show, choosing }: { listRef: RefObject<HTMLElement | null>; span: Span | null; show: boolean; choosing: boolean }) {
  const ref = useRef<HTMLLIElement>(null);
  useSpan(listRef, ref, span, show);
  return (
    <li
      ref={ref}
      aria-hidden
      role="presentation"
      data-passage={show && span ? `${span.from}-${span.to}` : undefined}
      className={`pointer-events-none z-0 rounded-[20px] bg-accent/7 ${LAYER} ${show ? "" : "opacity-0"}`}
    >
      <span className={`absolute inset-0 rounded-[20px] ring-[1.5px] ring-accent/35 transition-opacity duration-200 ring-inset ${choosing ? "" : "opacity-0"}`} />
    </li>
  );
}

/** Close enough to the list's edge to scroll it, and by how much a frame at most. */
const EDGE_PX = 64;
const EDGE_STEP_PX = 9;
const SLOP_PX = 6;

/**
 * The two dots, over the text. Dragged like the ends of selected text: an
 * ayah joins as the finger passes its middle. A touch that doesn't travel is
 * a tap on the ayah under it, since a dot's 44px reach lies over the text.
 */
export function PassageEnds({
  listRef,
  span,
  show,
  name,
  onMove,
  onDone,
  onTap,
}: {
  listRef: RefObject<HTMLElement | null>;
  span: Span | null;
  show: boolean;
  name: (ayah: number) => string;
  onMove: (span: Span) => void;
  /** Let go, or a key pressed: `span` is where it was left. */
  onDone: (span: Span) => void;
  onTap: (ayah: number) => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useSpan(listRef, ref, span, show);
  const drag = useRef<{ edge: keyof Span; y: number; startY: number; moved: boolean; span: Span; raf: number } | null>(null);
  useEffect(() => () => cancelAnimationFrame(drag.current?.raf ?? 0), []);

  const rows = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>("li[data-ayah]") ?? []);
  const middle = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return r.top + r.height / 2;
  };
  const reach = () => {
    const d = drag.current;
    if (!d) return;
    const all = rows();
    const el = d.edge === "to" ? all.findLast((r) => middle(r) < d.y) : all.find((r) => middle(r) > d.y);
    const n = Number(el?.dataset.ayah ?? (d.edge === "to" ? d.span.from : d.span.to));
    const next = d.edge === "to" ? { from: d.span.from, to: Math.max(n, d.span.from) } : { from: Math.min(n, d.span.to), to: d.span.to };
    if (next.from === d.span.from && next.to === d.span.to) return;
    d.span = next;
    onMove(next);
  };
  // Held near the top or bottom, the text comes to the finger.
  const tick = () => {
    const d = drag.current;
    const list = listRef.current;
    if (!d || !list) return;
    d.raf = requestAnimationFrame(tick);
    if (!d.moved) return;
    const v = list.getBoundingClientRect();
    // The Repeat sheet stands over the foot of the list.
    const sheet = document.querySelector<HTMLElement>("[data-clear-sheet]")?.getBoundingClientRect().top ?? v.bottom;
    const foot = Math.min(v.bottom, sheet);
    // Only on the way there: a dot picked up near the edge and drawn back from
    // it slid the text out from under the finger.
    const over =
      d.y > foot - EDGE_PX && d.y > d.startY ? d.y - (foot - EDGE_PX)
      : d.y < v.top + EDGE_PX && d.y < d.startY ? d.y - (v.top + EDGE_PX)
      : 0;
    if (over === 0) return;
    list.scrollTop += Math.max(-1, Math.min(1, over / EDGE_PX)) * EDGE_STEP_PX;
    reach();
  };
  const end = (e: React.PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    drag.current = null;
    if (d.moved) return onDone(d.span);
    if (cancelled) return;
    const under = rows().find((r) => {
      const b = r.getBoundingClientRect();
      return e.clientY >= b.top && e.clientY < b.bottom;
    });
    if (under) onTap(Number(under.dataset.ayah));
  };
  const step = (edge: keyof Span, by: number) => {
    const all = rows().map((r) => Number(r.dataset.ayah));
    if (!span) return;
    const n = all[all.indexOf(span[edge]) + by];
    if (n === undefined) return;
    const next = { ...span, [edge]: n };
    if (next.from <= next.to) onDone(next);
  };

  return (
    <li ref={ref} role="presentation" className={`pointer-events-none z-10 ${LAYER} ${show ? "" : "invisible opacity-0"}`}>
      {(["from", "to"] as const).map((edge) => (
        <button
          key={edge}
          type="button"
          role="slider"
          data-edge={edge}
          tabIndex={show ? 0 : -1}
          aria-orientation="vertical"
          aria-label={edge === "from" ? "First ayah" : "Last ayah"}
          aria-valuenow={span?.[edge] ?? 0}
          aria-valuetext={span ? name(span[edge]) : undefined}
          onKeyDown={(e) => {
            const by = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            step(edge, by);
          }}
          onPointerDown={(e) => {
            if (drag.current || !span) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { edge, y: e.clientY, startY: e.clientY, moved: false, span, raf: requestAnimationFrame(tick) };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.edge !== edge) return;
            d.y = e.clientY;
            if (!d.moved && Math.abs(d.y - d.startY) < SLOP_PX) return;
            d.moved = true;
            reach();
          }}
          onPointerUp={(e) => end(e, false)}
          onPointerCancel={(e) => end(e, true)}
          className={`absolute flex h-11 w-11 touch-none items-center justify-center ${show ? "pointer-events-auto" : ""} ${
            edge === "from" ? "-top-[21px] right-5" : "-bottom-[21px] left-5"
          }`}
        >
          <span className="h-3.5 w-3.5 rounded-full bg-accent" />
        </button>
      ))}
    </li>
  );
}
