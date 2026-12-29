"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Check, ChevronRight, Search } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { useAccountId } from "@/components/role-provider";
import { useToast } from "@/components/toast-provider";
import { cityOf, findCities } from "@/lib/cities";
import type { DayZone } from "@/lib/day-zone";
import { keepDayZone, keptDayZone, onDayZone, sendZone } from "@/lib/day-zone-client";

/**
 * Settings → Time zone (the owner's pick, Dec 29 2026; mockups/time-zone):
 * the zone the streak's day ends in and its reminder goes by
 * (lib/day-zone.ts). Automatic is the phone's; else any city.
 */
export default function TimeZoneRow({ initial, className, icon }: { initial: DayZone; className: string; icon?: React.ReactNode }) {
  const accountId = useAccountId();
  const kept = useSyncExternalStore(onDayZone, () => keptDayZone(accountId), () => null);
  const zone = kept ?? initial;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {icon}
        <span className="min-w-0 flex-1 text-base">Time zone</span>
        <span className="flex min-w-0 items-center gap-1 text-base text-muted">
          <span className="truncate">{zone.city ?? "Automatic"}</span>
          <ChevronRight size={18} className="shrink-0" />
        </span>
      </button>
      {open && <ZoneSheet zone={zone} accountId={accountId} onClose={() => setOpen(false)} />}
    </>
  );
}

function clock(zone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(now);
}

function ZoneSheet({ zone, accountId, onClose }: { zone: DayZone; accountId: string; onClose: () => void }) {
  const toast = useToast();
  const closeRef = useRef<(() => void) | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => new Date());
  const [phone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const found = useMemo(() => findCities(query), [query]);
  // The chosen city leads the list it was picked into, wherever it is from.
  const chosen = zone.city && !query.trim() ? { name: zone.city, zone: zone.next ?? zone.zone! } : null;
  const rows = chosen ? [chosen, ...found.filter((c) => c.name !== chosen.name)] : found;

  function choose(choice: { city: string } | { phone: string }) {
    if (busy) return;
    const same = "city" in choice ? choice.city === zone.city : zone.city === null;
    if (same) return closeRef.current?.();
    setBusy(true);
    sendZone({ choose: choice })
      .then(({ zone: next }) => {
        keepDayZone(accountId, next);
        if (next.next) toast(`${next.city ?? cityOf(next.next)} time starting tomorrow`);
        // Free again before it leaves: a busy sheet refuses to close.
        setBusy(false);
        setTimeout(() => closeRef.current?.(), 0);
      })
      .catch(() => {
        setBusy(false);
        toast("Couldn't save. Try again.", { failed: true });
      });
  }

  return (
    <BottomSheet
      title="Time zone"
      header={<h2 className="px-5 pt-1 text-[20px] font-extrabold tracking-[-0.01em]">Time zone</h2>}
      busy={busy}
      closeRef={closeRef}
      onClose={onClose}
    >
      <div className="px-5 pt-3 pb-1">
        <label className="flex h-12 items-center gap-2.5 rounded-xl bg-surface-2 px-3.5 text-muted">
          <Search size={18} aria-hidden className="shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Search cities"
            placeholder="City"
            // 16px: below it iOS zooms the page when the field takes focus.
            className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-text outline-none placeholder:text-muted"
          />
        </label>
        {/* One height whatever is found, so the field stays under the finger. */}
        <ul
          className="mt-1.5 divide-y divide-border/70 overflow-y-auto overscroll-contain"
          style={{ height: "max(8rem, calc(min(80dvh, 100dvh - var(--keyboard-inset, 0px) - 5rem) - 11rem))" }}
        >
          {!query.trim() && (
            <ZoneRow
              name="Automatic"
              under={zone.city === null && zone.next ? "Starting tomorrow" : `This phone, ${cityOf(phone)}`}
              time={clock(phone, now)}
              on={zone.city === null}
              onPick={() => choose({ phone })}
            />
          )}
          {rows.map((c) => (
            <ZoneRow
              key={c.name}
              name={c.name}
              under={c.name === zone.city && zone.next ? "Starting tomorrow" : undefined}
              time={clock(c.zone, now)}
              on={c.name === zone.city}
              onPick={() => choose({ city: c.name })}
            />
          ))}
          {rows.length === 0 && <li className="py-5 text-center text-[15px] text-muted">No city found</li>}
        </ul>
      </div>
    </BottomSheet>
  );
}

function ZoneRow({ name, under, time, on, onPick }: { name: string; under?: string; time: string; on: boolean; onPick: () => void }) {
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={onPick} className="flex h-14 w-full items-center gap-3 text-left active:opacity-60">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base">{name}</span>
          {under && <span className="block truncate text-[13px] text-muted">{under}</span>}
        </span>
        <span className="shrink-0 text-base text-muted tabular-nums">{time}</span>
        {on && <Check size={20} strokeWidth={2.4} aria-hidden className="shrink-0 text-accent" />}
      </button>
    </li>
  );
}
