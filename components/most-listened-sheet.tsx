"use client";

import { useState, type CSSProperties } from "react";
import BottomSheet from "@/components/bottom-sheet";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import WordSwitch from "@/components/word-switch";
import { listenTime } from "@/lib/listen-time";

/** What a row or a pedestal draws of a reciter (app/(app)/page.tsx, `ranked`). */
export type RankedReciter = {
  id: string;
  name: string;
  photoUrl: string | null;
  /** Left out on a friend's profile, which names the order and never the time (lib/friends.ts). */
  minutesListened?: number;
};

type Span = "month" | "all";

const MEDALS = ["var(--color-gold)", "var(--color-silver)", "var(--color-bronze)"];
/** Second, first, third: how a pedestal stands, left to right. */
const STAND = [1, 0, 2];
/** Each block's height, first to third, and its numeral's size. */
const BLOCKS = [
  { height: 92, numeral: 32 },
  { height: 66, numeral: 26 },
  { height: 46, numeral: 22 },
];
/** The blocks rise third, second, first, this far apart. */
const STEP_MS = 70;

/**
 * Most listened's "See all": the whole ranking as a sheet over Home, first
 * to third on a pedestal and everyone after them listed under it.
 *
 * It was a link to the Account screen's row of faces. The owner (Dec 4 2026):
 * "it's not very clean… it's like a list", and asked for a pop-up with "1 2 3
 * on… a pedestal". Of three drawn (mockups/most-listened/options.png) they
 * picked 2, this sheet, over Home's card growing into a centred card and a
 * small square card of the three alone; On repeat's See all had become a
 * sheet the same day (components/on-repeat-sheet.tsx), and two See alls a
 * thumb apart open the same way. A podium in place of Home's own card was
 * turned down on Nov 26; that card is untouched, and this is behind it.
 *
 * Both lists come with Home, so the sheet opens on the tap and the switch
 * has nothing to wait for. Every figure is the signed-in account's own.
 */
export default function MostListenedSeeAll({
  month,
  allTime,
}: {
  month: RankedReciter[];
  allTime: RankedReciter[];
}) {
  const [open, setOpen] = useState(false);
  const [span, setSpan] = useState<Span>("month");
  // The first showing waits for the sheet to be on its way up; a list
  // switched to has no sheet to wait for.
  const [switched, setSwitched] = useState(false);
  const list = span === "month" ? month : allTime;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSpan("month");
          setSwitched(false);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        // The same 48px target and look as the See all links beside the
        // other headings (app/(app)/page.tsx, SectionHeading).
        className="-my-3 -mr-2 flex min-h-12 shrink-0 items-center px-2 text-sm text-muted hover:text-text"
      >
        See all
      </button>
      {open && (
        <BottomSheet
      usage="sheet:most-listened"
          title="Most listened"
          onClose={() => setOpen(false)}
          header={
            <div className="flex items-center justify-between gap-3 pt-1 pr-3 pb-4 pl-5">
              <h2 className="text-[22px] font-bold tracking-tight">Most listened</h2>
              {/* Two words and a green line under the one showing: the owner's
                  pick of three (Dec 4 2026), after a solid green pill was
                  turned down; the same switch as a circle's Today / This week.
                  The month is named by the phone's own clock, as the server's
                  month is (the time-zone cookie); drawn only after a tap, so
                  there is no server copy to differ. */}
              <WordSwitch
                value={span}
                options={[
                  { value: "month", label: new Date().toLocaleString("en", { month: "long" }) },
                  { value: "all", label: "All time" },
                ]}
                onPick={(next) => {
                  if (next === span) return;
                  setSwitched(true);
                  setSpan(next);
                }}
              />
            </div>
          }
        >
          {/* Both lists stand in one cell, the one not showing unseen and
              out of reach: the sheet is as tall as the longer from the
              start. Grown on the switch, it took the switch out from under
              the thumb that had just pressed it (4pt in the Simulator, with
              a height guessed from the row count). The one showing is keyed,
              so a list switched to rises in as the first did. */}
          <div className="grid">
            <div aria-hidden="true" inert className="invisible col-start-1 row-start-1">
              <Ranking list={span === "month" ? allTime : month} wait={0} />
            </div>
            <div key={span} className="col-start-1 row-start-1">
              <Ranking list={list} wait={switched ? 0 : 100} />
            </div>
          </div>
        </BottomSheet>
      )}
    </>
  );
}

