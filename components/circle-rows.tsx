"use client";

import { ChevronRight, Plus, Users } from "lucide-react";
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
    return (
      <>
        <button
          type="button"
          onClick={ask}
          className="flex h-14 w-full items-center gap-3 rounded-2xl border border-[#1c2b3a] bg-[#0e1822] px-3.5 text-left transition active:scale-[0.99]"
        >
          <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-[#0b1630] text-[#e8c26a]">
            <Users size={17} />
          </span>
          <span className="min-w-0 flex-1 truncate text-[15px] font-bold">Listen with friends</span>
          <span className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-accent px-3.5 text-[13px] font-bold text-black">
            <Plus size={15} strokeWidth={2.6} />
            Start a circle
          </span>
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
