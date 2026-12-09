"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Maximize2 } from "lucide-react";
import type { AyahTimelineData } from "@/components/follow-along";

/**
 * The Follow along card under the full player's controls: the ayah being
 * recited and its meaning, and nothing else.
 *
 * One ayah, the owner's pick 2 of three (Nov 30 2026,
 * mockups/follow-card-spacing/options.png). The card before it showed the
 * ayah before and the next as well, rolling on like Spotify's lyrics card
 * (pick 1 of mockups/follow-card, the same day); at 24px and no space
 * between them the three read as one block — the owner: "i don't like how
 * its overlapping ayahs … the text are so close". The full view is a tap
 * away for reading around it.
 *
 * The change from one ayah to the next ("make the transition really good"):
 * the old one lifts a little and is gone in 110ms, the next rises into its
 * place on the sheet curve starting 100ms in (`ayah-out`, `ayah-in` in
 * globals.css), so the two are never read through each other — crossed
 * evenly they were, as first open's steps once were; at 90ms one frame still
 * showed both, faint (Simulator, frame by frame). The 100ms is not a
 * late light: the ayat route serves every start 0.12s early, and between
 * ayat the card has already moved to the next one, unlit, so on a timeline
 * with pauses the change happens in the pause and only the light lands on
 * the voice, at once. The card's height eases to the new ayah's on the same
 * curve, so a long ayah after a short one opens the card rather than
 * jumping it.
 */

type Props = {
  timeline: AyahTimelineData;
  /** Index into `timeline.ayat` of the ayah to show. */
  focus: number;
  /** Whether that ayah is heard now; between ayat it is the next one, unlit. */
  lit: boolean;
  onOpen: () => void;
};

export default function FollowCard({ timeline, focus, lit, onOpen }: Props) {
  // The ayah shown and the one leaving, kept as state so the leaving one can
  // finish its way out. Moved on during render when `focus` changes (React's
  // pattern for state derived from a prop), so the new ayah is in the very
  // first frame that knows about it.
  //
  // The leaving ayah keeps the light it had: drawn unlit, it dropped from
  // white to dim in one frame before it began to fade (seen frame by frame
  // in the Simulator).
  const [shown, setShown] = useState<{ focus: number; lit: boolean; leaving: number | null; leavingLit: boolean; turn: number }>({
    focus,
    lit,
    leaving: null,
    leavingLit: false,
    turn: 0,
  });
  if (shown.focus !== focus) {
    setShown({ focus, lit, leaving: shown.focus, leavingLit: shown.lit, turn: shown.turn + 1 });
  } else if (shown.lit !== lit) {
    setShown({ ...shown, lit });
  }

  const boxRef = useRef<HTMLSpanElement>(null);
  const currentRef = useRef<HTMLSpanElement>(null);
  // The box takes the height of the ayah shown, set here rather than left to
  // layout: the leaving ayah sits over it out of flow, and a height in px is
  // what a transition can run between. Unset until first measured, and auto
  // to px is no transition, so the card opens at its size.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const current = currentRef.current;
    if (!box || !current) return;
    const fit = () => {
      box.style.height = `${current.offsetHeight}px`;
    };
    fit();
    // Amiri swapping in after the first paint, and the width settling, both
    // rewrap the ayah.
    const observer = new ResizeObserver(fit);
    observer.observe(current);
    return () => observer.disconnect();
  }, [shown.turn]);

  const ayah = timeline.ayat[focus];
  const label = ayah ? (ayah.ayah === 0 ? "Basmala" : `${timeline.surahName ?? "Ayah"} ${ayah.ayah}`) : "";
  const leaving = shown.leaving === null ? null : timeline.ayat[shown.leaving];

  return (
    <button
      data-usage="tap:follow"
      onClick={onOpen}
      className="relative mx-auto mt-6 block w-full max-w-sm shrink-0 overflow-hidden rounded-[20px] bg-[linear-gradient(165deg,#0d3a2c_0%,#0a2a21_55%,#0b1d19_100%)] px-[18px] pt-3.5 pb-3 text-left transition-transform duration-150 active:scale-[0.985]"
    >
      <span className="flex h-[30px] items-center gap-2">
        <span className="text-[13px] font-bold tracking-[0.02em]">Follow along</span>
        <span className="ml-auto text-xs font-medium text-text/60 tabular-nums">{label}</span>
        <span className="-mr-1.5 grid size-[30px] place-items-center rounded-full bg-black/25">
          <Maximize2 size={14} strokeWidth={2.4} />
        </span>
      </span>
      <span ref={boxRef} aria-hidden data-card-window className="ayah-height relative mt-2 block">
        {leaving && (
          <span
            key={`out-${shown.turn}`}
            className="ayah-out absolute inset-x-0 top-0 block"
            onAnimationEnd={() => setShown((s) => (s.turn === shown.turn ? { ...s, leaving: null } : s))}
          >
            <Ayah text={leaving.text} translation={leaving.translation} lit={shown.leavingLit} />
          </span>
        )}
        {ayah && (
          <span
            key={`in-${shown.turn}`}
            ref={currentRef}
            data-card-focus
            data-card-lit={lit || undefined}
            // The first ayah the card opens on is just there; only a change rises in.
            className={`block ${shown.turn > 0 ? "ayah-in" : ""}`}
          >
            <Ayah text={ayah.text} translation={ayah.translation} lit={lit} />
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * One ayah and its meaning. The light comes on at once and goes off with a
 * fade, as in the follow-along view: a fade-in is a delay the eye reads as
 * the light arriving late. Unlit is the next ayah waiting through a pause.
 */
function Ayah({ text, translation, lit }: { text: string; translation?: string | null; lit: boolean }) {
  return (
    <>
      <span
        dir="rtl"
        lang="ar"
        className={`block pt-1.5 text-center font-arabic text-[25px] leading-[2.05] ${
          lit ? "text-text" : "text-text/55 transition-colors duration-500"
        }`}
      >
        {text}
      </span>
      {translation && (
        <span
          className={`block px-1.5 pt-2 pb-1.5 text-center font-meaning text-[15px] leading-snug italic ${
            lit ? "text-text/72" : "text-text/45 transition-colors duration-500"
          }`}
        >
          {translation}
        </span>
      )}
    </>
  );
}
