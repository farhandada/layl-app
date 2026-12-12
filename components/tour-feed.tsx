"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark, Heart, Play } from "lucide-react";
import { GLASS } from "@/components/first-open-sky";
import ReciterAvatar from "@/components/reciter-avatar";
import { ayahMark, hueOf } from "@/lib/ayah-mark";
import { scenePlaceholder, sceneUrl, type Scene } from "@/lib/clip-scene";
import type { ReciterSuggestion } from "@/lib/types";

/**
 * First-open's picture of Discover: the feed itself, small (the owner, Dec 9
 * 2026: the tour's reels "don't look how it does now"). It was a card of
 * its own (Amiri over the surah's colour, a gold roundel) from before the
 * feed had night scenes, the reciter's row and Continue full surah. Now the
 * slide is laid out at a phone's width and drawn at 0.56 of it, so every
 * size and place is the feed's (components/discover-feed.tsx, `Slide`).
 *
 * Word by word is not shown here: the owner wanted it a page of its own,
 * after this one ("word for word and discover to be different aspects",
 * Dec 9 2026), so it is `TourFollow`. This page is the swiping.
 *
 * The swipes are the owner's (Nov 23 2026): three on, one back, the strip
 * only ever counting on.
 */

/** A passage, ayah text from data/quran-uthmani.txt, meaning Sahih International as the feed shows it. */
type Passage = { surah: number; name: string; n: number; ayah: string; meaning: string; scene: { scene: Scene; variant: number } };

/**
 * The scene each would get in the feed: `sceneFor` with the ayah's theme
 * (data/quran-themes.txt, server-only, so read once and written here), then
 * `noSceneTwice` along the list. Worked out Dec 9 2026: 1:2 praise → water,
 * 55:13 creation → star, 94:6 mercy → water, 112:1 praise → deep. Every
 * neighbour differs, the ring's last and first included.
 */
const PASSAGES: Passage[] = [
  { surah: 1, name: "Al-Fatihah", n: 2, ayah: "ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ", meaning: "All praise is for Allah, Lord of all worlds.", scene: { scene: "water", variant: 0 } },
  { surah: 55, name: "Ar-Rahman", n: 13, ayah: "فَبِأَىِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ", meaning: "So which of the favours of your Lord would you deny?", scene: { scene: "star", variant: 1 } },
  { surah: 94, name: "Ash-Sharh", n: 6, ayah: "إِنَّ مَعَ ٱلْعُسْرِ يُسْرًا", meaning: "Indeed, with hardship comes ease.", scene: { scene: "water", variant: 0 } },
  { surah: 112, name: "Al-Ikhlas", n: 1, ayah: "قُلْ هُوَ ٱللَّهُ أَحَدٌ", meaning: "Say, He is Allah, the One.", scene: { scene: "deep", variant: 1 } },
];

const SWIPES = [1, 1, 1, -1];
const GLIDE_MS = 480;
/**
 * Each slide held long enough to read its ayah once, and the first swipe
 * soon after the page arrives (the owner, Dec 9 2026: "more fast paced ...
 * from the beginning"; it was 2.6 s each).
 */
const HOLD_MS = 1900;
const FIRST_MS = 1100;

/** The feed's width, which the slide is laid out at, and the scale it is drawn at. */
const PHONE_W = 375;
const BOX_W = 210;
const BOX_H = 300;
const SCALE = BOX_W / PHONE_W;

export default function TourFeed({ active, reciters }: { active: boolean; reciters: ReciterSuggestion[] }) {
  const [pos, setPos] = useState(0);
  const [dir, setDir] = useState(1);
  const [turn, setTurn] = useState(0);
  const calm = useRef(false);
  const mod = (i: number) => ((i % PASSAGES.length) + PASSAGES.length) % PASSAGES.length;
  useEffect(() => {
    calm.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!active || calm.current) return;
    let p = pos;
    let n = turn;
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(() => {
        const d = SWIPES[n % SWIPES.length];
        n += 1;
        p += d;
        setDir(d);
        setPos(p);
        setTurn(n);
        next();
      }, n === 0 ? FIRST_MS : HOLD_MS);
    };
    next();
    return () => window.clearTimeout(timer);
    // Started once per time the page is shown; the position carries on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return (
    <div className={`relative mb-2 overflow-hidden shadow-2xl ${GLASS} !rounded-[26px]`} style={{ width: BOX_W, height: BOX_H }}>
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{ width: PHONE_W, height: BOX_H / SCALE, transform: `scale(${SCALE})` }}
      >
        <div
          className="absolute inset-0"
          style={{
            transform: `translateY(${-pos * 100}%)`,
            transition: `transform ${GLIDE_MS}ms cubic-bezier(0.22, 0.8, 0.2, 1)`,
          }}
        >
          {[pos - 1, pos, pos + 1].map((i) => (
            <Slide
              key={i}
              passage={PASSAGES[mod(i)]}
              reciter={reciters.length > 0 ? reciters[mod(i) % reciters.length] : null}
              top={i * 100}
              playing={active && i === pos}
              hold={turn === 0 ? FIRST_MS : HOLD_MS}
            />
          ))}
        </div>
        {/* The tabs' row, as the feed has it over every slide. Its own layer
            above the strip: on the same one, Safari dropped it for frames at
            a time while a slide's scene faded in under it (seen in the
            Simulator's recording, Dec 9 2026). */}
        <div aria-hidden className="pointer-events-none absolute top-4 left-5 z-10 flex gap-5 text-[17px] font-bold [transform:translateZ(0)]">
          <span className="text-white">For you</span>
          <span className="text-white/55">Following</span>
        </div>
      </div>
      {turn > 0 && (
        <span
          key={turn}
          aria-hidden
          className={`pointer-events-none absolute left-1/2 size-9 rounded-full bg-white/25 ring-1 ring-white/40 ${dir > 0 ? "tour-finger-up" : "tour-finger-down"}`}
        />
      )}
    </div>
  );
}

