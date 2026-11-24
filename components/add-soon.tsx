"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { AddPicture, AvailableSoon, BARS } from "@/components/first-open-tour";

/**
 * A tester's Add tab: what adding your own recitation will do, a card at a
 * time, before it is theirs to use. The owner, Nov 23 2026, on the plain
 * "Coming soon" screen it replaced ("this just looks straight up AI"): cards
 * to go through, each a moving picture like the first-open tour's, saying
 * how it works.
 *
 * Every card is something the pipeline does today, for the owner: the gate
 * that refuses anything but the Qur'an (lib/detect-audio.ts), the surah and
 * ayat named from the audio and never from the caption (lib/detect-chain.ts),
 * the talk trim and the silences Skip breaks passes over (lib/talk-trim-guard,
 * lib/gap-skip.ts), and every ayah's start and end measured
 * (lib/forced-align.ts). Nothing here is a promise the code doesn't keep.
 *
 * The cards turn by themselves, by a swipe, or by a dot; a turn by hand
 * restarts the clock so the card you chose isn't taken away under you.
 */
const CARDS = [
  {
    picture: LinkPicture,
    title: "Paste a link, or pick a file",
    line: "YouTube, Instagram, TikTok, or a recording on your phone.",
  },
  {
    picture: GatePicture,
    title: "Only recitation gets in",
    line: "Layl listens first. Anything that isn't the Qur'an is turned away.",
  },
  {
    picture: AddPicture,
    title: "It names the surah and ayat",
    line: "From what it hears, not from the title. Nothing to type.",
  },
  {
    picture: CleanPicture,
    title: "The extra comes out",
    line: "Talk before and after is cut. Long silences are skipped.",
  },
  {
    picture: TimedPicture,
    title: "Every ayah, timed",
    line: "Where each one starts and ends, so you can follow along.",
  },
];

const CARD_MS = 6000;

