"use client";

import { ChevronRight, Plus } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import { AccountPicture } from "@/components/account-avatar";
import { useNewCircle } from "@/components/circle-sheets";
import { parseAvatar } from "@/lib/account-identity";
import { MAX_CIRCLES } from "@/lib/circle-sky";
import type { CircleSummary } from "@/lib/circles";
import type { Role } from "@/lib/auth";

/**
 * Home's way into circles, under the streak: a row per circle with where you
 * stand today, or one row offering to start one. A row, not a section, so
 * "Pick up where you left off" keeps its place on the first screen.
 */
export default function CircleRows({ circles }: { circles: CircleSummary[] }) {
  const { ask, sheet } = useNewCircle();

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
            <span className="block truncate text-[12px] text-muted">Invite friends by link</span>
          </span>
          <ChevronRight size={20} className="shrink-0 text-muted" />
        </button>
        {sheet}
      </>
    );
  }

  return (
    <>
      <div className="space-y-2">
        {circles.map((c) => (
          <PrefetchLink
            key={c.id}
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
                {c.count <= 1 ? "Just you · Invite friends" : `You're ${ordinal(c.rank)} of ${c.count} today`}
              </span>
            </span>
            <ChevronRight size={20} className="shrink-0 text-muted" />
          </PrefetchLink>
        ))}
        {circles.length < MAX_CIRCLES && (
          <button
            type="button"
            onClick={ask}
            className="flex min-h-11 items-center gap-1.5 px-1 text-[13px] font-semibold text-muted"
          >
            <Plus size={15} />
            Start another circle
          </button>
        )}
      </div>
      {sheet}
    </>
  );
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}