/**
 * One slide, as `Slide` in the feed draws it: the surah's glow under its
 * night scene, the ayah and its meaning, like and save at the right,
 * and the reciter, the passage and Continue full surah at the bottom left.
 * The reciter is one of the library's own most played (Home hands them
 * down); with none, the row is left out rather than a name made up.
 */
function Slide({
  passage,
  reciter,
  top,
  playing,
  hold,
}: {
  passage: Passage;
  reciter: ReciterSuggestion | null;
  top: number;
  playing: boolean;
  /** How long this slide is held, for its bar. */
  hold: number;
}) {
  const hue = hueOf(passage.surah);
  const barRef = useRef<HTMLSpanElement>(null);

  // The bar runs across the hold, on the DOM a frame at a time.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    if (!playing || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      bar.style.width = "0%";
      return;
    }
    let raf = 0;
    const began = performance.now();
    const paint = (now: number) => {
      const t = Math.min(1, (now - began) / hold);
      bar.style.width = `${t * 100}%`;
      if (t < 1) raf = requestAnimationFrame(paint);
    };
    raf = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf);
  }, [playing, hold]);

  return (
    <div className="absolute inset-x-0 h-full overflow-hidden" style={{ top: `${top}%` }}>
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background: `radial-gradient(120% 70% at 85% 8%, hsl(${hue} 55% 34% / 0.55), transparent 60%), radial-gradient(110% 60% at 5% 78%, hsl(${(hue + 40) % 360} 50% 26% / 0.5), transparent 62%), linear-gradient(180deg, #0b1220 0%, #070b14 100%)`,
        }}
      />
      {/* The scene itself, small and inline, over the glow at once: the
          glow under it read as another background until the picture came
          (the owner, Dec 12 2026, of Discover; the same here). */}
      <span
        aria-hidden
        data-scene-small
        className="absolute -inset-6 bg-cover bg-top blur-lg"
        style={{ backgroundImage: `url(${scenePlaceholder(passage.scene)})` }}
      />
      {/* Over the glow once it has loaded, with the feed's fade: never popped
          in. From its top, as a phone shows it: the moon or star is drawn in
          the sky's top right, and the land and water sit behind the
          reciter's row. Cropped from the middle, the moon was cut away. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        aria-hidden
        alt=""
        src={sceneUrl(passage.scene)}
        ref={(img) => {
          if (!img?.complete) return;
          img.style.opacity = "1";
          smallOf(img)?.setAttribute("hidden", "");
        }}
        onLoad={(e) => {
          const img = e.currentTarget;
          img.style.opacity = "1";
          // The small copy is let go once the picture covers it (its fade is 700ms).
          window.setTimeout(() => smallOf(img)?.setAttribute("hidden", ""), 900);
        }}
        className="absolute inset-0 h-full w-full object-cover object-top opacity-0 transition-opacity duration-700"
      />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/55 to-transparent" />

      <div className="absolute inset-0 flex flex-col px-5 pt-16 pb-[150px]">
        <span className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
          <span className="relative block w-full">
            <span dir="rtl" lang="ar" className="block font-arabic text-[34px] leading-[1.95] text-text">
              {passage.ayah}
              <span className="ms-[0.2em] text-accent">{ayahMark(passage.n)}</span>
            </span>
            <span lang="en" className="relative mx-auto mt-4 block max-w-[34ch] font-meaning text-[16.5px] leading-[1.42] text-text/80 italic">
              {passage.meaning}
            </span>
          </span>
        </span>
      </div>

      <div aria-hidden className="absolute right-2 bottom-10 flex w-12 flex-col items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center">
          <Heart size={30} className="text-white" />
        </span>
        <span className="flex h-12 w-12 items-center justify-center">
          <Bookmark size={29} className="text-white" />
        </span>
      </div>

      <div aria-hidden className="absolute right-16 bottom-8 left-4">
        {reciter && (
          <div className="flex min-h-12 items-center gap-2.5">
            <ReciterAvatar name={reciter.name} src={reciter.photoUrl} className="h-10 w-10 shrink-0 rounded-full ring-2 ring-white/60" />
            <span className="truncate text-[15px] font-semibold">{reciter.name}</span>
            <span className="flex h-8 shrink-0 items-center rounded-full border border-white/70 px-3.5 text-[13px] font-semibold text-white">
              Follow
            </span>
          </div>
        )}
        <p className="mt-0.5 text-[14px] text-text/85">
          {passage.name} · {passage.n}
        </p>
        <span className="mt-1.5 inline-flex min-h-12 items-center gap-2 rounded-full bg-white/15 px-4 text-[13px] font-semibold text-text">
          <Play size={14} fill="currentColor" />
          Continue full surah
        </span>
      </div>

      <span aria-hidden className="absolute inset-x-0 bottom-0 block h-[3px] bg-white/20">
        <span ref={barRef} className="block h-full w-0 bg-white" />
      </span>
    </div>
  );
}

/** The scene's small inline copy beside its picture. */
function smallOf(img: HTMLImageElement): HTMLElement | null {
  return img.parentElement?.querySelector<HTMLElement>("[data-scene-small]") ?? null;
}
