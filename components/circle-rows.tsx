"use client";

import { useCallback, useState } from "react";
import { usePollWhileHere } from "@/components/use-poll-while-here";
import { localDateKey } from "@/lib/local-date";
import { ChevronRight, Plus } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import PrefetchLink from "@/components/prefetch-link";
import { AccountPicture } from "@/components/account-avatar";
import { useNewCircle } from "@/components/circle-sheets";
import { parseAvatar } from "@/lib/account-identity";
import { MAX_CIRCLES, circleRowLine } from "@/lib/circle-sky";
import type { CircleSummary } from "@/lib/circles";
import type { Role } from "@/lib/auth";

/**
 * How often Home re-reads where you stand while it is on show: Home stays
 * mounted while you listen, and "You're 2nd of 5 today" was the place it
 * was drawn with (the owner, Dec 12 2026: a friend "knows he's first").
 * Half a minute, not the board's 15s: it is a line under the streak, and
 * the board itself is one tap away. usePollWhileHere stops asking on an
 * idle phone.
 */
const ROWS_EVERY_MS = 30_000;

/**
 * Home's way into circles, under the streak: the first circle with where you
 * stand today and a line for the rest, or one row offering to start one. A
 * row, not a section, so
 * "Pick up where you left off" keeps its place on the first screen.
 */
export default function CircleRows({ circles: drawn }: { circles: CircleSummary[] }) {
  const { ask, sheet } = useNewCircle();
  const [listing, setListing] = useState(false);
  // As last read; a new draw from the server (a refresh) replaces it.
  const [read, setRead] = useState<{ from: CircleSummary[]; circles: CircleSummary[] }>({ from: drawn, circles: drawn });
  const circles = read.from === drawn ? read.circles : drawn;
  const load = useCallback(() => {
    // Nothing to keep current on the "Start a circle" row.
    if (drawn.length === 0) return;
    fetch(`/api/circles?date=${localDateKey()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((list: CircleSummary[] | null) => {
        if (Array.isArray(list) && list.length > 0) setRead({ from: drawn, circles: list });
      })
      .catch(() => {});
  }, [drawn]);
  usePollWhileHere(load, ROWS_EVERY_MS);

  if (circles.length === 0) {
    // Your own picture and empty seats waiting for friends (D of
    // mockups/circle-row, the owner's pick, Nov 25 2026). It was an icon in
    // a circle, a label and a green "Start a circle" pill — "less AI" was
    // the ask. Built like a circle's own row below, so starting one changes
    // what fills the seats, not the shape of the row.
    return (
      <>
        <button
          type="button"
          onClick={ask}
          className="flex h-16 w-full items-center gap-3 rounded-2xl border border-[#1c2b3a] bg-[#0e1822] px-3.5 text-left transition active:scale-[0.99]"
        >
          <span aria-hidden className="flex shrink-0">
            <span className="rounded-full ring-2 ring-[#0e1822]">
              <AccountPicture size={30} />
            </span>
            {[0, 1].map((i) => (
              <span key={i} className="-ml-2 size-[30px] rounded-full border-[length:1.5px] border-dashed border-[color:#3a4a5c] bg-[#0e1822] ring-2 ring-[#0e1822]" />
            ))}
            <span className="-ml-2 flex size-[30px] items-center justify-center rounded-full border-[length:1.5px] border-[color:#3a4a5c] bg-[#0e1822] text-muted ring-2 ring-[#0e1822]">
              <Plus size={15} strokeWidth={2.4} />
            </span>
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[15px] font-bold">Start a circle</span>
            <span className="block truncate text-[12px] text-muted">Or join one with a code</span>
          </span>
          <ChevronRight size={20} className="shrink-0 text-muted" />
        </button>
        {sheet}
      </>
    );
  }

  const [first, ...rest] = circles;
  const canStart = circles.length < MAX_CIRCLES;

  return (
    <>
      <CircleRow circle={first} />
      {/* One line under the first circle, whatever the count: Home is the
          same height with one circle or five (3 of mockups/circle-home, the
          owner's pick, Nov 29 2026). A row each put five circles and a
          "Start another" link, 370px, between the streak and everything
          else. The rest open in a sheet, where starting another lives too. */}
      {rest.length > 0 ? (
        <button
          type="button"
          onClick={() => setListing(true)}
          className="flex min-h-11 w-full items-center gap-2 px-1.5 text-[13px] font-semibold text-muted transition active:opacity-60"
        >
          <span aria-hidden className="flex shrink-0">
            {rest.slice(0, 3).map((c, i) => {
              const m = c.top[0];
              return m ? (
                <span key={c.id} className="rounded-full ring-2 ring-bg" style={{ marginLeft: i ? -7 : 0 }}>
                  <AccountPicture size={22} role={m.role as Role} name={m.name} avatar={parseAvatar(m.avatar)} />
                </span>
              ) : null;
            })}
          </span>
          <span className="min-w-0 flex-1 truncate text-left">
            {rest.length} more {rest.length === 1 ? "circle" : "circles"}
          </span>
          <span className="flex shrink-0 items-center">
            See all
            <ChevronRight size={16} />
          </span>
        </button>
      ) : (
        canStart && (
          <button
            type="button"
            onClick={ask}
            className="flex min-h-11 items-center gap-1.5 px-1 text-[13px] font-semibold text-muted transition active:opacity-60"
          >
            <Plus size={15} />
            Start or join a circle
          </button>
        )
      )}
      {listing && (
        <BottomSheet usage="sheet:circles" title="Circles" onClose={() => setListing(false)}>
          <div className="space-y-2 px-4 pb-3">
            {circles.map((c) => (
              <CircleRow key={c.id} circle={c} />
            ))}
            {canStart && (
              <button
                type="button"
                onClick={() => {
                  setListing(false);
                  ask();
                }}
                className="flex h-12 w-full items-center gap-2 px-1.5 text-[14px] font-semibold text-muted transition active:opacity-60"
              >
                <Plus size={17} />
                Start or join a circle
              </button>
            )}
          </div>
        </BottomSheet>
      )}
      {sheet}
    </>
  );
}

/** One circle: its top three faces, its name, and where you stand today. */
function CircleRow({ circle: c }: { circle: CircleSummary }) {
  return (
    <PrefetchLink
      href={`/circles/${c.id}`}
      className="flex h-16 w-full items-center gap-3 rounded-2xl border border-[#1c2b3a] bg-[#0e1822] px-3.5 transition active:scale-[0.99]"
    >
      <span className="flex shrink-0">
        {c.top.map((m, i) => (
          <span key={m.accountId} className="rounded-full ring-2 ring-[#0e1822]" style={{ marginLeft: i ? -10 : 0 }}>
            <AccountPicture size={30} role={m.role as Role} name={m.name} avatar={parseAvatar(m.avatar)} />
          </span>
        ))}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[15px] font-bold">{c.name}</span>
        <span className="block truncate text-[12px] text-muted">
          {circleRowLine(c)}
        </span>
      </span>
      <ChevronRight size={20} className="shrink-0 text-muted" />
    </PrefetchLink>
  );
}

