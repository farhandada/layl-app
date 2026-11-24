"use client";

import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import HammerSoon from "@/components/hammer-soon";
import { BARS } from "@/components/first-open-tour";

/**
 * A tester's Add tab: how adding your own recitation will work, before it is
 * theirs to use.
 *
 * Three steps down one line, all on the screen at once (A of three mock-ups,
 * Nov 24 2026). It was five cards that turned by themselves every six
 * seconds; the owner found it "a little bit too much", and a card turning
 * under you took the explanation away before it was read ("it goes to the
 * other page"). They asked for arrows and connectors, simple and condensed,
 * and for the motion to be solid — so the line itself is what moves: green
 * runs down it a step at a time, and each step acts itself out as it lights
 * (the link types in; the sound is heard and the surah named; the
 * recitation plays and its ayat light). Then it starts again.
 *
 * Each step is still something the pipeline does today, for the owner:
 * links and uploads (lib/import-pipeline.ts, lib/upload-pipeline.ts), the
 * Qur'an-only gate and the surah and ayat named from the audio
 * (lib/detect-audio.ts, lib/detect-chain.ts), and every ayah timed for
 * follow-along (lib/forced-align.ts). The talk trim is real too and is left
 * out on purpose: "Talk cut out" was the owner's example of a line that
 * isn't clear.
 */
const STEPS = [
  { title: "Paste a link", line: "YouTube, Instagram, TikTok, or a file", picture: LinkStep },
  { title: "Layl listens", line: "Qur'an only. It names the surah and ayat.", picture: ListenStep },
  { title: "Ready to play", line: "Follow along, ayah by ayah.", picture: PlayStep },
];

/** How long each step stays lit; the last holds longer, being the payoff. */
const STEP_MS = [2600, 3000, 4200];

type StepState = "next" | "on" | "done";

