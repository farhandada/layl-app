"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { useToast } from "@/components/toast-provider";
import { RANDOM_REMIND_AT, REMIND_AT_PRESETS, remindAtLabel } from "@/lib/push-rules";

type State =
  | { kind: "loading" }
  // No push here: a Safari tab rather than the home-screen app, or no keys
  // configured on the server.
  | { kind: "unavailable" }
  // `reg` is null only under `?reminder-demo` in development, where no worker
  // registers and there would otherwise be no way to look at either control.
  | { kind: "ready"; reg: ServiceWorkerRegistration | null; publicKey: string; remindAt: number | null };

/**
 * This phone's reminder: whether one can be set here, what it is set to, and
 * how to change it. One implementation for the two places that offer it —
 * Settings, and the moment a day's goal is met — because the permission
 * prompt has rules (asked from the tap itself, Home Screen app only) that a
 * second copy would get wrong separately.
 */
function useDailyReminder() {
  const toast = useToast();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [saving, setSaving] = useState<number | "off" | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unavailable = () => !cancelled && setState({ kind: "unavailable" });
    if (
      process.env.NODE_ENV === "development" &&
      new URLSearchParams(window.location.search).has("reminder-demo")
    ) {
      void Promise.resolve().then(
        () => !cancelled && setState({ kind: "ready", reg: null, publicKey: "", remindAt: null }),
      );
      return () => {
        cancelled = true;
      };
    }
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

  async function pick(at: number | "off"): Promise<boolean> {
    if (state.kind !== "ready" || saving !== null) return false;
    if (at === (state.remindAt ?? "off")) return true;
    if (!state.reg) {
      setState({ ...state, remindAt: at === "off" ? null : at });
      return true;
    }
    const reg = state.reg;
    setSaving(at);
    try {
      if (at === "off") {
        const sub = await reg.pushManager.getSubscription();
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
        return true;
      }
      // Asked from the tap itself: iOS refuses a permission prompt that
      // doesn't come straight from a gesture.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("Notifications are off for Layl in iPhone Settings");
        return false;
      }
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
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
      toast(at === RANDOM_REMIND_AT ? "Reminder at a random time each day" : `Reminder at ${remindAtLabel(at)}`);
      return true;
    } catch {
      toast("Couldn't change the reminder. Try again.");
      return false;
    } finally {
      setSaving(null);
    }
  }

  return { state, saving, pick };
}

/**
 * Settings → Listening → Reminder: a notification at the chosen time if
 * today's goal isn't met yet (lib/push.ts). Per phone, like the push
 * subscription it is. iOS only offers web push to the app on the Home
 * Screen, so in a Safari tab this row says so instead of offering a switch
 * that can't work.
 *
 * One row with the choice on it, and a sheet to change it. It was a strip of
 * four chips (Off, 8, 9, 10 PM) until Nov 22 2026, when the owner asked for
 * other times and a Random; six choices and a clock don't fit a strip, and
 * sheets are how this app offers choices.
 */
export function DailyReminderPicker({ className, icon }: { className: string; icon?: React.ReactNode }) {
  const reminder = useDailyReminder();
  const { state } = reminder;
  const [open, setOpen] = useState(false);
  const value = state.kind === "ready" ? (state.remindAt === null ? "Off" : remindAtLabel(state.remindAt)) : null;

  return (
    <>
      <button
        type="button"
        disabled={state.kind !== "ready"}
        onClick={() => setOpen(true)}
        className={className}
      >
        {icon}
        <span className="min-w-0 flex-1 text-base">Daily reminder</span>
        {state.kind === "unavailable" ? (
          <span className="text-xs text-muted">Home Screen app only</span>
        ) : (
          <span className="flex items-center gap-1 text-base text-muted">
            {value}
            <ChevronRight size={16} />
          </span>
        )}
      </button>
      {open && <ReminderSheet reminder={reminder} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Minutes into the day as an <input type="time"> value, and back. */
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromClock = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
};

/**
 * Off, Random, the three evening times, and any other time from the phone's
 * own time wheel. A row's tap is the choice — the permission prompt has to
 * come straight from a tap — so a chosen clock time waits for its own Set.
 */
function ReminderSheet({
  reminder,
  onClose,
}: {
  reminder: ReturnType<typeof useDailyReminder>;
  onClose: () => void;
}) {
  const { state, saving, pick } = reminder;
  const current = state.kind === "ready" ? (state.remindAt ?? "off") : null;
  const isPreset = (v: number | "off" | null) =>
    v === "off" || v === RANDOM_REMIND_AT || (REMIND_AT_PRESETS as readonly number[]).includes(v as number);
  const [clock, setClock] = useState(() =>
    toClock(typeof current === "number" && current >= 0 ? current : 7 * 60),
  );
  const choose = (at: number | "off") => void pick(at).then((ok) => ok && onClose());
  const mark = (at: number | "off") =>
    current === at ? <Check size={18} className="text-accent" /> : saving === at ? <span className="text-xs text-muted">…</span> : null;

  return (
    <BottomSheet title="Daily reminder" onClose={onClose}>
      <div className="pb-2">
        <SheetRow label="Off" trailing={mark("off")} onClick={() => choose("off")} />
        <SheetRow
          label="Random"
          hint="A different time each day, noon to 10 PM"
          trailing={mark(RANDOM_REMIND_AT)}
          onClick={() => choose(RANDOM_REMIND_AT)}
        />
        {REMIND_AT_PRESETS.map((at) => (
          <SheetRow key={at} label={remindAtLabel(at)} trailing={mark(at)} onClick={() => choose(at)} />
        ))}
        <div className="flex min-h-12 items-center gap-3 px-5 py-3">
          <label htmlFor="reminder-clock" className="min-w-0 flex-1 text-[15px]">
            Another time
            {typeof current === "number" && !isPreset(current) && (
              <Check size={16} className="ml-2 inline text-accent" />
            )}
          </label>
          {/* The phone's own time wheel. */}
          <input
            id="reminder-clock"
            type="time"
            value={clock}
            onChange={(e) => setClock(e.target.value)}
            className="h-12 rounded-xl bg-surface-2 px-3 text-[15px] text-text [color-scheme:dark]"
          />
          <button
            type="button"
            disabled={fromClock(clock) === null}
            onClick={() => {
              const at = fromClock(clock);
              if (at !== null) choose(at);
            }}
            className="h-12 rounded-full bg-accent px-5 text-sm font-semibold text-black transition active:scale-95 disabled:opacity-40"
          >
            Set
          </button>
        </div>
      </div>
    </BottomSheet>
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
  const { state, saving, pick } = useDailyReminder();
  // Read once, at the screen's opening: counting this very showing must not
  // be what hides it.
  const [allowed] = useState(() => typeof window !== "undefined" && offersSoFar() < MAX_OFFERS);
  const [picked, setPicked] = useState(false);
  const counted = useRef(false);
  const open = state.kind === "ready" && (state.remindAt === null || picked);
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

  if (!show || state.kind !== "ready") return null;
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
            aria-checked={state.remindAt === c.at}
            onClick={() => {
              setPicked(true);
              void pick(c.at);
            }}
            className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition active:scale-95 ${
              state.remindAt === c.at ? "bg-accent text-black" : "bg-white/10 text-text"
            } ${saving === c.at ? "opacity-60" : ""}`}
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