export default function AddSoon() {
  const [card, setCard] = useState(0);
  // Bumped by a turn by hand, so the clock starts again from that card.
  const [manual, setManual] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => setCard((c) => (c + 1) % CARDS.length), CARD_MS);
    return () => window.clearInterval(timer);
  }, [manual]);
  const go = (i: number) => {
    setCard((i + CARDS.length) % CARDS.length);
    setManual((m) => m + 1);
  };

  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerUp = (e: React.PointerEvent) => {
    const from = swipe.current;
    swipe.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(e.clientY - from.y) * 1.5) return;
    go(card + (dx < 0 ? 1 : -1));
  };

  const { picture: Picture, title, line } = CARDS[card];
  return (
    <div
      className="mx-auto flex min-h-[calc(100dvh-10rem)] w-full max-w-md touch-pan-y flex-col px-5 pt-[calc(1.25rem+env(safe-area-inset-top))]"
      onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (swipe.current = null)}
    >
      <AvailableSoon />
      <h1 className="mt-3 text-[32px] leading-[1.05] font-black tracking-[-0.03em]">Add your own recitations</h1>

      <div key={card} className="tour-in flex flex-1 flex-col">
        <div className="flex min-h-[300px] flex-1 items-center justify-center py-4">
          <Picture />
        </div>
        <p className="text-xs font-bold tracking-[0.14em] text-accent tabular-nums">
          {card + 1} / {CARDS.length}
        </p>
        <h2 className="mt-1 text-[22px] leading-tight font-extrabold tracking-[-0.02em]">{title}</h2>
        <p className="mt-1.5 min-h-[2.75rem] text-[15px] leading-snug text-muted">{line}</p>
      </div>

      <div className="mt-2 mb-4 flex justify-center">
        {CARDS.map((c, i) => (
          <button
            key={c.title}
            type="button"
            onClick={() => go(i)}
            aria-label={`${i + 1}: ${c.title}`}
            aria-current={i === card}
            className="flex h-11 w-11 items-center justify-center"
          >
            <span className={`h-1.5 rounded-full transition-all ${i === card ? "w-5 bg-accent" : "w-1.5 bg-border"}`} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** A link typing itself into a field, and where links can come from. */
function LinkPicture() {
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="flex h-12 w-[270px] items-center rounded-full border border-border bg-surface px-4">
        <span className="add-type overflow-hidden font-mono text-[13px] whitespace-nowrap text-text">
          instagram.com/reel/C9x…
        </span>
        <span className="add-caret ml-0.5 h-4 w-[2px] bg-accent" />
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {["YouTube", "Instagram", "TikTok", "Your files"].map((s, i) => (
          <span
            key={s}
            className="add-chip rounded-full bg-surface-2 px-3 py-1.5 text-[13px] font-semibold text-text"
            style={{ animationDelay: `${300 + i * 120}ms` }}
          >
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Its sound swept, and the verdict: the Qur'an, so it's let in. */
function GatePicture() {
  return (
    <div className="flex flex-col items-center gap-7">
      <div aria-hidden className="relative overflow-hidden px-1.5">
        <div className="flex h-[72px] items-center gap-[3px]">
          {BARS.map((h, i) => (
            <span key={i} className="w-1 rounded-full bg-[#2a3644]" style={{ height: h }} />
          ))}
        </div>
        <span className="tour-scan absolute inset-y-0 w-[30%] bg-linear-to-r from-transparent via-accent/20 to-transparent" />
      </div>
      <span className="tour-reveal-late flex items-center gap-2 rounded-full bg-accent/12 py-2 pr-4 pl-2 text-[15px] font-bold text-accent">
        <span className="flex size-6 items-center justify-center rounded-full bg-accent text-black">
          <Check size={15} strokeWidth={3} />
        </span>
        Qur&apos;an recitation
      </span>
    </div>
  );
}

/**
 * A recording laid out in a strip, talk at the front and a long silence in
 * the middle, which fold away and leave the recitation joined up.
 */
function CleanPicture() {
  const recite = (n: number, from: number) =>
    BARS.slice(from, from + n).map((h, i) => (
      <span key={i} className="w-[3px] shrink-0 rounded-full bg-accent" style={{ height: Math.round(h * 0.75) }} />
    ));
  return (
    <div aria-hidden className="flex h-[110px] w-[290px] items-center justify-center whitespace-nowrap">
      <span className="add-fold flex h-full shrink-0 flex-col items-center justify-center gap-2 overflow-hidden" style={{ width: "26%" }}>
        <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">Talk</span>
        <span className="flex h-12 items-center gap-[3px]">
          {[14, 22, 10, 26, 18, 12, 24, 16].map((h, i) => (
            <span key={i} className="w-[3px] rounded-full bg-[#3a4756]" style={{ height: h }} />
          ))}
        </span>
      </span>
      <span className="flex h-12 shrink-0 items-center gap-[3px] px-1">{recite(11, 0)}</span>
      <span className="add-fold flex h-full shrink-0 flex-col items-center justify-center gap-2 overflow-hidden" style={{ width: "24%" }}>
        <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">Silence</span>
        <span className="flex h-12 w-full items-center px-2">
          <span className="h-[2px] w-full rounded-full bg-[#2a3644]" />
        </span>
      </span>
      <span className="flex h-12 shrink-0 items-center gap-[3px] px-1">{recite(11, 12)}</span>
    </div>
  );
}

/** Where each ayah begins, dropped on the recording as a playhead passes it. */
const MARKS = [0.06, 0.29, 0.5, 0.74];
const TIMED_MS = 5000;

function TimedPicture() {
  const [p, setP] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = window.setTimeout(() => setP(0.6), 0);
      return () => window.clearTimeout(t);
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      setP(((now - start) % TIMED_MS) / TIMED_MS);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  const lit = MARKS.filter((m) => p >= m).length;
  return (
    <div aria-hidden className="flex flex-col items-center gap-5">
      <div className="relative w-[290px] pt-9">
        {MARKS.map((m, i) => (
          <span
            key={m}
            className={`absolute top-0 flex flex-col items-center transition-all duration-300 ${p >= m ? "opacity-100" : "translate-y-1 opacity-0"}`}
            style={{ left: `${m * 100}%`, transform: "translateX(-50%)" }}
          >
            <span
              className={`flex size-6 items-center justify-center rounded-full text-[11px] font-bold ${i === lit - 1 ? "bg-accent text-black" : "bg-surface-2 text-text"}`}
            >
              {i + 1}
            </span>
            <span className={`h-[86px] w-px ${i === lit - 1 ? "bg-accent" : "bg-white/20"}`} />
          </span>
        ))}
        <div className="flex h-[72px] items-center justify-between">
          {BARS.map((h, i) => (
            <span
              key={i}
              className={`w-1 rounded-full ${i / BARS.length < p ? "bg-accent" : "bg-[#2a3644]"}`}
              style={{ height: h }}
            />
          ))}
        </div>
        <span className="absolute bottom-0 h-[72px] w-[2px] rounded-full bg-text" style={{ left: `${p * 100}%` }} />
      </div>
      <p className="h-5 text-[15px] font-semibold tabular-nums">
        {lit > 0 ? (
          <>
            Ayah {lit} <span className="font-medium text-muted">· starts {formatTime(MARKS[lit - 1] * 74)}</span>
          </>
        ) : (
          <span className="text-muted">Listening…</span>
        )}
      </p>
    </div>
  );
}

function formatTime(seconds: number) {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
