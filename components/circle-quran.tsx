"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, ChevronRight, Loader2, Mic2, Undo2 } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { AccountPicture } from "@/components/account-avatar";
import { useAccountId } from "@/components/role-provider";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import type { Role } from "@/lib/auth";
import { parseAvatar } from "@/lib/account-identity";
import type { Ranked } from "@/lib/circle-sky";
import { juzParts, juzRange, type CircleQuran, type JuzTile } from "@/lib/juz";
import { JUZ_DONE_EVENT, juzTaken } from "@/lib/juz-heard";
import type { JuzPlan } from "@/lib/juz-plan";
import { listenTime } from "@/lib/listen-time";
import { SURAH_AYAH_COUNTS } from "@/lib/surahs";

const RECITER_KEY = "layl:juz-reciter";

function lastReciter(): string | null {
  try {
    return localStorage.getItem(RECITER_KEY);
  } catch {
    return null;
  }
}

/** "6 March" */
const dayName = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/**
 * The circle finishing the Qur'an together: all 30 juz on one screen, each
 * with whoever took it (the owner's pick 2, "All 30", Dec 21 2026,
 * mockups/circle-quran). No ranking and no count beside anyone: it is one
 * thing done together. "Qur'an", not "Khatm": listening counts as done here,
 * and a khatm is usually one's own recitation.
 */