export default function AddSoon() {
  // `run` counts loops, so each time round every picture remounts and
  // starts its motion from the top. With less motion asked for, all three
  // steps simply show done.
  const [{ active, run }, setPhase] = useState({ active: 0, run: 0 });
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = window.setTimeout(() => setPhase({ active: STEPS.length, run: 0 }), 0);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(
      () =>
        setPhase((p) =>
          p.active + 1 < STEPS.length ? { active: p.active + 1, run: p.run } : { active: 0, run: p.run + 1 },
        ),
      STEP_MS[Math.min(active, STEPS.length - 1)],
    );
    return () => window.clearTimeout(t);
  }, [active, run]);

  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-8">
      <HammerSoon size={120} />
      <h1 className="mt-4 text-[30px] leading-[1.05] font-black tracking-[-0.03em]">Add your own recitations</h1>

      <ol className="mt-6">
        {STEPS.map(({ title, line, picture: Picture }, i) => {
          const state: StepState = i < active ? "done" : i === active ? "on" : "next";
          const last = i === STEPS.length - 1;
          return (
            <li key={title} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3.5">
              <div className="flex flex-col items-center">
                <span
                  className={`relative flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold transition-colors duration-300 ${
                    state === "next" ? "border-2 border-border text-muted" : "bg-accent text-black"
                  }`}
                >
                  {state === "on" && <span key={run} aria-hidden className="add-ping absolute inset-0 rounded-full bg-accent" />}
                  {i + 1}
                </span>
                {!last && (
                  <span aria-hidden className="relative mt-1.5 w-0.5 flex-1 overflow-hidden rounded-full bg-border">
                    <span
                      className={`absolute inset-x-0 top-0 bg-accent transition-[height] ease-in-out ${
                        state === "done" ? "h-full duration-500" : "h-0 duration-200"
                      }`}
                    />
                  </span>
                )}
                {!last && (
                  <svg aria-hidden width="12" height="8" viewBox="0 0 12 8" className="-mt-px mb-1">
                    <path
                      d="M1 1l5 5 5-5"
                      fill="none"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={`transition-colors delay-300 duration-200 ${state === "done" ? "stroke-accent" : "stroke-border"}`}
                    />
                  </svg>
                )}
              </div>
              <div className={last ? "" : "pb-5"}>
                <h2 className="mt-0.5 text-[17px] leading-tight font-extrabold tracking-[-0.01em]">{title}</h2>
                <p className="mt-0.5 mb-3 text-[14px] leading-snug text-muted">{line}</p>
                <Picture key={`${run}-${state}`} state={state} />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const card = "rounded-[14px] border border-border bg-surface";

/** The link typing itself in. */
function LinkStep({ state }: { state: StepState }) {
  return (
    <div aria-hidden className={`${card} flex h-[44px] items-center gap-2 px-3`}>
      <Link2 size={16} className="shrink-0 text-muted" />
      <span
        className={`overflow-hidden font-mono text-[12.5px] whitespace-nowrap ${state === "on" ? "add-type" : ""} ${
          state === "next" ? "max-w-0" : ""
        }`}
      >
        instagram.com/reel/C9x…
      </span>
      {state === "on" && <span className="add-caret h-4 w-0.5 shrink-0 bg-accent" />}
    </div>
  );
}

/** The sound swept as it is heard, then the surah and the ayat it is. */
function ListenStep({ state }: { state: StepState }) {
  const bars = BARS.slice(0, 26);
  return (
    <div aria-hidden className={`${card} flex items-center gap-3.5 p-3.5`}>
      <div className="relative flex h-10 min-w-0 flex-1 items-center gap-[2px] overflow-hidden">
        {bars.map((h, i) => (
          <span
            key={i}
            className={`w-[3px] shrink-0 rounded-full ${state === "next" ? "bg-[#2a3644]" : "bg-accent"} ${
              state === "on" ? "add-bar" : ""
            }`}
            style={{ height: Math.round(h * 0.62), animationDelay: `${i * 34}ms` }}
          />
        ))}
      </div>
      <div className="flex w-[84px] shrink-0 flex-col items-end">
        <span
          dir="rtl"
          lang="ar"
          className={`font-arabic text-[24px] leading-[1.15] ${state === "next" ? "opacity-0" : ""} ${state === "on" ? "add-name" : ""}`}
        >
          الإسراء
        </span>
        <span
          className={`text-[12px] font-bold text-accent ${state === "next" ? "opacity-0" : ""} ${state === "on" ? "add-ayat" : ""}`}
        >
          Ayat 1–14
        </span>
      </div>
    </div>
  );
}

/** The finished recitation playing, its ayat lighting on the line as they pass. */
const AYAH_MARKS = [0, 0.27, 0.52, 0.78];

function PlayStep({ state }: { state: StepState }) {
  const playing = state === "on";
  return (
    <div aria-hidden className={`${card} p-2.5`}>
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-surface-2">
          <span dir="rtl" lang="ar" className="font-arabic text-[17px]">
            الإسراء
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold">Al-Isra · 1–14</p>
          <p className="mt-px text-[13px] text-muted">Youssef Gebril</p>
        </div>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent">
          {playing ? (
            <span className="flex h-3.5 items-end gap-[2px]">
              {[0, 1, 2].map((b) => (
                <span key={b} className="add-eq w-[3px] rounded-full bg-black" style={{ animationDelay: `${b * 140}ms` }} />
              ))}
            </span>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" className="ml-0.5">
              <path d="M6 3.5l15 8.5-15 8.5z" fill="black" />
            </svg>
          )}
        </span>
      </div>
      <div className="relative mx-1 mt-3 mb-1.5 h-[3px] rounded-full bg-border">
        <span className={`absolute inset-y-0 left-0 rounded-full bg-accent ${playing ? "add-progress" : "w-0"}`} />
        {/* In step with add-progress: it runs 3.6s after a 0.3s wait. */}
        {AYAH_MARKS.map((m) => (
          <span
            key={m}
            className={`absolute top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-border ${playing ? "add-mark" : ""}`}
            style={{ left: `${m * 100}%`, animationDelay: `${300 + m * 3600}ms` }}
          />
        ))}
      </div>
    </div>
  );
}