/**
 * First to third on the pedestal, everyone after them listed under it. A
 * friend's profile draws this too (app/(app)/friend/[id]/page.tsx), with no
 * times and with `glint`: one gold flare round first place as it lands.
 */
export function Ranking({ list, wait, glint = false }: { list: RankedReciter[]; wait: number; glint?: boolean }) {
  const top = list.slice(0, 3);
  const rest = list.slice(3);
  return (
    <>
      <div className="flex items-end px-3">
        {STAND.filter((i) => i < top.length).map((i) => (
          <Pedestal key={top[i].id} reciter={top[i]} place={i} wait={wait + (2 - i) * STEP_MS} glint={glint && i === 0} />
        ))}
      </div>
      {rest.length > 0 && (
        <ul className="border-t border-border">
          {rest.map((reciter, i) => (
            <li
              key={reciter.id}
              className="podium-up border-b border-border/60 last:border-b-0"
              style={{ "--d": `${wait + 220 + i * 35}ms` } as CSSProperties}
            >
              <PrefetchLink
                href={`/reciter/${reciter.id}`}
                className="flex min-h-[58px] items-center gap-3 px-4 active:bg-surface-2/40"
              >
                <span className="w-6 shrink-0 text-center text-sm font-semibold text-muted tabular-nums">
                  {i + 4}
                </span>
                <ReciterAvatar
                  name={reciter.name}
                  src={reciter.photoUrl}
                  className="aspect-square w-10 shrink-0 rounded-full"
                />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{reciter.name}</span>
                {reciter.minutesListened !== undefined && (
                  <span className="shrink-0 text-xs text-muted">{listenTime(reciter.minutesListened)}</span>
                )}
              </PrefetchLink>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** One reciter standing on their block; the whole column opens their page. */
function Pedestal({ reciter, place, wait, glint }: { reciter: RankedReciter; place: number; wait: number; glint: boolean }) {
  const medal = MEDALS[place];
  const first = place === 0;
  const lands = { "--d": `${wait + 90}ms` } as CSSProperties;
  return (
    <PrefetchLink
      href={`/reciter/${reciter.id}`}
      data-spring
      // First is given a little more of the row: the longest names in the
      // library ("Mohammed Siddiq Al-Minshawi") sit on two lines there.
      className={`flex min-w-0 flex-col items-center text-center ${first ? "flex-[1.22]" : "flex-1"}`}
    >
      <span className="podium-up relative shrink-0 rounded-full p-[2.5px]" style={{ ...lands, background: medal }}>
        {glint && <span aria-hidden="true" className="podium-glint" style={{ "--d": `${wait + 420}ms` } as CSSProperties} />}
        <ReciterAvatar
          name={reciter.name}
          src={reciter.photoUrl}
          priority
          className={`aspect-square rounded-full border-[2.5px] border-surface ${first ? "w-[74px]" : "w-14"}`}
        />
      </span>
      <span
        className={`podium-up mt-2 px-0.5 leading-tight font-semibold text-balance ${first ? "text-[13.5px]" : "text-[12.5px]"}`}
        style={lands}
      >
        {/* A name breaks between its words, never at a hyphen inside one
            ("Al-" alone on a line). */}
        {reciter.name.split(" ").flatMap((word, i) => [
          i > 0 ? " " : "",
          <span key={i} className="whitespace-nowrap">
            {word}
          </span>,
        ])}
      </span>
      {reciter.minutesListened !== undefined && (
        <span className="podium-up mt-0.5 text-xs text-muted" style={lands}>
          {listenTime(reciter.minutesListened)}
        </span>
      )}
      <span
        aria-hidden="true"
        className="podium-block mt-2.5 grid w-[calc(100%-6px)] justify-center rounded-t-xl pt-2 leading-none font-extrabold tabular-nums"
        style={
          {
            "--d": `${wait}ms`,
            height: BLOCKS[place].height,
            fontSize: BLOCKS[place].numeral,
            color: medal,
            background: `linear-gradient(color-mix(in srgb, ${medal} 20%, var(--color-surface-2)), var(--color-surface-2) 78%)`,
            boxShadow: `inset 0 2px 0 color-mix(in srgb, ${medal} 70%, transparent)`,
          } as CSSProperties
        }
      >
        {place + 1}
      </span>
    </PrefetchLink>
  );
}
