"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/toast-provider";

/** Mirrors REMIND_AT_CHOICES in lib/push.ts (server-only, so not imported). */
const CHOICES = [
  { at: 20 * 60, label: "8 PM" },
  { at: 21 * 60, label: "9 PM" },
  { at: 22 * 60, label: "10 PM" },
] as const;

type State =
  | { kind: "loading" }
  // No push here: a Safari tab rather than the home-screen app, or no keys
  // configured on the server.
  | { kind: "unavailable" }
  | { kind: "ready"; reg: ServiceWorkerRegistration; publicKey: string; remindAt: number | null };

/**
 * Settings → Listening → Reminder: a notification at the chosen time if
 * today's goal isn't met yet (lib/push.ts). Per phone, like the push
 * subscription it is. iOS only offers web push to the app on the Home
 * Screen, so in a Safari tab this row says so instead of offering a switch
 * that can't work.
 */
export function DailyReminderPicker({ className }: { className: string }) {
  const toast = useToast();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [saving, setSaving] = useState<number | "off" | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unavailable = () => !cancelled && setState({ kind: "unavailable" });
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      void Promise.resolve().then(unavailable);
      return;
    }
    // No worker registers in development, and `ready` would wait forever.
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), 3000));
    Promise.race([navigator.serviceWorker.ready, timeout])
      .then(async (reg) => {
        if (!reg) return unavailable();
        const sub = await reg.pushManager.getSubscription();
        const q = sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : "";
        const data = (await fetch(`/api/push/subscription${q}`).then((r) => r.json())) as {
          publicKey: string | null;
          remindAt: number | null;
        };
        if (cancelled) return;
        if (!data.publicKey) return unavailable();
        setState({ kind: "ready", reg, publicKey: data.publicKey, remindAt: sub ? data.remindAt : null });
      })
      .catch(unavailable);
    return () => {
      cancelled = true;
    };
  }, []);

  async function pick(at: number | "off") {
    if (state.kind !== "ready" || saving !== null) return;
    if (at === (state.remindAt ?? "off")) return;
    setSaving(at);
    try {
      if (at === "off") {
        const sub = await state.reg.pushManager.getSubscription();
        if (sub) {
          await fetch("/api/push/subscription", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
          await sub.unsubscribe().catch(() => {});
        }
        setState({ ...state, remindAt: null });
        toast("Reminder off");
        return;
      }
      // Asked from the tap itself: iOS refuses a permission prompt that
      // doesn't come straight from a gesture.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("Notifications are off for Layl in iPhone Settings");
        return;
      }
      const sub =
        (await state.reg.pushManager.getSubscription()) ??
        (await state.reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(state.publicKey),
        }));
      const res = await fetch("/api/push/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          remindAt: at,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (!res.ok) throw new Error();
      setState({ ...state, remindAt: at });
      toast(`Reminder at ${CHOICES.find((c) => c.at === at)?.label}`);
    } catch {
      toast("Couldn't change the reminder. Try again.");
    } finally {
      setSaving(null);
    }
  }

  const current = state.kind === "ready" ? (state.remindAt ?? "off") : null;
  const options: { at: number | "off"; label: string }[] = [{ at: "off", label: "Off" }, ...CHOICES];

  return (
    <div className={className}>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-sm">Reminder</span>
          {state.kind === "unavailable" && (
            <span className="text-xs text-muted">Home Screen app only</span>
          )}
        </span>
        <span role="radiogroup" aria-label="Daily reminder" className="mt-2.5 flex gap-2">
          {options.map((o) => (
            <button
              key={o.label}
              type="button"
              role="radio"
              aria-checked={current === o.at}
              disabled={state.kind !== "ready"}
              onClick={() => pick(o.at)}
              className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition active:scale-95 disabled:opacity-40 ${
                current === o.at ? "bg-accent text-black" : "bg-surface-2 text-text"
              } ${saving === o.at ? "opacity-60" : ""}`}
            >
              {o.label}
            </button>
          ))}
        </span>
      </span>
    </div>
  );
}

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = (s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
