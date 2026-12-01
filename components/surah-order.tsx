"use client";

import { useRef, useSyncExternalStore } from "react";
import { SURAH_ORDER_KEY } from "@/lib/surah-order";

/**
 * The flip at the right of Search's "Surahs": 1 → 114 or 114 → 1 (the owner's
 * pick from numbered mock-ups, Nov 30 2026 — "1 but u gotta make the
 * transition hella seamless"). Turned round is how Juz 'Amma is learnt, from
 * An-Nas upward, so the phone remembers it.
 *
 * The order lives on <html data-surah-order>, not in React: the root layout's
 * first-paint script sets it from localStorage before anything is drawn, so a
 * phone that keeps 114 first never paints 1 first and jumps (a cached shell
 * from the service worker included). The tiles stay where the server put
 * them; CSS `order` lays them out the other way (see .surah-grid in
 * globals.css), so a flip remounts nothing and refetches nothing.
 */

type Order = "asc" | "desc";

const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const read = (): Order => (document.documentElement.dataset.surahOrder === "desc" ? "desc" : "asc");

// The sheets' curve (CLAUDE.md: one curve for motion in this app).
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
// Only the words move; the tiles' boxes stand where they were (the 114 → 1
// order pairs the same two surahs on each row, swapped), so nothing blinks.
// They roll like the label beside them: each tile's old words lift out in
// OUT_MS and its new words rise in from IN_DELAY_MS, a row at a time from
// the top, old and new on the same row's clock. Stepped frame by frame in
// WebKit: overlapping them (140ms out, new words from 40ms) wrote "An-Nas"
// over "Al-Fatihah" for a tenth of a second, which read as a smudge, not a
// change; a box empty for a frame or two reads as the roll it is.
const OUT_MS = 100;
const IN_DELAY_MS = 80;
const IN_MS = 280;
const ROW_STAGGER_MS = 24;
const LIFT_PX = 10;

/** Tiles any part of which is on screen: only those are worth animating. */
function onScreen(list: HTMLElement): HTMLElement[] {
  const h = window.innerHeight;
  return [...list.children].filter((el): el is HTMLElement => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < h;
  });
}

function setOrder(next: Order) {
  document.documentElement.dataset.surahOrder = next;
  try {
    localStorage.setItem(SURAH_ORDER_KEY, next);
  } catch {
    // Private mode: it still turns round, it just isn't remembered.
  }
  listeners.forEach((fn) => fn());
}

export default function SurahOrderFlip() {
  const order = useSyncExternalStore(subscribe, read, () => "asc" as Order);
  const running = useRef<{ animations: Animation[]; ghosts: HTMLElement[] }>({ animations: [], ghosts: [] });

  function flip(button: HTMLButtonElement) {
    const next: Order = read() === "desc" ? "asc" : "desc";
    const list = button.closest("section")?.querySelector<HTMLElement>(".surah-grid");
    // A second tap mid-flip lands where it says at once.
    running.current.animations.forEach((a) => a.cancel());
    running.current.ghosts.forEach((g) => g.remove());
    running.current = { animations: [], ghosts: [] };
    if (!list || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOrder(next);
      return;
    }
    // A crossfade, not out-then-in: the first build faded the old tiles out
    // and the new ones in after, and the Simulator recording showed one
    // frame with no tiles at all between them, and the label rolling only
    // after the grid had changed. So the tiles on screen are copied where
    // they stand, the order turns at once (the label and arrows with it,
    // on the same tap), and the copies' words fade off as the new words rise.
    const ghosts = onScreen(list).map((el) => {
      const r = el.getBoundingClientRect();
      const ghost = el.cloneNode(true) as HTMLElement;
      ghost.setAttribute("aria-hidden", "true");
      ghost.removeAttribute("style");
      // The box stays the live tile's; the copy is only its words.
      const card = ghost.querySelector<HTMLElement>("a");
      if (card) card.style.background = "transparent";
      Object.assign(ghost.style, {
        position: "fixed",
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
        margin: "0",
        listStyle: "none",
        pointerEvents: "none",
        zIndex: "1",
      });
      return ghost;
    });
    ghosts.forEach((g) => document.body.appendChild(g));
    setOrder(next);
    const tiles = onScreen(list);
    // Rows by where they stand on screen: DOM order is no longer the order
    // seen, and a tile with a count line is taller than one without.
    const rows = [...new Set(tiles.map((el) => Math.round(el.getBoundingClientRect().top)))].sort((x, y) => x - y);
    const rowOf = (el: Element) => Math.max(0, rows.indexOf(Math.round(el.getBoundingClientRect().top)));
    const ins = tiles.flatMap((el) => {
      const delay = IN_DELAY_MS + rowOf(el) * ROW_STAGGER_MS;
      return [...el.querySelectorAll<HTMLElement>("a > span")].map((words) =>
        words.animate(
          [
            { opacity: 0, transform: `translateY(${LIFT_PX}px)` },
            { opacity: 1, transform: "none" },
          ],
          { duration: IN_MS, delay, easing: EASE, fill: "backwards" },
        ),
      );
    });
    const outs = ghosts.map((g) =>
      g.animate([{ opacity: 1 }, { opacity: 0, transform: `translateY(-${LIFT_PX}px)` }], {
        duration: OUT_MS,
        delay: rowOf(g) * ROW_STAGGER_MS,
        easing: "ease-in",
        fill: "forwards",
      }),
    );
    running.current = { animations: [...ins, ...outs], ghosts };
    Promise.all(outs.map((a) => a.finished))
      .then(() => ghosts.forEach((g) => g.remove()))
      // Cancelled by a second tap, which has already removed them.
      .catch(() => {});
  }

  return (
    <button
      type="button"
      data-spring
      onClick={(e) => flip(e.currentTarget)}
      aria-label={order === "desc" ? "Surahs from 114 to 1" : "Surahs from 1 to 114"}
      // Padded out to a 48px target like Reciters' See all beside it.
      className="surah-flip -my-3 -mr-2 flex min-h-12 shrink-0 items-center gap-1.5 px-2 text-sm text-muted tabular-nums"
    >
      <span aria-hidden className="surah-flip-label">
        <span className="surah-flip-asc">1 → 114</span>
        <span className="surah-flip-desc">114 → 1</span>
      </span>
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="surah-flip-arrows h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" />
      </svg>
    </button>
  );
}
