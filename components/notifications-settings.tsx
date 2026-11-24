"use client";

import { useState } from "react";
import { BookOpen, ChartColumn, Mic, Moon, Share, SquarePlus, Star } from "lucide-react";
import Switch from "@/components/switch";
import { SETTINGS_ROW as row, SettingsGroup, SettingsIcon } from "@/components/settings-group";
import { useNotifications, type NotifyPrefs } from "@/components/daily-reminder";
import { RANDOM_REMIND_AT, REMIND_AT_PRESETS, remindAtLabel, type NotifyKind } from "@/lib/push-rules";

/** The time chips: the three evening times and Random, as on the streak moment. */
const CHIPS = [...REMIND_AT_PRESETS, RANDOM_REMIND_AT] as const;
/** Where the reminder lands when it is switched on with no time chosen. */
const FIRST_TIME = 21 * 60;

/** Minutes into the day as an <input type="time"> value, and back. */
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromClock = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
};

/**
 * Settings → Notifications (the owner's pick from mockups/notifications,
 * Nov 24 2026): every kind Layl sends with its own switch, the reminder's
 * time a tap, and what it will say drawn as it will arrive. It replaced one
 * "Daily reminder" row whose sheet held only the time — Al-Kahf on Friday
 * went out with no switch and nothing in the app saying it existed.
 */
export default function NotificationsSettings() {
  const { state, subscribed, saving, update } = useNotifications();

  if (state.kind === "loading") return <div className="mt-7 h-40 animate-pulse rounded-2xl bg-surface" />;
  if (state.kind === "install") return <InstallSteps />;
  if (state.kind === "denied") {
    return (
      <SettingsGroup footer="iPhone Settings → Notifications → Layl">
        <p className="px-3.5 py-4 text-base">Turned off in iPhone Settings</p>
      </SettingsGroup>
    );
  }
  if (state.kind === "unavailable") {
    return (
      <SettingsGroup>
        <p className="px-3.5 py-4 text-base text-muted">Not available here</p>
      </SettingsGroup>
    );
  }

  const prefs = state.prefs;
  const on = (kind: NotifyKind) => prefs[kind];
  const flip = (kind: NotifyKind) => (value: boolean) => void update({ [kind]: value } as Partial<NotifyPrefs>);

  return (
    <>
      <SettingsGroup>
        <div className={row}>
          <SettingsIcon icon={Moon} tint="#5b4bd6" />
          <span className="min-w-0 flex-1">
            <span className="block text-base">Streak reminder</span>
            <span className="block text-[13px] text-muted">If today&apos;s goal isn&apos;t met</span>
          </span>
          <Switch
            on={prefs.remindAt !== null}
            label="Streak reminder"
            onChange={(v) => void update({ remindAt: v ? FIRST_TIME : null })}
          />
        </div>
        {prefs.remindAt !== null && <ReminderTime remindAt={prefs.remindAt} disabled={saving} onPick={(at) => void update({ remindAt: at })} />}
      </SettingsGroup>

      {prefs.remindAt !== null && state.preview && (
        <div className="mt-3">
          <p className="mx-1 mb-1.5 text-[12px] text-muted">Looks like</p>
          <NotificationPreview title={state.preview.title} body={state.preview.body} when={prefs.remindAt === RANDOM_REMIND_AT ? "now" : remindAtLabel(prefs.remindAt)} />
        </div>
      )}

      <SettingsGroup title="Jumu'ah">
        <SwitchRow icon={<SettingsIcon icon={BookOpen} tint="#b7791f" />} label="Al-Kahf on Friday" hint="After Jumu'ah, if not heard yet" on={on("kahf")} onChange={flip("kahf")} />
      </SettingsGroup>

      <SettingsGroup title="More">
        <SwitchRow icon={<SettingsIcon icon={Mic} tint="#2f6fe0" />} label="New from reciters I follow" on={on("followed")} onChange={flip("followed")} />
        <SwitchRow icon={<SettingsIcon icon={Star} tint="#0f8f6a" />} label="Circles" hint="When someone passes you" on={on("circles")} onChange={flip("circles")} />
        <SwitchRow icon={<SettingsIcon icon={ChartColumn} tint="#d9822b" />} label="Weekly summary" hint="Sunday evening" on={on("weekly")} onChange={flip("weekly")} />
      </SettingsGroup>

      {!subscribed && <p className="mx-1 mt-4 text-[13px] text-muted">Off on this phone</p>}
    </>
  );
}

