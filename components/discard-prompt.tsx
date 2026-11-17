"use client";

/**
 * Asks before a tap outside a form throws away what was typed into it.
 *
 * On a phone the backdrop is wherever the keyboard isn't, so tapping "away"
 * to put the keyboard down landed on it and closed the dialog with every edit
 * gone. A dialog with nothing changed still closes on that tap; one with
 * changes shows this instead. The explicit Close and Cancel buttons don't ask
 * — those already say what they do.
 *
 * Sticky at the top of the dialog's own scroller, since the tap that raised
 * it was above the dialog and the form may be scrolled anywhere.
 */
export default function DiscardPrompt({
  onKeep,
  onDiscard,
  flush = false,
}: {
  onKeep: () => void;
  onDiscard: () => void;
  /** For a dialog with no padding of its own to pull back out of. */
  flush?: boolean;
}) {
  return (
    <div
      role="alertdialog"
      aria-label="Discard your changes?"
      className={`sticky z-10 flex items-center gap-2 border-b border-border bg-surface-2 px-5 py-2 ${
        flush ? "top-0 rounded-t-2xl" : "-top-5 -mx-5 -mt-5 mb-4"
      }`}
    >
      <span className="min-w-0 flex-1 text-sm">Discard your changes?</span>
      <button
        type="button"
        onClick={onKeep}
        autoFocus
        className="min-h-12 rounded-xl px-3 text-sm font-medium text-text"
      >
        Keep editing
      </button>
      <button
        type="button"
        onClick={onDiscard}
        className="min-h-12 rounded-xl bg-red-500/15 px-3 text-sm font-medium text-red-400"
      >
        Discard
      </button>
    </div>
  );
}
