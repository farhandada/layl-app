"use client";

import { countUsage } from "@/lib/usage-client";
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import { useToast } from "@/components/toast-provider";
import { RANDOM_REMIND_AT, remindAtLabel, type NotifyKind } from "@/lib/push-rules";

/** This phone's choices: the streak reminder's time (null off) and a switch a kind. */
export type NotifyPrefs = { remindAt: number | null } & Record<NotifyKind, boolean>;
export type NotifyChange = Partial<NotifyPrefs>;

export type NotifyState =
  | { kind: "loading" }
  // A Safari tab on an iPhone: iOS gives web push to the Home Screen app
  // only, so the screen says how to get there instead of offering switches
  // that can't work. It was a grey "Home Screen app only" until Nov 24 2026.
  | { kind: "install" }
  // Said no to the permission prompt, or switched off in iPhone Settings:
  // only the phone's own Settings can undo it, and a web page can't open them.
  | { kind: "denied" }
  // No push here at all (no keys on the server, a browser without it).
  | { kind: "unavailable" }
  // `reg` is null only under `?reminder-demo` in development, where no
  // worker registers and there would otherwise be no way to look at it.
  | {
      kind: "ready";
      reg: ServiceWorkerRegistration | null;
      publicKey: string;
      prefs: NotifyPrefs;
      preview: { title: string; body: string } | null;
    };

/**
 * What a phone gets on its first "on": the owner's picks, Nov 24 2026 —
 * Al-Kahf and new recitations come with whatever was switched on, and flip
 * on beside it where they can be seen; Circles and the weekly summary are
 * asked for.
 */
const DEFAULTS: NotifyPrefs = { remindAt: null, kahf: true, followed: true, circles: false, weekly: false };
/** A phone not subscribed is sent nothing, and its switches say so. */
const ALL_OFF: NotifyPrefs = { remindAt: null, kahf: false, followed: false, circles: false, weekly: false };

/** Whether anything at all would be sent to this phone. */
export function anyOn(p: NotifyPrefs): boolean {
  return p.remindAt !== null || p.kahf || p.followed || p.circles || p.weekly;
}

function standalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * This phone's notifications: whether they can be had here, what is on, and
 * how to change it. One implementation for every place that offers them —
 * Settings → Notifications, the streak sheet, and the moment a day's goal is
 * met — because the permission prompt has rules (asked from the tap itself,
 * Home Screen app only) that a second copy would get wrong separately.
 *
 * Until the phone is subscribed nothing is on, whatever the switches show:
 * they show the defaults a first tap would keep. "Subscribed" is the server's
 * row, and it goes when the last thing is switched off.
 */
export function useNotifications() {
  const toast = useToast();
  const [state, setState] = useState<NotifyState>({ kind: "loading" });
  const [subscribed, setSubscribed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const set = (s: NotifyState) => !cancelled && setState(s);
    if (process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).has("reminder-demo")) {
      void Promise.resolve().then(() =>
        set({ kind: "ready", reg: null, publicKey: "", prefs: ALL_OFF, preview: { title: "Don't lose your 12-day streak", body: "Listen for 5 minutes today." } }),
      );
      return () => {
        cancelled = true;
      };
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      void Promise.resolve().then(() => set({ kind: standalone() ? "unavailable" : "install" }));
      return () => {
        cancelled = true;
      };
    }
    // No worker registers in development, and `ready` would wait forever.
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), 3000));
    Promise.race([navigator.serviceWorker.ready, timeout])
      .then(async (reg) => {
        if (!reg) return set({ kind: "unavailable" });
        const sub = await reg.pushManager.getSubscription();
        const q = new URLSearchParams({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        if (sub) q.set("endpoint", sub.endpoint);
        const data = (await fetch(`/api/push/subscription?${q}`).then((r) => r.json())) as NotifyPrefs & {
          publicKey: string | null;
          subscribed: boolean;
          preview: { title: string; body: string } | null;
        };
        if (cancelled) return;
        if (!data.publicKey) return set({ kind: "unavailable" });
        if (Notification.permission === "denied") return set({ kind: "denied" });
        const on = Boolean(sub) && data.subscribed;
        setSubscribed(on);
        set({
          kind: "ready",
          reg,
          publicKey: data.publicKey,
          prefs: on
            ? { remindAt: data.remindAt, kahf: data.kahf, followed: data.followed, circles: data.circles, weekly: data.weekly }
            : ALL_OFF,
          preview: data.preview,
        });
      })
      .catch(() => set({ kind: "unavailable" }));
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Change some of the choices. Must be called straight from a tap: on a
   * phone not yet subscribed the permission prompt is the first thing it
   * does, and iOS refuses one that doesn't come from a gesture.
   */
  async function update(change: NotifyChange): Promise<boolean> {
    if (state.kind !== "ready" || saving) return false;
    const before = state.prefs;
    const turningOn = Object.entries(change).some(([k, v]) => (k === "remindAt" ? v !== null : v === true));
    // Nothing is on yet, and switching something off changes nothing.
    if (!subscribed && !turningOn) return true;
    const next = { ...(subscribed ? before : DEFAULTS), ...change };
    if (!state.reg) {
      setState({ ...state, prefs: next });
      setSubscribed(anyOn(next));
      return true;
    }
    const reg = state.reg;
    if (!anyOn(next)) {
      setSaving(true);
      setState({ ...state, prefs: next });
      try {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await fetch("/api/push/subscription", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
          await sub.unsubscribe().catch(() => {});
        }
        setSubscribed(false);
        return true;
      } catch {
        setState({ ...state, prefs: before });
        toast("Couldn't change notifications. Try again.", { failed: true });
        return false;
      } finally {
        setSaving(false);
      }
    }

    // The prompt first, before any other await: iOS asks only from a tap.
    const askedNow = Notification.permission !== "granted";
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") {
      if (permission === "denied") setState({ kind: "denied" });
      return false;
    }
    if (askedNow) countUsage("reminders:on");
    setSaving(true);
    setState({ ...state, prefs: next });
    try {
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(state.publicKey),
        }));
      const res = await fetch("/api/push/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Everything, not only the change: a phone subscribing for the first
        // time keeps the defaults it was shown, not the server's.
        body: JSON.stringify({ subscription: sub.toJSON(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...next }),
      });
      if (!res.ok) throw new Error();
      setSubscribed(true);
      return true;
    } catch {
      setState({ ...state, prefs: before });
      toast("Couldn't change notifications. Try again.", { failed: true });
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { state, subscribed, saving, update };
}

