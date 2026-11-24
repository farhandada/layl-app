"use client";

import { AccountPicture } from "@/components/account-avatar";
import { parseAvatar } from "@/lib/account-identity";
import type { RankedTester } from "@/lib/testers";

/**
 * Settings → Testers' "Most listening": the week's top three on a podium,
 * everyone after as rows. Order and place only — `rankTestersByListening`
 * hands over no figure, by the owner's ask (Nov 24 2026), so the steps are
 * fixed heights that say first, second, third and nothing about by how much.
 *
 * The first design was a plain numbered list; the owner asked for a better
 * one. Each person is drawn with the picture they chose for themselves, so
 * it reads as people rather than a table. Gold is the leader's colour as on a
 * circle's board (components/circle-board.tsx).
 */
const PLACES = [
  { medal: "#E8C468", step: 76, picture: 72 },
  { medal: "#C9D1D9", step: 52, picture: 56 },
  { medal: "#D29A6C", step: 36, picture: 56 },
] as const;

export default function TestersRanking({ ranking }: { ranking: RankedTester[] }) {
  const podium = ranking.slice(0, 3);
  const rest = ranking.slice(3);
  // Second, first, third, left to right: the winner in the middle and highest.
  const order = [1, 0, 2].filter((i) => i < podium.length);

  return (
    <section className="mb-10" aria-label="Most listening this week">
      <div className="mb-5 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Most listening</h2>
        <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted">This week</span>
      </div>

      <ol className="grid grid-cols-3 items-end gap-2">
        {order.map((i) => {
          const who = podium[i];
          const place = PLACES[i];
          return (
            <li
              key={`${i}-${who.name}`}
              // A podium of fewer than three keeps its own column, so one
              // tester is still first in the middle rather than shoved left.
              className={`flex min-w-0 flex-col items-center ${podium.length < 3 && i === 0 ? "col-start-2" : ""}`}
              aria-label={`${ordinal(i + 1)}: ${who.name}`}
            >
              <span
                className="rounded-full p-[3px]"
                style={{ boxShadow: `0 0 0 2px ${place.medal}, 0 0 ${i === 0 ? 28 : 14}px ${place.medal}55` }}
              >
                <AccountPicture size={place.picture} role="listener" name={who.name} avatar={parseAvatar(who.avatar)} />
              </span>
              <span className="mt-3 w-full truncate text-center text-sm font-semibold">{who.name}</span>
              <span
                className="mt-2.5 flex w-full items-start justify-center rounded-t-xl pt-2 text-lg font-bold tabular-nums"
                style={{
                  height: place.step,
                  color: place.medal,
                  background: `linear-gradient(to bottom, ${place.medal}33, ${place.medal}08)`,
                  borderTop: `1px solid ${place.medal}66`,
                }}
                aria-hidden
              >
                {i + 1}
              </span>
            </li>
          );
        })}
      </ol>

      {rest.length > 0 && (
        <ol start={4} className="mt-1 divide-y divide-border/60 border-t border-border/60">
          {rest.map((who, k) => (
            <li key={`${k}-${who.name}`} className="flex min-h-14 items-center gap-3 px-1">
              <span className="w-6 text-center text-sm font-semibold text-muted tabular-nums">{k + 4}</span>
              <AccountPicture size={36} role="listener" name={who.name} avatar={parseAvatar(who.avatar)} />
              <span className="truncate text-[15px]">{who.name}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ordinal(n: number): string {
  return n === 1 ? "First" : n === 2 ? "Second" : "Third";
}
