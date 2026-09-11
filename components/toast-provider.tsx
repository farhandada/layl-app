"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Check, Flame } from "lucide-react";

/**
 * Brief confirmations for things that would otherwise succeed silently.
 *
 * Adding a track to a playlist changes nothing on screen, so without this it's
 * impossible to tell it worked. Deliberately minimal: one line, no actions, no
 * stacking beyond a couple at a time.
 */

const VISIBLE_MS = 2600;
/** A streak is worth reading twice; a playlist confirmation isn't. */
const CELEBRATE_VISIBLE_MS = 4500;

/**
 * "confirm" acknowledges something you just did. "celebrate" marks something
 * the app noticed on its own, so it lingers and carries its own icon — you
 * weren't necessarily looking at the screen when it appeared.
 */
export type ToastTone = "confirm" | "celebrate";

type Toast = { id: number; message: string; tone: ToastTone };

type ShowToast = (message: string, tone?: ToastTone) => void;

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
  const [toasts, setToasts] = useState<Toast[]>([]);

  const show = useCallback<ShowToast>((message, tone = "confirm") => {
    setToasts((current) => [
      ...current.slice(-2),
      { id: Date.now() + Math.random(), message, tone },
    ]);
  }, []);

  // One timer per toast, cleared together so a fast burst doesn't leak any.
  useEffect(() => {
    if (toasts.length === 0) return;

    const timers = toasts.map((t) =>
      setTimeout(
        () => setToasts((current) => current.filter((x) => x.id !== t.id)),
        t.tone === "celebrate" ? CELEBRATE_VISIBLE_MS : VISIBLE_MS,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [toasts]);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Above the player bar so it never lands under the fixed controls —
          the same offset the app layout pads the page by, home-indicator
          strip included. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4 md:bottom-32"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={
              toast.tone === "celebrate"
                ? "flex max-w-sm items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-medium text-bg shadow-2xl"
                : "flex max-w-sm items-center gap-2 rounded-full bg-text px-4 py-2.5 text-sm font-medium text-bg shadow-2xl"
            }
          >
            {toast.tone === "celebrate" ? (
              <Flame size={15} className="shrink-0" />
            ) : (
              <Check size={15} className="shrink-0" />
            )}
            <span className="truncate">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
