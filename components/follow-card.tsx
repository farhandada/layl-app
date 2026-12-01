"use client";

import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { Maximize2 } from "lucide-react";
import type { AyahTimelineData } from "@/components/follow-along";

/**
 * The Follow along card under the full player's controls: the ayah before
 * (dim), the one being recited with its meaning, and the next (dim), rolling
 * on as the recitation goes — the way Spotify's lyrics card shows the line
 * being sung. The owner's pick 1 of four (Nov 30 2026,
 * mockups/follow-card/options.png); it replaced a flat grey card with one
 * Arabic line that read as a settings row.
 *
 * Every ayah is one size and light is the only difference, as in the
 * follow-along view (decisions.md, "Follow-along UI"): a lit line that grew
 * would rewrap and shove its neighbours on every change.
 *
 * The roll is not a CSS transition. The meaning opening under the new ayah
 * and closing under the old one moves the lines while the roll runs, so a
 * transform worked out once, at the start, lands in the wrong place and then
 * jumps. Instead each frame reads where the ayah in focus actually is and
 * eases toward it (`followFrame`), so the roll and the opening meaning finish
 * together with nothing to correct at the end.
 */

/** Where the top of the ayah in focus rests, in px from the top of the window:
 * one 24px line at 1.75 (42px) of the ayah before shows above it. */
export const ANCHOR_PX = 46;
/** The window's height. One line before, the ayah in focus with two lines of
 * meaning, and the start of the next all fit; a long ayah runs on under the
 * bottom fade, and the full view is a tap away. */
const WINDOW_PX = 196;
/** Easing time constant. 120ms reaches 98% in about half a second, the length
 * of the sheet curve's rise (480ms), so the card moves like the sheets do. */
const EASE_MS = 120;
/** Keep reading the layout this long after a change: the meaning's open and
 * close (420ms below) has to finish under the roll. */
const FOLLOW_MS = 700;

type Props = {
  timeline: AyahTimelineData;
  /** Index into `timeline.ayat` of the ayah to centre on. */
  focus: number;
  /** Whether that ayah is heard now; between ayat it is the next one, unlit. */
  lit: boolean;
  onOpen: () => void;
};

export default function FollowCard({ timeline, focus, lit, onOpen }: Props) {
  const columnRef = useRef<HTMLDivElement>(null);
  // Outside React: written every frame, and a re-render must not reset it.
  // `focus` lives here too: a roll already under way when the ayah changes
  // carries on toward the new one, so it must not keep the old one it was
  // started with (it did, and the card stayed on the Basmala).
  const roll = useRef({ y: 0, placed: false, raf: 0, last: 0, until: 0, focus });

  const ayah = timeline.ayat[focus];
  const label = ayah ? (ayah.ayah === 0 ? "Basmala" : `${timeline.surahName ?? "Ayah"} ${ayah.ayah}`) : "";

  // Before paint, so the card's first frame is already on its ayah rather
  // than showing the top of the surah and rolling down to it.
  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column) return;
    const state = roll.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    state.focus = focus;

    const targetOf = () => {
      const el = column.querySelector<HTMLElement>(`[data-card-ayah="${state.focus}"]`);
      return el ? ANCHOR_PX - el.offsetTop : state.y;
    };
    const place = (y: number) => {
      state.y = y;
      column.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    };

    const target = targetOf();
    // A first placing, a seek more than a window away, or reduced motion:
    // there, not a long scroll through ayat nobody asked to see.
    if (!state.placed || reduce || Math.abs(target - state.y) > WINDOW_PX * 2) {
      state.placed = true;
      place(target);
      if (reduce) return;
    }

    const followFrame = (now: number) => {
      const dt = state.last ? Math.min(64, now - state.last) : 16;
      state.last = now;
      const to = targetOf();
      const gap = to - state.y;
      place(Math.abs(gap) < 0.3 ? to : state.y + gap * (1 - Math.exp(-dt / EASE_MS)));
      if (now < state.until || Math.abs(to - state.y) >= 0.3) {
        state.raf = requestAnimationFrame(followFrame);
      } else {
        state.raf = 0;
        state.last = 0;
      }
    };
    state.until = performance.now() + FOLLOW_MS;
    if (!state.raf) {
      state.last = 0;
      state.raf = requestAnimationFrame(followFrame);
    }
  }, [focus]);

  // Fonts arriving (Amiri swaps in after first paint) and the card's width
  // settling both rewrap the lines; land on the ayah again without a roll.
  useEffect(() => {
    const column = columnRef.current;
    if (!column) return;
    const state = roll.current;
    const observer = new ResizeObserver(() => {
      if (state.raf) return;
      const el = column.querySelector<HTMLElement>(`[data-card-ayah="${focus}"]`);
      if (!el) return;
      state.y = ANCHOR_PX - el.offsetTop;
      column.style.transform = `translate3d(0, ${state.y.toFixed(2)}px, 0)`;
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, [focus]);

  useEffect(() => {
    const state = roll.current;
    return () => {
      if (state.raf) cancelAnimationFrame(state.raf);
      state.raf = 0;
    };
  }, []);

  return (
    <button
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
      <span
        aria-hidden
        data-card-window
        className="relative mt-1 block overflow-hidden"
        style={{
          height: WINDOW_PX,
          maskImage: "linear-gradient(transparent 0, #000 22%, #000 74%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(transparent 0, #000 22%, #000 74%, transparent 100%)",
        }}
      >
        <span ref={columnRef} data-card-column className="block will-change-transform">
          <Lines timeline={timeline} focus={focus} lit={lit} />
        </span>
      </span>
    </button>
  );
}

/** The lines, re-rendered only when the ayah in focus or its light changes —
 * not on each of the four `timeupdate`s a second. */
const Lines = memo(function Lines({ timeline, focus, lit }: Omit<Props, "onOpen">) {
  return (
    <>
      {timeline.ayat.map((a, i) => {
        const here = i === focus;
        const tone = here ? (lit ? "text-text" : "text-text/55") : i < focus ? "text-text/28" : "text-text/38";
        return (
          <span
            key={`${i}-${a.ayah}`}
            data-card-ayah={i}
            data-card-focus={here || undefined}
            data-card-lit={(here && lit) || undefined}
            className="block text-center"
          >
            <span
              dir="rtl"
              lang="ar"
              className={`block font-arabic text-[24px] leading-[1.75] transition-colors duration-500 ${tone}`}
            >
              {a.text}
            </span>
            {a.translation && (
              // Opens under the ayah in focus by animating the row from 0fr to
              // 1fr: its height, which no plain CSS transition can reach.
              <span
                className="grid transition-[grid-template-rows,opacity] duration-[420ms] ease-[cubic-bezier(0.32,0.72,0,1)]"
                style={{ gridTemplateRows: here ? "1fr" : "0fr", opacity: here ? (lit ? 0.72 : 0.45) : 0 }}
              >
                <span className="min-h-0 overflow-hidden">
                  <span className="block px-1 pb-2.5 font-meaning text-[15px] italic leading-snug text-text">
                    {a.translation}
                  </span>
                </span>
              </span>
            )}
          </span>
        );
      })}
    </>
  );
});
