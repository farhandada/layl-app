"use client";

import { useMemo, useSyncExternalStore } from "react";
import { ayahOfTheDay, hijriOf, meaning, reference, type Today } from "@/lib/ayah-of-the-day";
import { GLASS } from "@/components/first-open-sky";
import { glade, wavePath } from "@/lib/moon-water";
import { surahName } from "@/lib/surahs";
import { sunsetMinutes } from "@/lib/sunset";

/**
 * The welcome, sign-in and invite pages' scene: today's ayah in a starry
 * sky, over the moon rising out of the water.
 *
 * The owner's pick, Nov 23 2026: U on the mock-up canvas, "sky over the
 * water". The moon over water is the home-screen icon's picture and stays;
 * the night sky (deep blue, many stars, a shooting star) and an ayah chosen
 * for the day (lib/ayah-of-the-day.ts: Al-Kahf on Jumu'ah, Ramadan's own, and
 * so on) were added over it. T, the sky alone with tonight's moon phase, was
 * shipped first by mistake and replaced the same hour.
 *
 * Laid out as a column so the two never overlap: the ayah at the top, the
 * moon and water filling what is left, anchored to the bottom, so a short
 * screen (or the sign-in keyboard) loses sky above the moon, never the ayah
 * or the waterline. The moon is drawn smaller than the old scene's for the
 * same reason: the ayah, the moon and the welcome under them have to fit one
 * phone screen.
 *
 * The ayah is set as a mushaf sets one (the owner's pick, Nov 26 2026, from
 * mockups/login): gold brackets, the ayah's own number in its roundel, the
 * surah's name in gold, the meaning in a book italic. It arrives once — the
 * words fade up, the gold comes in, one glint of light runs through the
 * words — and then nothing in it moves. Until then the words lit one at a
 * time on a loop, as follow-along does, which beside a sign-in box was motion
 * that never rested, over 20px Arabic and a 12px meaning.
 *
 * Every frame is a finished picture (globals.css, "Sign-in scene", on why):
 * the server draws a day too, by its own clock, and the phone moves to its
 * own on hydration through useSyncExternalStore, which is the one way to
 * change it without a mismatch. Under Reduce Motion it simply stands.
 */
export default function NightSky({ className = "" }: { className?: string }) {
  const key = useSyncExternalStore(subscribeMinute, clientKey, serverKey);
  const ayah = useMemo(() => {
    const [dateKey, zone] = key.split("|");
    return ayahOfTheDay(todayIn(zone || undefined, dateKey));
  }, [key]);

  // Sized by how much there is to read, so a long ayah takes three lines, not
  // five, and the moon keeps its sky (the owner, Nov 24 2026, on Al-Qamar 17
  // running into the moon's glow: "it's like bleeding in the translation").
  // The pool runs from 23 characters to 129.
  const chars = ayah.words.join(" ").length;
  // A size, not a class: globals.css (.night-ar) takes 4px off on a short
  // screen, which is a Safari tab with its bars.
  const size = chars <= 30 ? 32 : chars <= 62 ? 29 : chars <= 95 ? 27 : 23;
  const long = meaning(ayah).length > 110;
  // One ayah carries its number in the roundel, as printed, and the surah's
  // name stands alone under it; a passage of several has no single number,
  // so the reference is written out.
  const single = ayah.from === ayah.to;

  const label = (
    <span className="text-[11px] font-bold tracking-[0.16em] text-accent uppercase">Today&apos;s ayah</span>
  );
  const arabic = (
    <p
          key={key}
          dir="rtl"
          lang="ar"
          className="night-ayah-in night-ar font-arabic leading-[1.75] text-balance [word-spacing:5px]"
          style={{ "--ar": `${size}px` } as React.CSSProperties}
        >
          <span className="night-gold-in text-gold">{OPEN}</span>{" "}
          {ayah.words.map((w, i) => (
            <span key={i}>
              <span className="night-glint inline-block" style={{ animationDelay: `${1.7 + i * 0.1}s` }}>
                {w}
              </span>{" "}
            </span>
          ))}
          <span className="night-gold-in text-gold">
            {single ? `${END_OF_AYAH}${arabicDigits(ayah.from)} ` : ""}
            {CLOSE}
          </span>
        </p>
  );
  const mean = (
    <p
          key={`${key}-meaning`}
          className={`night-ayah-in night-meaning max-w-[330px] font-meaning leading-[1.42] text-[#c0c9d3] italic [animation-delay:3.1s] ${
            long ? "text-[15px]" : "text-[16px]"
          }`}
        >
          {meaning(ayah)}
        </p>
  );
  const ref = (
    <span
          key={`${key}-ref`}
          className="night-ayah-in mt-1 text-[11.5px] font-semibold tracking-[0.14em] text-gold uppercase [animation-delay:3.5s]"
        >
          {single ? surahName(ayah.surah) : reference(ayah)}
        </span>
  );

  return (
    // min-h-fit: with overflow hidden a flex child may shrink below what it
    // holds, and inside the first-open welcome (a fixed, scrolling box) it
    // did: the taller ayah cut the water off under the moon and "Welcome"
    // sat on the moon's foot (Simulator, Nov 26 2026). The scene keeps its
    // height and the screen scrolls, as the sign-in page already did.
    <div className={`night-sky relative flex min-h-fit w-full flex-col overflow-hidden ${className}`}>
      {/* The ayah's own band: nothing drawn behind it, since a star beside
          Arabic reads as a vowel mark and one inside an English word reads
          as a speck on the page. */}
      <div className="relative flex shrink-0 flex-col items-center gap-2 px-6 pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-2 text-center">
        {/* In a glass pane (the owner's pick of three boxes, Nov 26 2026);
            the same pane first-open puts everything else in. */}
        <div className={`-mx-3 flex flex-col items-center gap-2 self-stretch px-2.5 pt-4 pb-4 ${GLASS}`}>
          {label}
          {arabic}
          {mean}
          {ref}
        </div>
      </div>

      {/* The sky under the ayah, and the moon and water at its foot. In the
          flow, so the moon is always below the words however long they run;
          the scene keeps its own shape and is anchored to the bottom, so a
          tall screen gets more sky above the moon and a short one loses sky,
          never the waterline. */}
      <div
        className="relative flex flex-1 flex-col justify-end overflow-hidden"
        // Never shorter than the scene and a gap: below that the moon was
        // cropped from the top and came up against the translation, which
        // is what the owner saw on a long ayah (Nov 24 2026). The page
        // scrolls before the moon touches the words.
        style={{ minHeight: `calc(100vw * ${SCENE.h / SCENE.w} + 1.5rem)` }}
      >
        <svg aria-hidden viewBox="0 0 390 400" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full">
          <defs>
            <linearGradient id="night-tail" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#fff" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          </defs>
          {STARS.map((s, i) => (
            <circle
              key={i}
              cx={s.x}
              cy={s.y}
              r={s.r}
              fill="#ffffff"
              className="night-twinkle"
              style={{ animationDuration: `${s.d}s`, animationDelay: `-${s.delay}s` }}
            />
          ))}
          <g className="night-shoot">
            <line x1="310" y1="60" x2="366" y2="28" stroke="url(#night-tail)" strokeWidth="2" strokeLinecap="round" />
          </g>
        </svg>
        <MoonOverWater />
      </div>
    </div>
  );
}

