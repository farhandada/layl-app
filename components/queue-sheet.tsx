"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, GripVertical, Repeat, Repeat1, Shuffle, Trash2 } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import ReciterAvatar from "@/components/reciter-avatar";
import SurahArabic from "@/components/surah-arabic";
import SwipeRow from "@/components/swipe-row";
import { queuedCount, queueSource, type QueueEntry } from "@/lib/play-queue";
import { formatTime, trackDisplayTitle } from "@/lib/types";

/**
 * The queue, on a screen of its own behind the player's queue button, laid
 * out the way Spotify's is: Now playing, then **Next in queue** — what you
 * added, which plays first and is all "Clear queue" empties — then **Next
 * from** whoever the rest of the list belongs to. Swipe a row left to take it
 * out; hold its handle to move it within its section.
 *
 * Until Nov 2026 the queue was a list under the player's controls ("Queue · 1
 * of 114"), then a plain sheet; neither could be added to, reordered or
 * trimmed, so it was something to look at rather than to use.
 */
export default function QueueSheet({ onClose }: { onClose: () => void }) {
  const {
    queue,
    index,
    isPlaying,
    shuffle,
    repeat,
    playAt,
    toggleShuffle,
    cycleRepeat,
    removeQueueAt,
    moveInQueue,
    clearAddedToQueue,
  } = usePlayer();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const now = queue[index];
  const added = queuedCount(queue, index);
  const addedStart = index + 1;
  const restStart = index + 1 + added;
  const source = queueSource(queue);

  const section = (from: number, to: number) =>
    queue.slice(from, to).map((entry, i) => ({ entry, position: from + i }));

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Queue"
      className="sheet-rise fixed inset-0 z-[60] flex flex-col bg-bg pt-safe"
    >
      <header className="flex items-center gap-2 px-4 py-3">
        <button
          onClick={onClose}
          aria-label="Close queue"
          className="-ml-1 flex h-12 w-12 items-center justify-center rounded-full text-muted transition hover:text-text"
        >
          <ChevronDown size={22} />
        </button>
        <h2 className="flex-1 text-center text-sm font-semibold">Queue</h2>
        <span aria-hidden className="h-12 w-12" />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {now && (
          <>
            <h3 className="mt-1 mb-1 text-base font-bold">Now playing</h3>
            <Row entry={now} current playing={isPlaying} onClick={() => playAt(index)} />
          </>
        )}

        {added > 0 && (
          <>
            <div className="mt-6 mb-1 flex items-center justify-between">
              <h3 className="text-base font-bold">Next in queue</h3>
              <button
                onClick={clearAddedToQueue}
                className="-my-2 min-h-12 rounded-full px-3 text-sm font-semibold text-muted transition hover:text-text"
              >
                Clear queue
              </button>
            </div>
            <Section
              items={section(addedStart, restStart)}
              onPlay={playAt}
              onRemove={removeQueueAt}
              onMove={moveInQueue}
            />
          </>
        )}

        <h3 className="mt-6 mb-1 truncate text-base font-bold">
          {source && restStart < queue.length ? `Next from: ${source.reciterName}` : "Next up"}
        </h3>
        {restStart >= queue.length ? (
          <p className="py-3 text-sm text-muted">
            {repeat === "all" ? "Starts again from the top." : "Nothing after this one."}
          </p>
        ) : (
          <Section
            items={section(restStart, queue.length)}
            onPlay={playAt}
            onRemove={removeQueueAt}
            onMove={moveInQueue}
          />
        )}
      </div>

      {/* Shuffle and Repeat change what comes next, so they sit with the
          list they change as well as on the player. */}
      <footer className="grid grid-cols-2 border-t border-border bg-surface pb-safe">
        <button
          onClick={toggleShuffle}
          aria-pressed={shuffle}
          className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] ${
            shuffle ? "text-accent" : "text-muted"
          }`}
        >
          <Shuffle size={20} />
          Shuffle
        </button>
        <button
          onClick={cycleRepeat}
          aria-label={repeat === "one" ? "Repeat one" : repeat === "all" ? "Repeat all" : "Repeat off"}
          className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] ${
            repeat !== "off" ? "text-accent" : "text-muted"
          }`}
        >
          {repeat === "one" ? <Repeat1 size={20} /> : <Repeat size={20} />}
          {repeat === "one" ? "Repeat one" : repeat === "all" ? "Repeat all" : "Repeat"}
        </button>
      </footer>
    </div>,
    document.body,
  );
}

/**
 * One section's rows, reorderable by their handles. The dragged row follows
 * the finger and the rows it passes step aside, so where it will land is
 * visible before letting go; the move itself is made once, on release.
 */
