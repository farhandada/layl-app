"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Check } from "lucide-react";

/**
 * Brief confirmations for things that would otherwise succeed silently.
 *
 * Adding a track to a playlist changes nothing on screen, so without this it's
 * impossible to tell it worked. One at a time: a new one takes the old one's
 * place, rather than piling up — three taps on the goal pills stacked three
 * white bars over Home (Nov 2026). Dark, like the rest of the app, so it reads
 * as a note rather than an alert; whatever the screen already shows changing
 * shouldn't raise one at all.
 */

const VISIBLE_MS = 2400;
/** One with a button, which has to be read and then reached. */
const VISIBLE_WITH_ACTION_MS = 8000;
/** How long it takes to fade out once its time is up. */
const LEAVE_MS = 200;

type Action = { label: string; run: () => void };
type Toast = { id: number; message: string; failed: boolean; action?: Action; leaving: boolean };

/**
 * `failed` for a toast saying something didn't happen ("Couldn't copy"): it
 * goes without the green tick. Every toast had the tick, so a failure read as
 * a success and a failure at once (the owner's screenshot of "Couldn't open.
 * Try again.", Dec 1 2026).
 */
type ShowToast = (message: string, opts?: { failed?: boolean; action?: Action }) => void;

const ToastContext = createContext<ShowToast | null>(null);

/** Shows a short confirmation. Safe to call from anywhere under the provider. */
export function useToast() {
  const show = useContext(ToastContext);
  if (!show) {
    throw new Error("useToast must be used inside <ToastProvider>");
  }
  return show;
}

export default function ToastProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [toast, setToast] = useState<Toast | null>(null);

  const show = useCallback<ShowToast>((message, opts) => {
    setToast({ id: Date.now() + Math.random(), message, failed: Boolean(opts?.failed), action: opts?.action, leaving: false });
  }, []);

  // Restarted by every new toast, so the one on screen always gets its full
  // time; the old one's timers go with it.
  useEffect(() => {
    if (!toast) return;
    const id = toast.id;
    // Two steps, each scheduled by the state it follows: marking it leaving
    // re-runs this effect, so a removal scheduled alongside the fade was
    // cancelled by that very re-run and the toast never went.
    const timer = toast.leaving
      ? setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), LEAVE_MS)
      : setTimeout(() => setToast((t) => (t && t.id === id ? { ...t, leaving: true } : t)), toast.action ? VISIBLE_WITH_ACTION_MS : VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Above the player bar so it never lands under the fixed controls —
          the same offset the app layout pads the page by, home-indicator
          strip included. And above every sheet (z-50 to z-70), under only
          the streak moment: it was z-50, level with the full player, which
          is drawn later and so covered it — a toast raised with the player
          open was never seen (found Nov 2026, when "Skipped a 59s break"
          counted one toast in the page and the picture showed none). */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(8.75rem+env(safe-area-inset-bottom))] z-[80] flex justify-center px-4 md:bottom-32"
      >
        {toast && (
          <div
            key={toast.id}
            className={`flex max-w-sm items-center gap-2 rounded-full border border-white/10 bg-[#1a2733]/95 px-4 py-2.5 text-[13px] font-medium text-text shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md ${
              toast.leaving ? "toast-out" : "toast-in"
            }`}
          >
            {!toast.failed && <Check size={14} strokeWidth={3} className="shrink-0 text-accent" />}
            <span className="truncate">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                onClick={toast.action.run}
                className="pointer-events-auto -my-2.5 -mr-4 min-h-12 shrink-0 px-4 font-bold text-accent"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