/**
 * The moon rising out of four drifting swells, its light broken on the two
 * furthest. Navy, not the icon's green (the owner, Nov 23 2026: the green
 * read as grassy hills; navy "works with all the other colors" and reads as
 * sea under a full moon): the icon's scene (lib/moon-water.ts, the geometry the streak
 * moment shares), at a size that leaves room above it for the ayah.
 */
const SCENE = { w: 390, h: 260 };
const MOON = { cx: 195, cy: 124, r: 64 };
const WATER = 158;
/**
 * The icon's own moon face (public/icons/icon.svg, scripts/build-icon-svg.ts):
 * its soft seas, faint craters, darkened limb and the soft shadow of a day
 * short of full, at the icon's own places, drawn in its 100-unit box and
 * scaled from its r33 moon onto this one. The owner, Dec 11 2026: the moon
 * on the invite and sign-in screens "doesn't look like the moon we've been
 * using"; it had kept the round dotted craters of the icon before Nov 30.
 */
const FACE = `translate(${MOON.cx} ${MOON.cy}) scale(${MOON.r / 33}) translate(-50 -50)`;
const WAVES = [
  { top: WATER, amp: 2.5, len: 130, phase: 0.4, fill: "#13243a", drift: 26 },
  { top: WATER + 24, amp: 4, len: 170, phase: 1.8, fill: "#0f1e31", drift: 21 },
  { top: WATER + 50, amp: 6, len: 220, phase: 3.1, fill: "#0c1828", drift: 17 },
  { top: WATER + 74, amp: 7.5, len: 260, phase: 0.9, fill: "#0a1422", drift: 14 },
].map((w) => ({ ...w, d: wavePath(w.top, w.amp, w.len, w.phase, SCENE.w, SCENE.h) }));
const GLADE = [glade(2, WATER + 4, WATER + 22, 96, 48, MOON.cx), glade(3, WATER + 28, WATER + 48, 64, 36, MOON.cx)];

