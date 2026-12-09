"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { ChevronDown, Languages, Pause, Repeat1, SkipBack, SkipForward, WholeWord } from "lucide-react";
import { GLASS } from "@/components/first-open-sky";
import { ayahMark } from "@/lib/ayah-mark";
import { WordPatch } from "@/lib/word-patch";

/**
 * First-open's picture of Follow along, word by word: the screen itself,
 * small, as the Discover page is the feed (components/tour-feed.tsx). The
 * owner, Dec 9 2026, wanted word by word in the tour ("have a word by word
 * thing also in there"), then as its own page after Discover ("word for word
 * and discover to be different aspects ... the next one would be word for
 * word follow along").
 *
 * Laid out at a phone's width and drawn at 0.56, so each size is
 * components/follow-along.tsx's: one ayah in focus at 28px, the rest at
 * muted/40, the meaning under each, the patch behind the word being said
 * (its own `WordPatch`), and the footer with English and Word by word on.
 * The list moves on an ayah at a time, as the real one keeps the ayah being
 * recited in the middle.
 */

/** Al-Ikhlas, ayah text from data/quran-uthmani.txt (ayah 1 without the Basmala, which the screen shows as its own line), Sahih International meaning. */
const AYAT = [
  { n: 1, text: "قُلْ هُوَ ٱللَّهُ أَحَدٌ", meaning: "Say, He is Allah, the One." },
  { n: 2, text: "ٱللَّهُ ٱلصَّمَدُ", meaning: "Allah, the Eternal Refuge." },
  { n: 3, text: "لَمْ يَلِدْ وَلَمْ يُولَدْ", meaning: "He neither begets nor is born," },
  { n: 4, text: "وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدٌۢ", meaning: "Nor is there to Him any equivalent." },
];

/** Before an ayah's first word: the list's glide and a breath. */
const LEAD_MS = 450;
/** A word, a touch quicker than a murattal pace (the owner, Dec 9 2026: "a little bit" faster; it was 620). */
const WORD_MS = 520;
/** The last word held before the next ayah. */
const TAIL_MS = 450;
const holdFor = (i: number) => LEAD_MS + AYAT[i].text.split(/\s+/).length * WORD_MS + TAIL_MS;
/** The whole surah, for the seek line and the clock. */
const TOTAL_MS = AYAT.reduce((sum, _, i) => sum + holdFor(i), 0);

