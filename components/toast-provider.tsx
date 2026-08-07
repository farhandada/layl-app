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
 * impossible to tell it worked. Deliberately minimal: one line, no actions, no
 * stacking beyond a couple at a time.
 */

const VISIBLE_MS = 2600;

type Toast = { id: number; message: string };

const ToastContext = createContext<((message: string) => void) | null>(null);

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

  const show = useCallback((message: string) => {
    setToasts((current) => [...current.slice(-2), { id: Date.now() + Math.random(), message }]);
  }, []);

  // One timer per toast, cleared together so a fast burst doesn't leak any.
  useEffect(() => {
    if (toasts.length === 0) return;

    const timers = toasts.map((t) =>
      setTimeout(
        () => setToasts((current) => current.filter((x) => x.id !== t.id)),
        VISIBLE_MS,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [toasts]);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Above the player bar so it never lands under the fixed controls. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-44 z-50 flex flex-col items-center gap-2 px-4 md:bottom-32"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="flex max-w-sm items-center gap-2 rounded-full bg-text px-4 py-2.5 text-sm font-medium text-bg shadow-2xl"
          >
            <Check size={15} className="shrink-0" />
            <span className="truncate">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
