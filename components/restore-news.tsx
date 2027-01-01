"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Count,
  DEEP,
  FailingMoon,
  HORIZON,
  mix,
  PILL,
  reducedMotion,
  RIM,
  rolling,
  smooth,
  useElapsed,
} from "@/components/streak-restore";
import {
  clamp,
  easeInOut,
  easeOut,
  LandingRing,
  leavingAt,
  NIGHT_SKY,
  Sea,
  seg,
  Stars,
  useLeaving,
} from "@/components/streak-scene";
import { localDateKey } from "@/lib/local-date";
import { moonFraction } from "@/lib/streak";

/** After Home has settled, and only if nothing else is up (components/circle-news.tsx). */
const AFTER_MS = 900;
/** The phone's note that it was shown, so it never comes back. */
const SEEN_KEY = "layl:restore-news-seen";

/**
 * Once, over Home: a missed day can be won back (lib/streak.ts, the owner's
 * idea of Dec 31 2026). For someone here before it was; an account made since
 * never knew otherwise. It never mentions the cloud ("dont say thi replaces
 * the cloud").
 *
 * It was a sheet with a still moon. The owner: "say on top of that message,
 * new feature... make it better more sprucy... the whole screen with
 * animation". So it is the streak's own night, and it shows the thing rather
 * than explaining it: a streak of 15, its light failing and the days falling
 * to 0 with it, then the double, and the days climbing back. ("visualize with
 * numbers... like 15 days streak break it goes to 0 but then comes back... and
 * emphasize the word double".) A row of five small days said it first. It
 * comes back as 17, as a real one does: the missed day and the double count.
 */
export default function RestoreNews({
  from,
  days,
}: {
  /** The first day a miss is won back. */
  from: string;
  /** The streak on the card the moon goes home to; null where it isn't known yet. */
  days: number | null;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      let seen = true;
      try {
        seen = localStorage.getItem(SEEN_KEY) !== null;
      } catch {}
      if (seen || localDateKey() < from || location.hash || document.querySelector('[role="dialog"]')) return;
      try {
        localStorage.setItem(SEEN_KEY, "1");
      } catch {}
      setOpen(true);
    }, AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [from]);

  return open ? createPortal(<Story days={days} onClose={() => setOpen(false)} />, document.body) : null;
}

/**
 * Two groups, and nothing floating between them (the owner: "the way
 * everything is placed bothers me"): the days and a larger moon close over
 * the water, and every word with the button at the foot. This screen's own
 * measures, not the other scenes', whose words sit between the two.
 */
/** Low enough that the words start a little under its glints (they and the button stand 216px), and never past the middle by much. */
const HORIZON_AT = "clamp(54dvh, 100dvh - env(safe-area-inset-bottom) - 311px, 58dvh)";
/** The moon's box: as large as leaves the count room on a short phone. */
const moonSize = () => Math.round(Math.min(260, window.innerHeight * 0.4 - 85));
/** Clear air between the moon and the sea. */
const HOVER = 26;

/** The streak lost, and what it comes back as: the day missed and the double both count (lib/streak.ts). */
const LOST = 15;
const BACK = LOST + 2;

/** In milliseconds: the day missed, the light out, the double, all of it back, the end. */
const MISS_AT = 1550;
/** The light is out. */
const OUT_AT = 3700;
const DOUBLE_AT = 4150;
const BACK_AT = 4980;
const END = 6300;

/**
 * The light as the day is missed: it catches three times, each weaker, and
 * goes (the owner: "maybe do some flickering"; it caught once before). And as
 * it comes back: on, nearly lost, on for good. Under two flashes a second all
 * the way, well inside what is safe for anyone light can hurt.
 */