const PHONE_W = 375;
const BOX_W = 210;
const BOX_H = 300;
const SCALE = BOX_W / PHONE_W;

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default function TourFollow({ active }: { active: boolean }) {
  const [at, setAt] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const layerRef = useRef<HTMLLIElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const nowRef = useRef<HTMLSpanElement>(null);
  const leftRef = useRef<HTMLSpanElement>(null);
  const [offset, setOffset] = useState(0);

  // The ayah in focus held in the list's middle, as the screen scrolls to it.
  useEffect(() => {
    const list = listRef.current;
    const li = list?.querySelector<HTMLElement>(`[data-ayah="${AYAT[at].n}"]`);
    const view = list?.parentElement;
    if (!li || !view) return;
    const id = requestAnimationFrame(() => setOffset(view.clientHeight / 2 - (li.offsetTop + li.offsetHeight / 2)));
    return () => cancelAnimationFrame(id);
  }, [at]);

  // The ayah's words lit one by one, then the next ayah; round again after
  // the last. Straight on the DOM a frame at a time, as the screen does.
  useEffect(() => {
    const layer = layerRef.current;
    const list = listRef.current;
    if (!layer || !list || !active) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const patch = new WordPatch(layer);
    const spans = Array.from(list.querySelectorAll<HTMLElement>(`[data-ayah="${AYAT[at].n}"] [data-word]`));
    const before = AYAT.slice(0, at).reduce((sum, _, i) => sum + holdFor(i), 0);
    const hold = holdFor(at);
    let raf = 0;
    let was = -1;
    const began = performance.now();
    const paint = (now: number) => {
      const t = now - began;
      const index = t < LEAD_MS ? -1 : Math.min(spans.length - 1, Math.floor((t - LEAD_MS) / WORD_MS));
      if (index !== was) {
        spans.forEach((el, i) => el.toggleAttribute("data-now", i === index));
        if (index < 0) patch.hide();
        else patch.show(spans[index], { glide: was === index - 1 });
        was = index;
      }
      const played = Math.min(TOTAL_MS, before + t);
      if (barRef.current) barRef.current.style.width = `${(played / TOTAL_MS) * 100}%`;
      if (nowRef.current) nowRef.current.textContent = clock(played);
      if (leftRef.current) leftRef.current.textContent = `-${clock(TOTAL_MS - played)}`;
      if (t < hold) raf = requestAnimationFrame(paint);
      else setAt((a) => (a + 1) % AYAT.length);
    };
    raf = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(raf);
      patch.hide();
      spans.forEach((el) => el.removeAttribute("data-now"));
    };
  }, [active, at]);

  const chip = (on: boolean) =>
    `flex h-12 min-w-0 items-center justify-center gap-1.5 rounded-full px-1.5 text-sm font-semibold ${
      on ? "bg-accent/15 text-accent ring-[1.5px] ring-accent/80 ring-inset" : "bg-surface-2 text-text"
    }`;

  return (
    <div aria-hidden className={`relative mb-2 overflow-hidden shadow-2xl ${GLASS} !rounded-[26px]`} style={{ width: BOX_W, height: BOX_H }}>
      <div
        className="absolute top-0 left-0 flex origin-top-left flex-col bg-bg"
        style={{ width: PHONE_W, height: BOX_H / SCALE, transform: `scale(${SCALE})` }}
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_55%_at_50%_42%,rgba(12,30,51,0.85),transparent_70%)]" />
        <header className="relative flex shrink-0 items-center justify-between px-2 pt-3 pb-1">
          <span className="flex h-12 w-12 items-center justify-center text-muted">
            <ChevronDown size={22} />
          </span>
          <span className="text-[15px] font-semibold">Al-Ikhlas</span>
          <span className="flex h-12 w-12 items-center justify-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-[15px] font-semibold">Aa</span>
          </span>
        </header>

        <div className="relative min-h-0 flex-1 overflow-hidden px-6 [mask-image:linear-gradient(180deg,transparent,#000_16%,#000_84%,transparent)]">
          <ul
            ref={listRef}
            className="relative isolate w-full"
            style={{ transform: `translateY(${offset}px)`, transition: "transform 600ms cubic-bezier(0.22, 0.8, 0.2, 1)" }}
          >
            <li ref={layerRef} role="presentation" className="pointer-events-none absolute inset-0 z-0">
              <div className="absolute top-0 left-0 bg-accent/11 opacity-0 shadow-[0_0_0.45em_0.2em_color-mix(in_oklab,var(--color-accent)_11%,transparent)]" />
              <div className="absolute top-0 left-0 bg-accent/11 opacity-0 shadow-[0_0_0.45em_0.2em_color-mix(in_oklab,var(--color-accent)_11%,transparent)]" />
            </li>
            {AYAT.map((ayah, i) => (
              <li key={ayah.n} data-ayah={ayah.n} data-lit={i === at ? "" : undefined} className="group relative px-1 py-3.5 text-center">
                <span
                  dir="rtl"
                  lang="ar"
                  className="block font-arabic text-[28px] leading-[1.9] text-muted/40 transition-colors duration-500 group-data-[lit]:text-text"
                >
                  {ayah.text.split(/\s+/).map((word, w) => (
                    <Fragment key={w}>
                      {w > 0 && " "}
                      <span data-word={w}>{word}</span>
                    </Fragment>
                  ))}
                  <span className="ms-[0.2em] text-accent/30 transition-colors duration-500 group-data-[lit]:text-accent">
                    {ayahMark(ayah.n)}
                  </span>
                </span>
                <span
                  lang="en"
                  className="mt-1.5 block px-2 font-meaning text-[16px] leading-[1.5] text-muted/40 italic transition-colors duration-500 group-data-[lit]:text-[#c0c9d3]"
                >
                  {ayah.meaning}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <footer className="relative shrink-0 px-6 pt-1 pb-5">
          <span className="relative my-3 block h-1 w-full rounded-full bg-white/15">
            <span ref={barRef} className="block h-full w-0 rounded-full bg-text" />
          </span>
          <div className="flex items-center justify-between text-xs text-muted tabular-nums">
            <span ref={nowRef} className="w-12">0:00</span>
            <span className="font-semibold text-text/80">Ayah {AYAT[at].n}</span>
            <span ref={leftRef} className="w-12 text-right">-{clock(TOTAL_MS)}</span>
          </div>
          <div className="mt-1.5 flex items-center justify-center gap-7">
            <span className="flex h-12 w-12 items-center justify-center text-text">
              <SkipBack size={24} fill="currentColor" />
            </span>
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-text text-bg">
              <Pause size={22} fill="currentColor" />
            </span>
            <span className="flex h-12 w-12 items-center justify-center text-text">
              <SkipForward size={24} fill="currentColor" />
            </span>
          </div>
          <div className="mx-auto mt-2.5 grid w-full grid-cols-[minmax(0,77fr)_minmax(0,81fr)_minmax(0,117fr)] gap-2">
            <span className={chip(false)}>
              <Repeat1 size={17} className="shrink-0" />
              Repeat
            </span>
            <span className={chip(true)}>
              <Languages size={17} className="shrink-0" />
              English
            </span>
            <span className={chip(true)}>
              <WholeWord size={17} className="shrink-0" />
              <span className="truncate">Word by word</span>
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