export default function CircleQuranGrid({
  circleId,
  quran,
  people,
  onChange,
}: {
  circleId: string;
  quran: CircleQuran;
  people: Ranked[];
  onChange: (quran: CircleQuran) => void;
}) {
  const toast = useToast();
  const accountId = useAccountId();
  const { current, isPlaying, primePlayback } = usePlayer();
  const play = usePlayPlan();
  const [open, setOpen] = useState<number | null>(null);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const close = useRef<(() => void) | null>(null);

  const done = quran.tiles.filter((t) => t.done).length;
  const free = quran.tiles.filter((t) => !t.done && !t.holder).length;
  const mine = quran.tiles.find((t) => t.holder === accountId && !t.done);
  const who = (t: JuzTile) => people.find((p) => p.accountId === t.holder);
  const opened = open ? quran.tiles[open - 1] : null;

  async function act(action: "take" | "give" | "done" | "undone" | "again", juz?: number) {
    setBusy(true);
    const res = await fetch(`/api/circles/${circleId}/juz`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, juz }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const said = res && res.status === 409 ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : null;
      toast(said ?? "Couldn't save. Try again.", { failed: true });
      return;
    }
    if (action === "take" && juz) {
      const surah = current?.surahNumber;
      const sounding = isPlaying && current && surah && juzParts(juz).some((p) => p.surah === surah);
      juzTaken(accountId, juz, sounding ? { id: current.id, surah, last: SURAH_AYAH_COUNTS[surah - 1] } : null);
    }
    close.current?.();
    onChange((await res.json()) as CircleQuran);
  }

  async function listenNow(juz: number) {
    // Inside the tap, or iOS won't let the fetch's answer start sound.
    primePlayback();
    setStarting(true);
    const plan = await loadPlan(circleId, juz, lastReciter());
    setStarting(false);
    if (plan) play(plan);
    else toast("Couldn't play. Try again.", { failed: true });
  }

  return (
    <div data-quran>
      <div className="flex h-14 items-center justify-between px-5 text-[15px] text-muted">
        <span>
          <b className="mr-1 text-[22px] font-extrabold tabular-nums text-text">{done}</b> of 30 juz
        </span>
        <span>{quran.finished ? `Finished ${dayName(quran.finished)}` : free > 0 ? `${free} open` : ""}</span>
      </div>

      <div className="grid grid-cols-5 gap-2 px-5">
        {quran.tiles.map((t) => {
          const person = who(t);
          const taken = t.done || !!t.holder;
          const said = [`Juz ${t.juz}`, person ? (person.me ? "yours" : person.name) : null, t.done ? "done" : taken ? null : "open"];
          return (
            <button
              key={t.juz}
              type="button"
              onClick={() => setOpen(t.juz)}
              aria-label={said.filter(Boolean).join(", ")}
              className={`relative flex h-[66px] rounded-xl transition-[background-color,transform] duration-300 active:scale-[0.96] ${
                t.done
                  ? "items-start justify-start bg-[#0c2a20] px-2.5 pt-2"
                  : taken
                    ? "items-start justify-start bg-surface px-2.5 pt-2"
                    : "items-center justify-center shadow-[inset_0_0_0_1px_var(--color-border)]"
              }`}
            >
              <b className={`font-bold tabular-nums ${taken ? "text-[15px] leading-tight" : "text-[17px] text-muted"}`}>{t.juz}</b>
              {t.done && (
                <span className="absolute bottom-2.5 left-2.5 flex size-3.5 items-center justify-center rounded-full bg-accent text-black">
                  <Check size={9} strokeWidth={3.8} aria-hidden />
                </span>
              )}
              {person && (
                <span className="absolute right-2 bottom-2">
                  <AccountPicture size={24} role={person.role as Role} name={person.name} avatar={parseAvatar(person.avatar)} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* The next of yours, or a new start once all 30 are done. Its height
          is kept, so taking your first moves nothing below. */}
      <div className="mt-4 min-h-[68px] border-t border-border px-5">
        {mine ? (
          <div className="flex h-[68px] items-center gap-3">
            <button type="button" onClick={() => setOpen(mine.juz)} className="flex h-full min-w-0 flex-1 flex-col justify-center text-left transition active:opacity-60">
              <span className="text-[16px] font-semibold">Juz {mine.juz}</span>
              <span className="truncate text-[13px] text-muted">{juzRange(mine.juz)}</span>
            </button>
            <button
              type="button"
              onClick={() => void listenNow(mine.juz)}
              disabled={starting}
              aria-label={`Listen to juz ${mine.juz}`}
              className="flex h-11 w-[88px] shrink-0 items-center justify-center rounded-full bg-accent text-[14px] font-bold text-black transition active:scale-[0.97]"
            >
              {starting ? <Loader2 size={18} className="animate-spin" /> : "Listen"}
            </button>
          </div>
        ) : quran.finished ? (
          <button type="button" onClick={() => setAgain(true)} className="flex h-[68px] w-full items-center justify-between text-[16px] font-semibold transition active:opacity-60">
            Start again
            <ChevronRight size={18} className="text-muted" aria-hidden />
          </button>
        ) : null}
      </div>

      {opened && (
        <JuzSheet
          key={opened.juz}
          circleId={circleId}
          tile={opened}
          person={who(opened)}
          busy={busy}
          closeRef={close}
          act={act}
          onClose={() => setOpen(null)}
        />
      )}
      {again && (
        <BottomSheet title="Start again?" busy={busy} closeRef={close} onClose={() => setAgain(false)}>
          <div className="space-y-3 px-5 pb-3">
            <p className="text-[14px] text-muted">All 30 open up for everyone in the circle.</p>
            <button
              type="button"
              onClick={() => void act("again")}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98] disabled:opacity-50"
            >
              Start again
            </button>
            <button type="button" onClick={() => close.current?.()} disabled={busy} className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted">
              Cancel
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}

function JuzSheet({
  circleId,
  tile,
  person,
  busy,
  closeRef,
  act,
  onClose,
}: {
  circleId: string;
  tile: JuzTile;
  person: Ranked | undefined;
  busy: boolean;
  closeRef: React.RefObject<(() => void) | null>;
  act: (action: "take" | "give" | "done" | "undone", juz: number) => Promise<void>;
  onClose: () => void;
}) {
  const { juz } = tile;
  // What it was opened as: the tile changes under it as it slides away, and
  // the sheet shouldn't turn into another on its way out.
  const [was] = useState({ tile, person });
  const free = !was.tile.done && !was.tile.holder;
  const mine = !!was.person?.me;

  return (
    <BottomSheet
      title={`Juz ${juz}`}
      busy={busy}
      closeRef={closeRef}
      onClose={onClose}
      header={
        <div className="px-5 pt-1">
          <h2 className="text-[24px] leading-tight font-extrabold tracking-tight">Juz {juz}</h2>
          <p className="mt-1 text-[15px] text-muted">{juzRange(juz)}</p>
        </div>
      }
    >
      <div className="px-5 pb-3">
        {free ? (
          <>
            <button
              type="button"
              onClick={() => void act("take", juz)}
              disabled={busy}
              className="mt-5 flex min-h-12 w-full items-center justify-center rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98] disabled:opacity-50"
            >
              Take juz {juz}
            </button>
            {/* Said before the tap: what the circle sees of it (the policy's
                promise, components/privacy-policy.tsx). */}
            <p className="mt-3 text-center text-[13px] text-muted">Your circle sees you have it, and once it’s done.</p>
          </>
        ) : mine && !was.tile.done ? (
          <Mine circleId={circleId} juz={juz} busy={busy} act={act} close={() => closeRef.current?.()} />
        ) : (
          <>
            <div className="mt-3 flex h-16 items-center gap-3 text-[16px] font-semibold">
              {was.person && (
                <>
                  <AccountPicture size={42} role={was.person.role as Role} name={was.person.name} avatar={parseAvatar(was.person.avatar)} />
                  <span className="min-w-0 flex-1 truncate">{mine ? "You" : was.person.name}</span>
                </>
              )}
              {was.tile.done && (
                <span className="flex items-center gap-1.5 text-[15px] text-accent">
                  <Check size={17} strokeWidth={2.6} aria-hidden /> Done
                </span>
              )}
            </div>
            {mine && (
              <button type="button" onClick={() => void act("undone", juz)} disabled={busy} className={ROW}>
                <Undo2 size={20} className="text-muted" aria-hidden /> Mark as not done
              </button>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}

const ROW = "flex min-h-[52px] w-full items-center gap-3 border-t border-border text-left text-[16px] transition active:opacity-60 disabled:opacity-50";

/** Yours, still to finish: Listen from where you left off, or tick it, or let it go. */
function Mine({
  circleId,
  juz,
  busy,
  act,
  close,
}: {
  circleId: string;
  juz: number;
  busy: boolean;
  act: (action: "give" | "done", juz: number) => Promise<void>;
  close: () => void;
}) {
  const toast = useToast();
  const { primePlayback } = usePlayer();
  const play = usePlayPlan();
  const [plan, setPlan] = useState<JuzPlan | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [picking, setPicking] = useState(false);
  const closePicker = useRef<(() => void) | null>(null);
  const [wanted, setWanted] = useState(lastReciter);

  useEffect(() => {
    let live = true;
    void loadPlan(circleId, juz, wanted).then((p) => {
      if (!live) return;
      if (p) setPlan(p);
      setFailed(!p);
    });
    return () => {
      live = false;
    };
  }, [circleId, juz, wanted]);

  async function listen() {
    primePlayback();
    let ready = plan;
    if (!ready) {
      setStarting(true);
      ready = await loadPlan(circleId, juz, wanted);
      setStarting(false);
    }
    if (!ready) {
      toast("Couldn't play. Try again.", { failed: true });
      return;
    }
    play(ready);
    close();
  }

  // Changing reciter: what is loaded is still the last one's.
  const stale = !!plan && !!wanted && plan.reciter.id === wanted && !plan.tracks.every((t) => t.reciterId === wanted);
  return (
    <div style={{ animation: "wait-show 280ms ease-out" }}>
      <div className="mt-5 h-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(plan?.heard ?? 0) * 100}%` }} />
      </div>
      {/* Its line is kept while it loads, so nothing below moves. */}
      <p className="mt-2 h-5 text-[13px] text-muted">
        {plan && (
          <span key={plan.leftSeconds} style={{ animation: "wait-show 280ms ease-out" }}>
            {listenTime(Math.max(1, Math.ceil(plan.leftSeconds / 60)))} left
          </span>
        )}
      </p>
      <button
        type="button"
        onClick={() => void listen()}
        disabled={busy || starting || stale}
        className="mt-4 mb-2 flex min-h-12 w-full items-center justify-center rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98] disabled:opacity-60"
      >
        {starting ? <Loader2 size={18} className="animate-spin" /> : "Listen"}
      </button>
      <button type="button" onClick={() => setPicking(true)} disabled={!plan} className={ROW.replace("border-t border-border ", "").replace("disabled:opacity-50", "")}>
        <Mic2 size={20} className="text-muted" aria-hidden />
        <span className="flex-1">Reciter</span>
        <span className="flex min-w-0 items-center gap-1 text-[15px] text-muted">
          <span className="truncate">{plan?.reciter.name ?? (failed ? "None" : "")}</span>
          <ChevronRight size={17} aria-hidden />
        </span>
      </button>
      <button type="button" onClick={() => void act("done", juz)} disabled={busy} className={ROW}>
        <CheckCircle2 size={20} className="text-muted" aria-hidden /> Mark as done
      </button>
      <button type="button" onClick={() => void act("give", juz)} disabled={busy} className={ROW}>
        <Undo2 size={20} className="text-muted" aria-hidden /> Give it back
      </button>
      {picking && plan && (
        <BottomSheet title="Reciter" closeRef={closePicker} onClose={() => setPicking(false)}>
          <div className="px-5 [&>button:first-child]:border-0">
            {plan.reciters.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={r.id === plan.reciter.id}
                onClick={() => {
                  try {
                    localStorage.setItem(RECITER_KEY, r.id);
                  } catch {}
                  // The name at once; the time left catches up.
                  setPlan({ ...plan, reciter: r });
                  setWanted(r.id);
                  closePicker.current?.();
                }}
                className={ROW}
              >
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                {r.id === plan.reciter.id && <Check size={19} className="text-accent" aria-hidden />}
              </button>
            ))}
          </div>
        </BottomSheet>
      )}
    </div>
  );
}

async function loadPlan(circleId: string, juz: number, reciter: string | null): Promise<JuzPlan | null> {
  const q = reciter ? `?reciter=${encodeURIComponent(reciter)}` : "";
  const res = await fetch(`/api/circles/${circleId}/juz/${juz}${q}`, { cache: "no-store" }).catch(() => null);
  return res?.ok ? ((await res.json()) as JuzPlan) : null;
}

function usePlayPlan() {
  const { playQueue } = usePlayer();
  return (plan: JuzPlan) => playQueue(plan.tracks, plan.index, plan.startAt);
}

/** Re-reads the board the moment a juz ticks itself, not at the next poll. */
export function useJuzDone(load: () => void) {
  useEffect(() => {
    window.addEventListener(JUZ_DONE_EVENT, load);
    return () => window.removeEventListener(JUZ_DONE_EVENT, load);
  }, [load]);
}
