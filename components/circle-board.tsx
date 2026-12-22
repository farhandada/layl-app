"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, LogOut, MoreVertical, Pencil, UserPlus } from "lucide-react";
import BackButton from "@/components/back-button";
import BottomSheet from "@/components/bottom-sheet";
import PrefetchLink from "@/components/prefetch-link";
import CircleDaysSheet from "@/components/circle-days-sheet";
import CircleQuranGrid, { useJuzDone } from "@/components/circle-quran";
import LiveRefresh from "@/components/live-refresh";
import StreakMoon from "@/components/streak-moon";
import { AccountPicture } from "@/components/account-avatar";
import { InviteSheet, RenameSheet } from "@/components/circle-sheets";
import WordSwitch from "@/components/word-switch";
import { useToast } from "@/components/toast-provider";
import {
  labelPlaces,
  labelWidth,
  minutesOf,
  skyName,
  skyPlaces,
  yToPx,
  GOAL_OFF,
  SKY_HEIGHT,
  WATER,
  withLiveSeconds,
  type Ranked,
} from "@/lib/circle-sky";
import { useLiveToday } from "@/components/use-live-today";
import { localDateKey } from "@/lib/local-date";
import { noteTodaySeconds } from "@/lib/today-listening";
import type { CircleQuran } from "@/lib/juz";
import { parseAvatar } from "@/lib/account-identity";
import { listenParts, listenTimeShort } from "@/lib/listen-time";
import type { Role } from "@/lib/auth";

/**
 * A circle's board: the sign-in sky with each member as a star that rises
 * toward the moon as they listen today, and the ranking under it. The
 * owner's pick E, Nov 24 2026 ("build it how it is"), with every action a
 * labelled button: Invite at the top, Invite friends while you're alone,
 * Leave at the foot behind a confirm.
 */