function MoonOverWater() {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${SCENE.w} ${SCENE.h}`}
      className="relative block w-full shrink-0"
      // Its own shape at any width; the box above it crops sky, not this.
      style={{ aspectRatio: `${SCENE.w} / ${SCENE.h}` }}
    >
      <defs>
        <radialGradient id="night-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0.55" stopColor="#d1fae5" stopOpacity="0.18" />
          <stop offset="1" stopColor="#d1fae5" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="night-sphere" cx="38%" cy="34%" r="75%">
          <stop offset="0" stopColor="#f0fdf6" />
          <stop offset="1" stopColor="#a7d9c2" />
        </radialGradient>
        <radialGradient id="night-limb" cx="38%" cy="34%" r="70%">
          <stop offset="0.55" stopColor="#3d6b5c" stopOpacity="0" />
          <stop offset="1" stopColor="#3d6b5c" stopOpacity="0.38" />
        </radialGradient>
        <radialGradient id="night-phase" gradientUnits="userSpaceOnUse" cx="34" cy="50" r="52">
          <stop offset="0.66" stopColor="#0a1422" stopOpacity="0" />
          <stop offset="0.86" stopColor="#0a1422" stopOpacity="0.5" />
          <stop offset="1" stopColor="#0a1422" stopOpacity="0.62" />
        </radialGradient>
        <filter id="night-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.8" />
        </filter>
        <filter id="night-softer" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <clipPath id="night-disc">
          <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r} />
        </clipPath>
        <linearGradient id="night-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#080d13" stopOpacity="0" />
          {/* Solid before the edge: at the edge itself a hairline of the
            front swell showed through as a green line under the scene. */}
          <stop offset="0.8" stopColor="#080d13" />
        </linearGradient>
      </defs>
      {/* Drawn before the water, so it rises out of the swells. */}
      <g className="night-rise">
        <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r * 1.55} fill="url(#night-glow)" className="login-glow" />
        <g clipPath="url(#night-disc)">
          <circle cx={MOON.cx} cy={MOON.cy} r={MOON.r} fill="url(#night-sphere)" />
          <g transform={FACE} fill="#86b8a1">
            <g filter="url(#night-softer)">
              <ellipse cx="40" cy="38" rx="11" ry="9" opacity=".34" />
              <ellipse cx="57" cy="47" rx="9" ry="11" opacity=".3" />
              <ellipse cx="44" cy="62" rx="8" ry="6" opacity=".26" />
              <ellipse cx="64" cy="66" rx="6" ry="5" opacity=".24" />
            </g>
            <g filter="url(#night-soft)">
              <circle cx="30" cy="54" r="3" opacity=".3" />
              <circle cx="56" cy="27" r="2.6" opacity=".28" />
              <circle cx="70" cy="40" r="2.2" opacity=".26" />
              <circle cx="52" cy="73" r="2.4" opacity=".26" />
            </g>
            <circle cx="50" cy="50" r="33" fill="url(#night-limb)" opacity=".8" />
            <circle cx="50" cy="50" r="33" fill="url(#night-phase)" opacity=".75" />
          </g>
        </g>
      </g>
      {WAVES.map((wave, i) => (
        <g key={wave.fill}>
          <path
            d={wave.d}
            fill={wave.fill}
            className="login-wave"
            style={{ "--wave-len": `${-wave.len}px`, animationDuration: `${wave.drift}s` } as React.CSSProperties}
          />
          {GLADE[i] && (
            <g className="login-shimmer" fill="#e8eef7" fillOpacity={0.55}>
              {GLADE[i].map(([x, y, w, h], j) => (
                <rect key={j} x={x} y={y} width={w} height={h} rx={h / 2} style={{ animationDelay: `${-j * 0.35}s` }} />
              ))}
            </g>
          )}
        </g>
      ))}
      {/* Into the page under it, so the welcome sits on night, not on a band. */}
      <rect y={SCENE.h - 72} width={SCENE.w} height="76" fill="url(#night-fade)" />
    </svg>
  );
}

/**
 * The ornate brackets a mushaf sets an ayah in, and the end-of-ayah roundel
 * that takes the number written after it. Amiri draws all three. In
 * right-to-left text U+FD3F is the one that opens.
 */
const OPEN = "\uFD3F";
const CLOSE = "\uFD3E";
const END_OF_AYAH = "\u06DD";

function arabicDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
}

function subscribeMinute(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000);
  return () => window.clearInterval(timer);
}

/** The phone's calendar day and zone, plus whether maghrib has passed. */
function clientKey(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return keyFor(zone);
}

/** The server knows no zone: it draws the day as it is in UTC. */
function serverKey(): string {
  return keyFor("UTC");
}

function keyFor(zone: string): string {
  const now = new Date();
  const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
  const t = todayIn(zone, dateKey);
  return `${dateKey}|${zone}|${t.minutes >= t.sunset ? "evening" : "day"}`;
}

function todayIn(zone: string | undefined, dateKey: string): Today {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return {
    dateKey,
    weekday,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    sunset: sunsetMinutes(zone, dateKey),
    hijri: hijriOf(now, zone),
  };
}

/**
 * A fixed scatter, so the sky is the same picture on every open. In the sky
 * box's units (390 x 400, bottom-anchored, the scene's top at 140): above the
 * water, and clear of the moon and its glow.
 */
const STARS = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: { x: number; y: number; r: number; d: number; delay: number }[] = [];
  while (out.length < 30) {
    const x = rnd() * 390;
    const y = 8 + rnd() * 282;
    const r = 0.5 + rnd() * 1.2;
    const d = 2.5 + rnd() * 3;
    const delay = rnd() * 4;
    if (Math.hypot(x - 195, y - 264) < 100) continue;
    out.push({ x: +x.toFixed(1), y: +y.toFixed(1), r: +r.toFixed(2), d: +d.toFixed(2), delay: +delay.toFixed(2) });
  }
  return out;
})();