/** "9 PM", "Random", "Off": the streak reminder in a row's value. */
export function reminderValue(state: NotifyState, subscribed: boolean): string | null {
  if (state.kind !== "ready") return null;
  return subscribed && state.prefs.remindAt !== null ? remindAtLabel(state.prefs.remindAt) : "Off";
}

/**
 * Settings → Listening → Notifications. It was "Daily reminder", a sheet of
 * times, until Nov 24 2026; now that there are five kinds it opens a screen
 * (components/notifications-settings.tsx), and says the reminder's time.
 */
export function NotificationsRow({ className, icon }: { className: string; icon?: React.ReactNode }) {
  const { state, subscribed } = useNotifications();
  const value =
    state.kind === "install" ? "Set up" : state.kind === "denied" ? "Off" : reminderValue(state, subscribed);
  return (
    <PrefetchLink href="/account/notifications" className={className}>
      {icon}
      <span className="min-w-0 flex-1 text-base">Notifications</span>
      <span className="flex items-center gap-1 text-base text-muted">
        {value}
        <ChevronRight size={18} />
      </span>
    </PrefetchLink>
  );
}

/**
 * The streak sheet's way to the reminder, under the daily goal: the owner
 * asked for it to be easier to reach (Nov 24 2026), and the streak is where
 * the reminder is thought of. It was gear → Settings → Listening.
 */
export function RemindMeRow({ className }: { className: string }) {
  const { state, subscribed } = useNotifications();
  const value = state.kind === "install" ? "Set up" : (reminderValue(state, subscribed) ?? "");
  return (
    <PrefetchLink href="/account/notifications" className={className}>
      <span className="min-w-0 flex-1 text-sm">Remind me</span>
      <span className="flex items-center gap-1 text-sm text-muted">
        {value}
        <ChevronRight size={16} />
      </span>
    </PrefetchLink>
  );
}

/**
 * The streak moment's three: two evening times and Random, the owner's
 * addition (Nov 22 2026). Every other time is in Settings.
 */
const OFFER_CHOICES = [
  { at: 20 * 60, label: "8 PM" },
  { at: 21 * 60, label: "9 PM" },
  { at: RANDOM_REMIND_AT, label: "Random" },
] as const;

const OFFERS_KEY = "layl:reminder-offers";
/** How many streak moments carry the offer before it stops asking. */
const MAX_OFFERS = 2;

function offersSoFar(): number {
  try {
    return Number(window.localStorage.getItem(OFFERS_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * The reminder, offered on the streak moment (components/streak-celebration)
 * — the owner's first question for the testers is whether they come back
 * daily, and a day just earned is when "remind me tomorrow" is a yes. In
 * Settings it was three screens from anything a new tester would open.
 *
 * Nothing is drawn where it can't work or isn't wanted: not in a Safari tab
 * (iOS gives web push to the Home Screen app only), not once a reminder is
 * set, and not after it has been shown twice — asked on two days and passed
 * over is an answer. It stays up after a pick, with the time lit, since that
 * is the only confirmation the screen has room for.
 */
export function ReminderOffer({ className = "" }: { className?: string }) {
  const { state, subscribed, saving, update } = useNotifications();
  // Read once, at the screen's opening: counting this very showing must not
  // be what hides it.
  const [allowed] = useState(() => typeof window !== "undefined" && offersSoFar() < MAX_OFFERS);
  const [picked, setPicked] = useState<number | null>(null);
  const counted = useRef(false);
  const remindAt = state.kind === "ready" && subscribed ? state.prefs.remindAt : null;
  const open = state.kind === "ready" && (remindAt === null || picked !== null);
  const show = allowed && open;

  useEffect(() => {
    if (!show || counted.current) return;
    counted.current = true;
    try {
      window.localStorage.setItem(OFFERS_KEY, String(offersSoFar() + 1));
    } catch {
      /* private browsing: it may be offered once more than intended */
    }
  }, [show]);

  if (!show) return null;
  return (
    // One row, the label beside the times rather than over them: stacked, it
    // began 2px under the week's strip on an 812px screen.
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="shrink-0 pr-1 text-xs font-semibold text-[#cfe9df]/80">Remind me</span>
      <div role="radiogroup" aria-label="Daily reminder" className="flex min-w-0 flex-1 gap-2">
        {OFFER_CHOICES.map((c) => (
          <button
            key={c.at}
            type="button"
            role="radio"
            aria-checked={remindAt === c.at}
            onClick={() => {
              setPicked(c.at);
              void update({ remindAt: c.at }).then((ok) => !ok && setPicked(null));
            }}
            className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition active:scale-95 ${
              remindAt === c.at ? "bg-accent text-black" : "bg-white/10 text-text"
            } ${saving && picked === c.at ? "opacity-60" : ""}`}
          >
            {c.label}
          </button>
        ))}
      </div>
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