export default function CircleBoard({
  id,
  name,
  code,
  goalSeconds,
  canRemove,
  ranked: drawnRanked,
  today: drawnToday,
  quran: drawnQuran,
  inviteOnArrival,
}: {
  id: string;
  name: string;
  code: string;
  goalSeconds: number;
  canRemove: boolean;
  ranked: Ranked[];
  /** Re-ranked here from `ranked`, with your own row live (withLiveSeconds). */
  weekRanked?: Ranked[];
  today: string;
  /** Null outside Ramadan, when there is no Qur'an tab (lib/ramadan.ts). */
  quran: CircleQuran | null;
  inviteOnArrival: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [inviting, setInviting] = useState(inviteOnArrival);
  const [leaving, setLeaving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState<Ranked | null>(null);
  const [byDay, setByDay] = useState(false);
  const [busy, setBusy] = useState(false);
  // Today, or the week so far (the owner's ask, Dec 4 2026: someone who
  // misses a day can catch up over the week). The week is minutes only: no
  // goal line, no ticks ("No need to show goal met. Maybe just the mins").
  // Opens on Today every time, as it always has.
  const [picked, setSpan] = useState<"today" | "week" | "quran">("today");
  // The list fades only on a switch, never on the board's first paint.
  const [switched, setSwitched] = useState(false);
  // The board as last read (the page drew it; LiveRefresh re-reads it), and
  // your own row counted on from it as you listen (withLiveSeconds).
  const [read, setRead] = useState<{ from: Ranked[]; ranked: Ranked[]; today: string; quran: CircleQuran | null }>({ from: drawnRanked, ranked: drawnRanked, today: drawnToday, quran: drawnQuran });
  // A new draw from the server (a refresh) replaces what was read.
  const serverRanked = read.from === drawnRanked ? read.ranked : drawnRanked;
  // The circles' day (Central, lib/circle-day.ts) as the server last gave
  // it: a board left open past Central midnight moves on to the new day.
  const today = read.from === drawnRanked ? read.today : drawnToday;
  const quran = read.from === drawnRanked ? read.quran : drawnQuran;
  // Left open past the end of Ramadan, the tab goes and Today is there.
  const span = picked === "quran" && !quran ? "today" : picked;
  // A tap on the Qur'an tab answers with all 30 as they now are; a board
  // read that set off before it would put the old ones back.
  const quranAt = useRef(0);
  const loadBoard = useCallback(() => {
    const asked = ++quranAt.current;
    fetch(`/api/circles/${id}/board`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((board: { ranked?: Ranked[]; today?: string; quran?: CircleQuran | null } | null) => {
        if (!board?.ranked || !board.today || board.quran === undefined) return;
        const { ranked, today, quran } = board as { ranked: Ranked[]; today: string; quran: CircleQuran | null };
        // Your row is the phone's own today only where the two days agree.
        if (board.today === localDateKey()) noteTodaySeconds(board.today, ranked.find((r) => r.me)?.seconds);
        setRead((now) => ({ from: drawnRanked, ranked, today, quran: asked === quranAt.current ? quran : now.from === drawnRanked ? now.quran : drawnQuran }));
      })
      .catch(() => {});
  }, [id, drawnRanked, drawnQuran]);
  useJuzDone(loadBoard);
  const live = useLiveToday(serverRanked.find((r) => r.me)?.seconds ?? null, today === localDateKey());
  const { today: todayRanked, week: weekRanked } = withLiveSeconds(serverRanked, live);
  const week = span === "week";
  const juz = span === "quran";
  const ranked = week ? weekRanked : todayRanked;
  const { stars, goalY: weekGoalY } = skyPlaces(ranked, goalSeconds, { week });
  // The goal line stays where today put it while it fades out on the week.
  const goalY = week ? skyPlaces(todayRanked, goalSeconds).goalY : weekGoalY;
  const alone = ranked.length <= 1;
  const goalMin = Math.round(goalSeconds / 60);
  // The labels are placed in pixels, so the sky's width is measured; 390 (an
  // iPhone's) until it is, which is what the server draws.
  const skyRef = useRef<HTMLDivElement>(null);
  const [skyWidth, setSkyWidth] = useState(390);
  useEffect(() => {
    const el = skyRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSkyWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const goalText = `YOUR ${goalMin} MIN GOAL`;
  const labelText = (r: Ranked) => ({
    text: r.me ? "You" : skyName(r.name, ranked.length),
    mins: minutesOf(r.seconds) > 0 ? listenTimeShort(minutesOf(r.seconds)) : "",
  });
  // Real widths once the font is in, so placing is done on the text as
  // drawn; the estimate stands for the first paint (and the server's).
  const [measure, setMeasure] = useState<((text: string, font: string, spacing?: number) => number) | null>(null);
  useEffect(() => {
    let live = true;
    document.fonts.ready.then(() => {
      if (live) setMeasure(() => measuredWidth(getComputedStyle(document.body).fontFamily));
    });
    return () => {
      live = false;
    };
  }, []);
  const layout = labelPlaces(
    stars,
    ranked.map((r) => {
      const { text, mins } = labelText(r);
      const width = measure
        ? Math.ceil(measure(text, "700 12px") + (mins ? 4 + measure(mins, "600 12px") : 0)) + 2
        : labelWidth(text, mins);
      return { accountId: r.accountId, width };
    }),
    // The week still keeps names off where the goal line was: it fades
    // rather than vanishing, and nothing should sit under it as it goes.
    goalY,
    measure ? Math.ceil(measure(goalText, "700 11px", 0.88)) + 2 : Math.ceil(goalText.length * 9.4),
    skyWidth,
  );
  const labelAt = new Map(layout.labels.map((l) => [l.accountId, l]));

  function closeInvite() {
    setInviting(false);
    // So a reload or Back doesn't raise the sheet again.
    if (inviteOnArrival) router.replace(`/circles/${id}`, { scroll: false });
  }

  async function leave() {
    setBusy(true);
    const res = await fetch(`/api/circles/${id}/leave`, { method: "POST" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast("Couldn't leave. Try again.", { failed: true });
      return;
    }
    toast(`Left ${name}`);
    router.refresh();
    router.replace("/");
  }

  async function remove(who: Ranked) {
    setBusy(true);
    const res = await fetch(`/api/circles/${id}/remove`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId: who.accountId }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast("Couldn't remove. Try again.", { failed: true });
      return;
    }
    setRemoving(null);
    toast(`Removed ${who.name}`);
    router.refresh();
  }

  return (
    <div data-page className="page-push mx-auto max-w-2xl pb-12">
      {/* The sky. Pixel heights, not a ratio: the stars' labels need the same
          room on every phone, and a ratio gave a 375pt screen less sky for
          the same number of names. */}
      <div
        ref={skyRef}
        className="relative overflow-hidden transition-[height] duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)]"
        // The Qur'an tab has no stars to place: the sky draws up to its
        // title, so all 30 fit on one screen.
        style={{ height: juz ? QURAN_SKY : SKY_HEIGHT, background: "linear-gradient(#060b19, #0b1630 70%, #0e1d3a)" }}
      >
        <SkyDust />
        <div className="absolute top-[60px] right-5">
          <StreakMoon fraction={1} size={66} glow={0.6} />
        </div>

        <div className="relative z-10 flex items-center justify-between px-4 pt-1">
          <BackButton fallback="/" />
          <button
            type="button"
            onClick={() => setInviting(true)}
            className="flex h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 text-[14px] font-semibold backdrop-blur transition active:scale-[0.97]"
          >
            <UserPlus size={17} />
            Invite
          </button>
        </div>

        <div className="relative z-10 px-5 pt-3">
          {/* The title is the rename button, as a group chat's name is: the
              pencil says so, and the whole line is the 48px target. */}
          <h1 className="max-w-[calc(100%-96px)]">
            <button
              type="button"
              onClick={() => setRenaming(true)}
              aria-label={`Rename ${name}`}
              className="-mx-1 flex min-h-12 items-center gap-2 rounded-lg px-1 text-left text-[28px] leading-tight font-extrabold tracking-tight break-words transition active:opacity-60"
            >
              <span className="min-w-0 break-words">{name}</span>
              <Pencil size={17} className="shrink-0 text-[#b7c2cf]" aria-hidden />
            </button>
          </h1>
          {/* The switch the owner picked for Most listened; its first word
              sits on the title's left edge. */}
          <div className="flex items-center gap-3 text-[13px] text-[#b7c2cf]">
            <WordSwitch
              className="-ml-2.5"
              value={span}
              onPick={(v) => {
                setSpan(v);
                setSwitched(true);
              }}
              options={[
                { value: "today", label: "Today" },
                { value: "week", label: "This week" },
                ...(quran ? [{ value: "quran" as const, label: "Qur’an" }] : []),
              ]}
            />
            <LiveRefresh load={loadBoard} />
          </div>
          {/* No "No one has listened yet" here (the owner, Dec 17 2026: "u
              don't need" it on this screen); the zeros say it. Home's row
              still does (lib/circle-sky.ts). */}
        </div>

        {/* The goal: the viewer's own, as the streak is. Today only: on the
            week it fades out, since the week shows minutes and no goal. */}
        <div
          aria-hidden={week || juz}
          className={`absolute right-5 left-5 border-t border-dashed border-accent/45 transition-opacity duration-300 ${week || juz ? "opacity-0" : ""}`}
          style={{ top: yToPx(goalY) }}
        >
          <span
            className={`absolute text-[11px] font-bold whitespace-nowrap tracking-[0.08em] text-accent [text-shadow:0_1px_6px_#000] ${
              layout.goal.side === "right" ? "right-0" : ""
            }`}
            // The line starts 20px in, so the label's place on it is its x less that.
            style={{
              top: layout.goal.above ? -GOAL_OFF - 14 : GOAL_OFF,
              lineHeight: "14px",
              ...(layout.goal.side === "left" ? { left: layout.goal.box.x - 20 } : {}),
            }}
          >
            {goalText}
          </span>
        </div>

        {stars.map((s) => (
          <span
            key={s.accountId}
            aria-hidden
            className={`absolute block -translate-x-1/2 -translate-y-1/2 rounded-full transition-[top,scale] duration-700 ${juz ? "scale-0" : ""} ${s.kind === "dark" ? "" : "circle-star"}`}
            style={{
              left: `${s.x * 100}%`,
              top: yToPx(s.y),
              width: s.size,
              height: s.size,
              background: STAR_FILL[s.kind],
              boxShadow: STAR_GLOW[s.kind],
              opacity: s.kind === "dark" ? 0.5 : 1,
            }}
          />
        ))}
        {ranked.map((r) => {
          const at = labelAt.get(r.accountId);
          if (!at) return null;
          const { text, mins } = labelText(r);
          const dark = !mins;
          return (
            <span
              key={r.accountId}
              aria-hidden={juz}
              className="absolute text-center text-[12px] leading-4 font-bold whitespace-nowrap transition-[top,left,opacity] duration-300 [text-shadow:0_1px_6px_#000]"
              style={{ left: at.left, top: at.top, width: at.width, opacity: juz ? 0 : dark ? 0.5 : 1 }}
            >
              {text}
              {mins && <span className="ml-1 font-semibold text-[#b7c2cf]">{mins}</span>}
            </span>
          );
        })}

        <div
          aria-hidden
          className={`absolute right-0 bottom-0 left-0 border-t border-[#a0bee6]/25 transition-opacity duration-300 ${juz ? "opacity-0" : ""}`}
          style={{ height: WATER, background: "linear-gradient(#0d2040, #080d13)" }}
        />
        {/* With no water to end on, the sky fades into the page. */}
        <div
          aria-hidden
          className={`pointer-events-none absolute right-0 bottom-0 left-0 h-24 bg-gradient-to-b from-transparent to-bg transition-opacity duration-300 ${juz ? "" : "opacity-0"}`}
        />
      </div>

      {/* Keyed on the view, so switching fades the new order in rather than
          swapping every row in one frame. */}
      {juz && quran ? (
        <div key={span} style={{ animation: "wait-show 280ms ease-out" }}>
          <CircleQuranGrid
            circleId={id}
            quran={quran}
            people={ranked}
            onChange={(next) => {
              quranAt.current++;
              setRead({ from: drawnRanked, ranked: serverRanked, today, quran: next });
            }}
          />
        </div>
      ) : (
      <ol key={span} className="px-5" style={switched ? { animation: "wait-show 280ms ease-out" } : undefined}>
        {ranked.map((r) => (
          <li
            key={r.accountId}
            className={`flex h-16 items-center gap-3 border-b border-border last:border-0 ${r.me ? "-mx-5 bg-accent/[0.07] px-5" : ""}`}
          >
            <span
              className="w-5 text-center text-[15px] font-extrabold tabular-nums"
              style={{ color: r.rank === 1 && minutesOf(r.seconds) > 0 ? "#e8c26a" : "var(--color-muted)" }}
            >
              {r.rank}
            </span>
            {/* The picture and name open that member's profile: the people
                in a circle are friends (the owner, Dec 21 2026;
                lib/friends.ts). Your own row goes to your account. */}
            <PrefetchLink
              href={r.me ? "/account" : `/friend/${r.accountId}`}
              className="flex h-full min-w-0 flex-1 items-center gap-3 transition active:opacity-60"
            >
            <AccountPicture size={42} role={r.role as Role} name={r.name} avatar={parseAvatar(r.avatar)} />
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[16px] font-semibold">
              <span className="truncate">{r.me ? "You" : r.name}</span>
              {r.isNew && !r.me && (
                <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] leading-none font-bold tracking-[0.06em] text-accent uppercase">
                  New
                </span>
              )}
              {/* Met their own goal today; how long that goal is isn't sent. */}
              {r.metGoal && (
                <span
                  role="img"
                  aria-label="Goal met"
                  className="flex size-[17px] shrink-0 items-center justify-center rounded-full bg-accent text-black"
                >
                  <Check size={12} strokeWidth={3.2} />
                </span>
              )}
            </span>
            </PrefetchLink>
            <span className="text-[17px] font-extrabold tabular-nums">
              {listenParts(minutesOf(r.seconds)).map((p, i) => (
                <Fragment key={p.unit}>
                  {i > 0 && " "}
                  {p.value}
                  <span className="ml-0.5 text-[12px] font-semibold text-muted">{p.unit}</span>
                </Fragment>
              ))}
            </span>
            {canRemove && !r.me && (
              <button
                type="button"
                onClick={() => setRemoving(r)}
                aria-label={`Remove ${r.name}`}
                className="-mr-3 flex size-11 shrink-0 items-center justify-center text-muted transition active:opacity-60"
              >
                <MoreVertical size={19} />
              </button>
            )}
          </li>
        ))}
      </ol>
      )}

      {/* The week a day at a time, one tap away and only on the week (the
          owner's pick 2, Dec 10 2026: "just stats per day"; since Dec 11 a day at a time, weeks back to the start). */}
      {week && !alone && (
        <button
          type="button"
          onClick={() => setByDay(true)}
          className="mx-5 mt-1 flex min-h-13 w-[calc(100%-40px)] items-center justify-between border-t border-border text-[15px] font-semibold transition active:opacity-60"
        >
          {/* "Past days": the owner's pick, Dec 12 2026 (was Day by day, briefly Daily). */}
          Past days
          <ChevronRight size={18} className="text-muted" aria-hidden />
        </button>
      )}

      <div className="mt-6 space-y-3 px-5">
        {alone && (
          <button
            type="button"
            onClick={() => setInviting(true)}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-[15px] font-bold text-black transition active:scale-[0.98]"
          >
            <UserPlus size={18} />
            Invite friends
          </button>
        )}
        <button
          type="button"
          onClick={() => setLeaving(true)}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-border text-[15px] font-semibold text-red-400 transition active:scale-[0.98]"
        >
          <LogOut size={17} />
          Leave circle
        </button>
      </div>

      {byDay && <CircleDaysSheet circleId={id} weekRanked={weekRanked} today={today} onClose={() => setByDay(false)} />}
      {renaming && <RenameSheet id={id} name={name} onClose={() => setRenaming(false)} />}
      {inviting && <InviteSheet name={name} code={code} onClose={closeInvite} />}
      {removing && (
        <BottomSheet title={`Remove ${removing.name}?`} busy={busy} onClose={() => setRemoving(null)}>
          <div className="space-y-3 px-5 pb-3">
            <p className="text-[14px] text-muted">The invite link changes, so the old one stops working.</p>
            <button
              type="button"
              onClick={() => remove(removing)}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-red-500 text-[15px] font-bold text-white transition active:scale-[0.98] disabled:opacity-50"
            >
              Remove from circle
            </button>
            <button
              type="button"
              onClick={() => setRemoving(null)}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted"
            >
              Cancel
            </button>
          </div>
        </BottomSheet>
      )}
      {leaving && (
        <BottomSheet title={`Leave ${name}?`} busy={busy} onClose={() => setLeaving(false)}>
          <div className="space-y-3 px-5 pb-3">
            <p className="text-[14px] text-muted">
              {alone ? "You're the last one in it, so the circle goes too." : "You can join again with the invite link."}
            </p>
            <button
              type="button"
              onClick={leave}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-red-500 text-[15px] font-bold text-white transition active:scale-[0.98] disabled:opacity-50"
            >
              Leave circle
            </button>
            <button
              type="button"
              onClick={() => setLeaving(false)}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center rounded-full text-sm font-medium text-muted"
            >
              Cancel
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}

/** Text width by canvas, in the page's own font; `spacing` is letter-spacing in px. */
function measuredWidth(family: string) {
  const ctx = document.createElement("canvas").getContext("2d");
  return (text: string, font: string, spacing = 0) => {
    if (!ctx) return text.length * 9.4;
    ctx.font = `${font} ${family}`;
    return ctx.measureText(text).width + spacing * text.length;
  };
}

/** Down to just under the words Today, This week and Qur'an. */
const QURAN_SKY = 176;

export const STAR_FILL = { lead: "#e8c26a", me: "#34d399", lit: "#ffffff", dark: "#97a3b0" } as const;
export const STAR_GLOW = {
  lead: "0 0 22px 8px rgba(232,194,106,.55)",
  me: "0 0 16px 6px rgba(52,211,153,.5)",
  lit: "0 0 12px 4px rgba(255,255,255,.5)",
  dark: "none",
} as const;

/**
 * The far stars: fixed, so the sky is the same every visit. None on the
 * Today / This week row: the biggest sat at (40, 30), right after "This
 * week", and read as part of it (the owner, Dec 17 2026: "the star next to
 * this week is a little bothersome"); moved below the row.
 */
const DUST: [number, number, number][] = [
  [12, 18, 1], [72, 9, 1], [36, 43, 1.5], [88, 34, 1], [25, 52, 1], [60, 47, 1], [8, 70, 1.5],
  [93, 62, 1], [50, 15, 1], [33, 8, 1], [18, 38, 1], [79, 76, 1], [55, 66, 1], [4, 44, 1],
];

export function SkyDust() {
  return (
    <svg aria-hidden className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100">
      {DUST.map(([x, y, r], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={r * 0.22}
          fill="#fff"
          className="night-twinkle"
          style={{ animationDuration: `${3 + (i % 4)}s`, animationDelay: `-${i * 0.7}s` }}
        />
      ))}
    </svg>
  );
}