const FAIL: [number, number][] = [
  [MISS_AT, 1], [1690, 0.48], [1910, 0.92], [2230, 0.85], [2370, 0.28], [2620, 0.72],
  [2880, 0.62], [3010, 0.16], [3260, 0.5], [3500, 0.42], [OUT_AT, 0],
];
const CATCH: [number, number][] = [
  [DOUBLE_AT + 80, 0], [DOUBLE_AT + 210, 0.8], [DOUBLE_AT + 350, 0.72], [DOUBLE_AT + 470, 0.2], [DOUBLE_AT + 720, 1],
];
function along(keys: [number, number][], t: number): number {
  const i = keys.findIndex(([at]) => t < at);
  if (i === 0) return keys[0][1];
  if (i < 0) return keys[keys.length - 1][1];
  const [[a, was], [b, to]] = [keys[i - 1], keys[i]];
  return mix(was, to, smooth(seg(t, a, b)));
}
/** A slight tremble while it fails, as the lost moon's has. */
const failing = (t: number) =>
  along(FAIL, t) * (t > MISS_AT && t < OUT_AT ? 1 + 0.035 * Math.sin(t / 37) + 0.025 * Math.sin(t / 23 + 1) : 1);

function Story({ days, onClose }: { days: number | null; onClose: () => void }) {
  const [reduce] = useState(reducedMotion);
  const [size] = useState(moonSize);
  const moonAt = `(${HORIZON_AT} - ${0.4 * size + HOVER}px)`;
  const rootRef = useRef<HTMLDivElement>(null);
  const moonRef = useRef<HTMLDivElement>(null);
  const { leaving, landing, close, o, landed } = useLeaving({ rootRef, moonRef, reduce, onClose });
  const [clock, skip] = useElapsed(!reduce, END);
  const t = reduce ? END : clock;
  const { wordsOut, skyOut, fly, settle, drop, flight } = leavingAt(o, landing);

  const rise = easeOut(seg(t, 60, 1000));
  const again = seg(t, DOUBLE_AT + 80, DOUBLE_AT + 820);
  const caught = t > DOUBLE_AT + 80;
  const light = caught
    ? along(CATCH, t) * (1 + 0.3 * Math.sin(Math.PI * seg(t, DOUBLE_AT + 600, DOUBLE_AT + 1200)))
    : failing(t);
  const phase = caught
    ? mix(RIM, 1, easeInOut(seg(t, DOUBLE_AT + 200, BACK_AT + 420)))
    : mix(1, RIM, easeInOut(seg(t, 2300, 3560)));
  // Going home it becomes the card's own moon, so nothing changes as it lands.
  const fraction = days === null ? phase : mix(phase, Math.max(0.02, moonFraction(days)), fly);
  const glow = light * Math.max(0.16, Math.pow(phase, 0.55));
  const pop = Math.sin(Math.PI * seg(t, BACK_AT + 60, BACK_AT + 760));
  const rings = [
    { at: BACK_AT + 180, color: "#34d399", opacity: 0.95, width: 1.5 },
    { at: BACK_AT + 310, color: "#d1fae5", opacity: 0.8, width: 1 },
  ].flatMap((g) => {
    const z = seg(t, g.at, g.at + 900);
    return z > 0 && z < 1
      ? [{ r: 40 * (1 + 0.95 * easeOut(z)), width: g.width * (1 - z * 0.6), opacity: g.opacity * Math.pow(1 - z, 1.4), color: g.color }]
      : [];
  });
  // The days go with the light, and the last of them as it does; then they climb back.
  const fall = easeInOut(seg(t, 2300, 3480));
  const climb = easeInOut(seg(t, DOUBLE_AT + 240, BACK_AT + 300));
  const count = rolling(
    t > OUT_AT + 100 ? BACK * climb : t < 3480 ? mix(LOST, 1, fall) : 1 - easeInOut(seg(t, 3480, OUT_AT + 100)),
  );
  const grey = smooth(seg(t, 3480, OUT_AT + 150)) * (1 - smooth(seg(t, DOUBLE_AT + 240, DOUBLE_AT + 640)));
  const said = easeOut(seg(t, DOUBLE_AT, DOUBLE_AT + 300));
  const line = (at: number): React.CSSProperties => {
    const into = easeOut(seg(t, at, at + 480));
    return { opacity: into, transform: `translateY(${(1 - into) * 12}px)` };
  };
  const buttonIn = easeOut(seg(t, BACK_AT + 340, BACK_AT + 820));

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="New feature: miss a day, win it back"
      onClick={t < END && !leaving ? skip : undefined}
      className={`fixed inset-0 z-[85] overflow-hidden text-text ${landed ? "pointer-events-none" : ""}`}
    >
      <div aria-hidden className={`absolute inset-0 ${NIGHT_SKY}`} style={{ opacity: skyOut * easeOut(seg(t, 0, 420)) }}>
        <Stars dim={0.35 * clamp(glow)} />
      </div>
      <div aria-hidden className={HORIZON} style={{ top: `calc(${HORIZON_AT} - 110px)`, opacity: (0.14 + 0.7 * clamp(glow)) * rise * wordsOut }} />

      <div aria-hidden style={{ opacity: easeOut(seg(t, 420, 900)) }}>
        <Count
          n={count}
          grey={grey}
          wordsOut={wordsOut}
          // Midway between the clock and the moon.
          top={`calc((max(env(safe-area-inset-top), 20px) - 6px + ${moonAt} - ${0.4 * size}px - 110px) / 2)`}
        />
      </div>

      <div
        className="pointer-events-none absolute left-1/2"
        style={{ top: `calc${moonAt}`, width: 0, height: 0, transform: flight, zIndex: leaving && landing ? 1 : undefined }}
      >
        <div
          ref={moonRef}
          className="absolute"
          style={{
            width: size,
            height: size,
            left: -size / 2,
            top: -size / 2,
            opacity: settle,
            // Up out of the sea, which is drawn over it.
            transform: `translateY(calc(${(1 - rise) * 36}dvh - ${10 * pop}px)) scale(${1 + 0.06 * pop})`,
          }}
        >
          <FailingMoon
            fraction={fraction}
            light={light}
            halo={(glow + 0.45 * pop) * (1 - fly)}
            reach={caught ? 260 * easeInOut(again) : 400}
            rimGlow={clamp(light) * clamp(1 - fraction / 0.3) * 0.85}
            rim={0.26}
            flare={0.9 * Math.sin(Math.PI * Math.pow(seg(t, DOUBLE_AT + 50, DOUBLE_AT + 850), 0.5))}
            rings={rings}
            size={size}
          />
        </div>
        <LandingRing o={o} landing={landing} size={size} />
      </div>

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col"
        style={{ top: HORIZON_AT, transform: leaving ? drop : `translateY(${(1 - easeOut(seg(t, 0, 620))) * 44}dvh)` }}
      >
        <Sea light={0.15 + 0.85 * clamp(glow) * rise} />
        <div className={DEEP} />
      </div>

      <div
        className="absolute inset-x-6 bottom-[calc(1rem+env(safe-area-inset-bottom))] text-center"
        style={{ transform: drop, opacity: wordsOut }}
      >
        <p className="text-[13px] leading-4 font-bold tracking-[0.14em] text-accent uppercase" style={line(620)}>
          New feature
        </p>
        <h2 className="mt-2 text-[min(30px,7.7vw)] leading-[1.15] font-extrabold tracking-[-0.03em]" style={line(740)}>
          Miss a day, win it back
        </h2>
        <p className="mt-1.5 text-[17px] leading-6 font-medium text-[#a9b6c4]" style={line(DOUBLE_AT - 150)}>
          Listen{" "}
          {/* The one word that is the rule, green as the light catches. The
              line's own size: bigger, heavier and glowing, it "looks weird". */}
          <strong className="font-bold" style={{ color: `color-mix(in srgb, var(--color-accent) ${100 * said}%, #a9b6c4)` }}>
            double
          </strong>{" "}
          the next day
        </p>
        <div
          className="mt-7"
          style={{
            opacity: buttonIn,
            transform: `translateY(${(1 - buttonIn) * 16}px)`,
            pointerEvents: buttonIn > 0.5 && !leaving ? undefined : "none",
          }}
        >
          <button type="button" onClick={close} className={PILL}>
            Got it
          </button>
          <p className="mt-3 text-[13px] leading-4 text-[#8b97a4]">Available once a week</p>
        </div>
      </div>
    </div>
  );
}