function Section({
  items,
  onPlay,
  onRemove,
  onMove,
}: {
  items: { entry: QueueEntry; position: number }[];
  onPlay: (position: number) => void;
  onRemove: (position: number) => void;
  onMove: (from: number, to: number) => void;
}) {
  const [drag, setDrag] = useState<{ from: number; dy: number; h: number } | null>(null);
  const startY = useRef(0);

  const target = drag
    ? Math.min(Math.max(drag.from + Math.round(drag.dy / drag.h), 0), items.length - 1)
    : -1;

  function offsetFor(i: number): number {
    if (!drag || i === drag.from) return 0;
    if (drag.from < i && i <= target) return -drag.h;
    if (target <= i && i < drag.from) return drag.h;
    return 0;
  }

  return (
    <ul>
      {items.map(({ entry, position }, i) => {
        const dragging = drag?.from === i;
        return (
          <li
            key={`${entry.id}-${position}`}
            className={`relative ${dragging ? "z-10" : ""}`}
            style={{
              transform: dragging
                ? `translateY(${drag.dy}px)`
                : offsetFor(i)
                  ? `translateY(${offsetFor(i)}px)`
                  : undefined,
              transition: dragging || !drag ? undefined : "transform 150ms ease-out",
            }}
          >
            <SwipeRow
              direction="left"
              tone="remove"
              removeOnCommit
              action={
                <>
                  <Trash2 size={18} />
                  Remove
                </>
              }
              onCommit={() => onRemove(position)}
              className={dragging ? "rounded-lg bg-surface-2 shadow-2xl" : ""}
            >
              {/* VoiceOver can't swipe a row or drag a handle, so the same
                  three actions are buttons it can reach. Hidden on screen. */}
              <span className="sr-only">
                <button type="button" onClick={() => onRemove(position)}>
                  Remove {entry.title} from the queue
                </button>
                {i > 0 && (
                  <button type="button" onClick={() => onMove(position, items[i - 1].position)}>
                    Move {entry.title} up
                  </button>
                )}
                {i < items.length - 1 && (
                  <button type="button" onClick={() => onMove(position, items[i + 1].position)}>
                    Move {entry.title} down
                  </button>
                )}
              </span>
              <Row
                entry={entry}
                onClick={() => onPlay(position)}
                handle={
                  <span
                    aria-label="Hold and drag to reorder"
                    role="button"
                    tabIndex={-1}
                    // No scrolling or swiping from the handle: it is the one
                    // place a vertical drag means "move this".
                    className="flex h-12 w-12 shrink-0 cursor-grab touch-none items-center justify-center text-muted"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      capture(e);
                      startY.current = e.clientY;
                      const row = e.currentTarget.closest("li");
                      setDrag({ from: i, dy: 0, h: row?.getBoundingClientRect().height ?? 64 });
                    }}
                    onPointerMove={(e) => {
                      if (!drag) return;
                      setDrag({ ...drag, dy: e.clientY - startY.current });
                    }}
                    onPointerUp={() => {
                      if (drag && target !== drag.from) {
                        onMove(items[drag.from].position, items[target].position);
                      }
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                  >
                    <GripVertical size={18} />
                  </span>
                }
              />
            </SwipeRow>
          </li>
        );
      })}
    </ul>
  );
}

function Row({
  entry,
  current = false,
  playing = false,
  onClick,
  handle,
}: {
  entry: QueueEntry;
  current?: boolean;
  playing?: boolean;
  onClick: () => void;
  handle?: React.ReactNode;
}) {
  return (
    <div className={`flex min-h-16 items-center gap-3 rounded-lg ${current ? "bg-surface-2/60 pl-2" : ""}`}>
      <button
        onClick={onClick}
        aria-label={current ? `${playing ? "Playing" : "Paused"}: ${trackDisplayTitle(entry)}` : `Play ${trackDisplayTitle(entry)}`}
        className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left"
      >
        {entry.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={entry.coverUrl} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
        ) : (
          <ReciterAvatar
            name={entry.reciterName}
            src={entry.reciterPhotoUrl}
            className="h-11 w-11 shrink-0 rounded-md"
          />
        )}
        <span className="min-w-0 flex-1">
          <span className={`flex items-baseline gap-2 text-[15px] ${current ? "font-semibold text-accent" : ""}`}>
            <span className="truncate">{trackDisplayTitle(entry)}</span>
            <SurahArabic number={entry.surahNumber} className="text-base font-normal text-muted" />
          </span>
          <span className="block truncate text-[13px] text-muted">
            {entry.reciterName}
            {entry.durationSeconds > 0 ? ` · ${formatTime(entry.durationSeconds)}` : ""}
          </span>
        </span>
      </button>
      {handle ?? <span aria-hidden className="w-3 shrink-0" />}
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
