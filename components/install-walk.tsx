"use client";

import { useEffect, useRef, useState } from "react";
import { WALK_H, WALK_SCREENS, WALK_TAPS, WALK_W, walkCamera, walkFrame } from "@/lib/install-walk";

/**
 * How to add Layl to the Home Screen, shown rather than told. Six of
 * Safari's own screens in a window; a fingertip presses each button, the
 * next screen opens in a circle from the tap, and the view glides to the
 * next button (the owner's picks, Dec 1 2026: "look like the actual thing",
 * then "don't make it look like a screen recording", then this transition
 * of three). One clock draws all of it, finger and words included
 * (`lib/install-walk.ts`), written straight to the elements every frame.
 *
 * Pictures, not a video: nothing for iOS to refuse to autoplay in Low Power
 * Mode, and nothing near the audio session.
 */

const STEPS: React.ReactNode[] = [
  <>
    Tap <MenuGlyph /> next to the address
  </>,
  "Tap Share",
  "Tap View More",
  "Tap Add to Home Screen",
  "Tap Add",
  "Open Layl from your Home Screen",
];

export default function InstallWalk() {
  const stage = useRef<HTMLDivElement>(null);
  const screens = useRef<(HTMLDivElement | null)[]>([]);
  const marks = useRef<HTMLDivElement>(null);
  const finger = useRef<HTMLDivElement>(null);
  const ripple = useRef<HTMLDivElement>(null);
  const halo = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLParagraphElement>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    let raf = 0;
    let shown = -1;
    const start = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const s = stage.current;
      if (!s || !marks.current || !finger.current || !ripple.current || !halo.current || !veil.current) return;
      const t = (now - start) / 1000;
      const f = walkFrame(t);
      // The screens fill the window's width; the view slides them so the
      // step's button sits mid-window, never past the screen's own edges.
      const k = s.clientWidth / WALK_W;
      const move = `translate3d(0, ${walkCamera(t, s.clientHeight, k)}px, 0) scale(${k})`;
      screens.current.forEach((el, i) => {
        if (!el) return;
        const under = i === f.screen;
        const over = f.opening && i === f.screen + 1;
        el.style.transform = move;
        el.style.visibility = under || over ? "visible" : "hidden";
        el.style.zIndex = over ? "2" : "1";
        el.style.clipPath = over ? `circle(${f.opening!.radius}px at ${f.opening!.x}px ${f.opening!.y}px)` : "none";
      });
      marks.current.style.transform = move;
      const tap = WALK_TAPS[f.screen];
      finger.current.style.transform = `translate3d(${f.x}px, ${f.y}px, 0) scale(${1 - 0.28 * f.press})`;
      finger.current.style.opacity = String(f.opacity);
      ripple.current.style.opacity = f.ripple < 0 ? "0" : String(1 - f.ripple);
      ripple.current.style.transform = `translate3d(${tap.x}px, ${tap.y}px, 0) scale(${1 + 1.2 * Math.max(0, f.ripple)})`;
      halo.current.style.opacity = String(f.halo);
      halo.current.style.transform = `translate3d(${tap.x}px, ${tap.y}px, 0)`;
      veil.current.style.opacity = String(f.veil);
      if (caption.current) {
        caption.current.style.opacity = String(f.rise);
        caption.current.style.transform = `translateY(${7 * (1 - f.rise)}px)`;
      }
      if (f.shown !== shown) {
        shown = f.shown;
        setStep(f.shown);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center">
      <div
        ref={stage}
        className="relative w-full max-w-[290px] flex-1 overflow-hidden rounded-[30px] bg-black shadow-[0_0_0_4px_#1c2530,0_0_0_5px_#2c3846,0_20px_50px_rgba(0,0,0,0.55)]"
        style={{ minHeight: 260, maxHeight: 420 }}
        aria-hidden
      >
        {WALK_SCREENS.map((src, i) => (
          <div
            key={src}
            ref={(el) => {
              screens.current[i] = el;
            }}
            className="absolute top-0 left-0 origin-top-left will-change-transform"
            style={{ width: WALK_W, height: WALK_H, visibility: i === 0 ? "visible" : "hidden" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" decoding="async" className="size-full" draggable={false} />
          </div>
        ))}
        <div ref={marks} className="pointer-events-none absolute top-0 left-0 z-[3] origin-top-left" style={{ width: WALK_W, height: WALK_H }}>
          {/* What is about to be tapped, ringed in Layl's green. */}
          <div ref={halo} className="absolute top-0 left-0 opacity-0">
            <span className="absolute -top-[30px] -left-[30px] size-[60px] rounded-full border-[3px] border-accent shadow-[0_0_24px_rgba(52,211,153,0.55)]" />
          </div>
          <div ref={ripple} className="absolute top-0 left-0 opacity-0">
            <span className="absolute -top-[26px] -left-[26px] size-[52px] rounded-full border-[3px] border-accent" />
          </div>
          {/* A fingertip: a soft disc that comes in, presses and lifts. */}
          <div ref={finger} className="absolute top-0 left-0 opacity-0">
            <span className="absolute -top-[24px] -left-[24px] size-[48px] rounded-full bg-white/45 shadow-[0_0_0_2px_rgba(255,255,255,0.8),0_6px_18px_rgba(0,0,0,0.4)]" />
          </div>
        </div>
        <div ref={veil} className="pointer-events-none absolute inset-0 z-[4] bg-black" />
      </div>
      <div className="mt-4 flex gap-1.5" aria-hidden>
        {STEPS.map((_, i) => (
          <span key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? "w-[18px] bg-accent" : "w-1.5 bg-white/20"}`} />
        ))}
      </div>
      <p ref={caption} className="mt-2 flex h-7 items-center gap-1.5 text-[18px] font-bold" aria-live="polite">
        <span className="text-accent tabular-nums">{step + 1}</span>
        {STEPS[step]}
      </p>
    </div>
  );
}

/** Safari's page menu button, drawn as iOS 27 draws it: three lines. */
function MenuGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="text-accent" aria-label="the three lines">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

/**
 * Points at Safari's own ≡ under the page: the first tap is outside Layl.
 * Safari 26+ keeps it a fixed 115pt from the left on every iPhone width (the
 * back button before it doesn't grow).
 */
export function StartHere() {
  return (
    <span className="install-start-here pointer-events-none absolute flex flex-col items-center text-[12px] font-bold text-accent" aria-hidden>
      Start here
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 4v15M6 13l6 6 6-6" />
      </svg>
    </span>
  );
}