function SwitchRow({
  icon,
  label,
  hint,
  on,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className={row}>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-base">{label}</span>
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
      <Switch on={on} label={label} onChange={onChange} />
    </div>
  );
}

/**
 * The time as four chips and the phone's own wheel for any other. The
 * wheel's choice is kept when it closes (blur): on iOS that is the Done
 * button, and the phone is already subscribed by then, so no permission
 * prompt needs the tap.
 */
function ReminderTime({ remindAt, disabled, onPick }: { remindAt: number; disabled: boolean; onPick: (at: number) => void }) {
  const isChip = (CHIPS as readonly number[]).includes(remindAt);
  const [clock, setClock] = useState(() => toClock(remindAt >= 0 ? remindAt : FIRST_TIME));
  return (
    <>
      <div role="radiogroup" aria-label="Reminder time" className="flex gap-2 px-3.5 py-3">
        {CHIPS.map((at) => (
          <button
            key={at}
            type="button"
            role="radio"
            aria-checked={remindAt === at}
            disabled={disabled}
            onClick={() => onPick(at)}
            className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition active:scale-95 ${
              remindAt === at ? "bg-accent text-black" : "bg-surface-2 text-text"
            }`}
          >
            {remindAtLabel(at)}
          </button>
        ))}
      </div>
      <label className={row}>
        <span className="min-w-0 flex-1 text-base">Other time</span>
        <input
          type="time"
          aria-label="Other time"
          value={clock}
          onChange={(e) => setClock(e.target.value)}
          onBlur={() => {
            const at = fromClock(clock);
            if (at !== null && at !== remindAt) onPick(at);
          }}
          className={`h-12 rounded-xl bg-surface-2 px-3 text-base [color-scheme:dark] ${isChip ? "text-muted" : "text-accent"}`}
        />
      </label>
    </>
  );
}

/** A notification as the lock screen draws it, with what tonight's would say. */
function NotificationPreview({ title, body, when }: { title: string; body: string; when: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-[20px] bg-white/10 px-3 py-2.5 backdrop-blur">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" className="size-[34px] shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[14px] font-semibold">{title}</span>
          <span className="shrink-0 text-[12px] text-muted">{when}</span>
        </div>
        <p className="text-[14px] leading-snug">{body}</p>
      </div>
    </div>
  );
}

/**
 * In a Safari tab: how to get to where notifications work. iOS delivers web
 * push to the Home Screen app only, and the grey "Home Screen app only" this
 * replaced said what was wrong without how to fix it.
 */
function InstallSteps() {
  return (
    <div className="mt-6">
      <h2 className="text-center text-2xl font-extrabold tracking-tight">Add Layl to your Home Screen</h2>
      <p className="mt-2 mb-6 text-center text-[15px] text-muted">iPhone sends notifications only to the Home Screen app</p>
      <ol className="space-y-2.5">
        {/* Newer Safari keeps Share in the ⋯ menu rather than the bar
            (seen in the Simulator, Nov 24 2026). */}
        <Step n={1} label="Tap Share" hint="In the ⋯ menu if it isn't in the bar" icon={<Share size={18} />} />
        <Step n={2} label="Add to Home Screen" icon={<SquarePlus size={18} />} />
        <Step n={3} label="Open Layl from there" />
      </ol>
    </div>
  );
}

function Step({ n, label, hint, icon }: { n: number; label: string; hint?: string; icon?: React.ReactNode }) {
  return (
    <li className="flex min-h-14 items-center gap-3.5 rounded-2xl bg-surface px-3.5">
      <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold">{n}</span>
      <span className="min-w-0 flex-1 py-2">
        <span className="block text-base">{label}</span>
        {hint && <span className="block text-[13px] text-muted">{hint}</span>}
      </span>
      {icon && <span className="flex size-[34px] items-center justify-center rounded-lg bg-surface-2 text-sky-300">{icon}</span>}
    </li>
  );
}
