"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Languages, Pause, Play, Repeat } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import { LOOP_CHOICES, loopHolds } from "@/lib/ayah-loop";
import { activeAyahIndex } from "@/lib/ayah-timeline";
import { scrollBehavior } from "@/lib/motion";
import { useSwipeToClose } from "@/components/use-swipe-to-close";

export type TimedAyah = {
  ayah: number;
  text: string;
  /** English meaning (Saheeh International), when the server sent one. */
  translation?: string | null;
  startSeconds: number;
  endSeconds: number;
  confidence: number;
};

export type AyahTimelineData = {
  surahNumber: number;
  surahName: string | null;
  coverage: number;
  ayat: TimedAyah[];
  /** Confirmed breaks, for Skip breaks (lib/gap-skip.ts). Absent on an old cached answer. */
  breaks?: { startSeconds: number; endSeconds: number; holds: "fatihah" | "quiet" }[];
};

/**
 * Fetches the follow-along timeline for a track, or null if it has none.
 *
 * Null is the ordinary answer: alignment needs whisper over the whole
 * recording, so it only exists for tracks that have been imported since the
 * feature landed or run through `pnpm ayat:align`. The caller shows no button
 * at all in that case rather than offering something that then fails.
 *
 * Fetched when the sheet opens rather than when the view does, so tapping
 * through is instant — and because the answer is what decides whether the
 * button appears. The payload is a few KB, tens for Al-Baqarah, against a
 * recitation that is tens of megabytes.
 */
export function useAyahTimeline(
  trackId: string | null,
  /**
   * What the timeline was measured against — the track's `audioUrl`. A cut
   * saved from Review or Cut by hand keeps the id and changes the render, and
   * the ayat's edited-time offsets with it; keyed on the id alone, Follow
   * along went on lighting every ayah after the cut late by the length of
   * what was removed, until the sheet was closed and opened again.
   */
  version: string | null = null,
): AyahTimelineData | null {
  // Keyed by what it was loaded for rather than reset when that changes:
  // clearing it would mean a setState in the effect body, which
  // `react-hooks/set-state-in-effect` forbids here, and deriving is what the
  // rule is pointing at anyway. A stale entry simply doesn't match.
  const key = trackId ? `${trackId}|${version ?? ""}` : null;
  const [loaded, setLoaded] = useState<{
    key: string;
    data: AyahTimelineData | null;
  } | null>(null);

  useEffect(() => {
    if (!trackId || !key) return;

    let cancelled = false;
    fetch(`/api/tracks/${trackId}/ayat`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        // `followAlong: false` is the server saying this timeline can't be
        // read along with (lib/read-along.ts): not offered, as if unaligned.
        if (!cancelled) setLoaded({ key, data: data?.ayat && data.followAlong !== false ? data : null });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key, data: null });
      });

    return () => {
      cancelled = true;
    };
  }, [trackId, key]);

  return loaded && loaded.key === key ? loaded.data : null;
}

/**
 * How long the view stops following the recitation after you scroll it.
 *
 * Reading ahead is the whole reason to scroll a follow-along view, and a pane
 * that yanks itself back the moment you let go can't be read ahead in. Long
 * enough to look at the next few ayat, short enough that it resumes on its own
 * rather than needing a control to put it back.
 */
const RESUME_AFTER_MS = 6000;

/**
 * How far a finger travels before a touch is a scroll rather than a tap. A
 * fingertip is never perfectly still, so `touchmove` fires during an ordinary
 * tap too; iOS itself forgives about ten points before it calls a touch a pan.
 */
const SCROLL_SLOP_PX = 10;

/**
 * `timeline` is required rather than nullable: the caller only opens this once
 * it has one, so a "still loading" state here would be unreachable, and a
 * track that has never been aligned closes the view rather than showing an
 * empty one.
 */
export default function FollowAlong({
  open,
  timeline,
  currentTime,
  onSeek,
  onClose,
  isPlaying,
  onToggle,
}: {
  open: boolean;
  timeline: AyahTimelineData;
  currentTime: number;
  onSeek: (seconds: number) => void;
  onClose: () => void;
  isPlaying: boolean;
  onToggle: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const { current, ayahLoop, setAyahLoop, readTime } = usePlayer();
  const [showMeaning, setShowMeaning] = useMeaningPreference();
  const [sizeStep, setSizeStep] = useArabicSizePreference();
  useScreenAwake(open && isPlaying);
  const [following, setFollowing] = useState(true);
  // From the header only: the list below is wherever the recitation has got
  // to, so a downward drag on it means "show me the ayat above", never "close".
  const { ref: sheetRef, dismiss } = useSwipeToClose({
    enabled: open,
    onClose,
    handle: headerRef,
    bodyDrag: false,
  });

  // Which ayah is lit is decided on every animation frame while playing, from
  // the element itself. `currentTime` arrives every 150ms, which put the
  // highlight 75ms behind the voice on average and up to 150 — on top of a
  // 300ms fade-in, all of it eating the 0.12s the route serves starts early
  // by. The owner heard that as "half the first letter is cut" on Maher's
  // Al-Kahf 2-10 (Nov 2026) while the audio put every one of those starts
  // within 20ms of the voice. State changes only when the ayah does, so this
  // costs one comparison a frame, not a render. Paused, `currentTime` is
  // exact and is used as it stands.
  const [live, setLive] = useState<{ ayat: AyahTimelineData["ayat"]; index: number } | null>(null);
  useEffect(() => {
    if (!open || !isPlaying) return;
    let raf = 0;
    const tick = () => {
      const index = activeAyahIndex(timeline.ayat, readTime());
      setLive((prev) => (prev && prev.ayat === timeline.ayat && prev.index === index ? prev : { ayat: timeline.ayat, index }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, isPlaying, timeline.ayat, readTime]);
  const heard =
    isPlaying && live && live.ayat === timeline.ayat ? live.index : activeAyahIndex(timeline.ayat, currentTime);
  // A repeat holds its ayah lit through the jump back (loopHolds), so the
  // instant the playhead reads as the next ayah never lights it or scrolls
  // the page down to it. The entry is the stretch being repeated, so a
  // second recitation of the ayah stays the one lit.
  const looped =
    ayahLoop && loopHolds(ayahLoop, isPlaying ? readTime() : currentTime)
      ? timeline.ayat.findIndex((a) => a.ayah === ayahLoop.ayah && Math.abs(a.startSeconds - ayahLoop.start) < 0.01)
      : -1;
  const active = looped >= 0 ? looped : heard;
  const activeAyah = active >= 0 ? timeline.ayat[active].ayah : null;
  // Each ayah once, at its first recitation. A reciter who goes back over
  // ayat has them in the timeline once per recitation (lib/ayah-align.ts,
  // passes); the page still shows the surah's text once, and the highlight
  // goes back up to the ayah each time it is recited again — the user's pick
  // over lighting only the first time. A tap plays the first recitation.
  const lines = uniqueAyat(timeline.ayat);

  // Turning English on or off keeps the ayah you are reading where it is on
  // screen. Every line above it grows or shrinks by its translation, so
  // without this the line being read was shoved down (or up) by however much
  // English sat above it — in the middle of a surah, off the screen. The
  // anchor is the lit ayah when it is in view, else whichever is nearest the
  // middle, which is where this view keeps the eye.
  const meaningAnchor = useRef<{ ayah: string; top: number } | null>(null);
  const toggleMeaning = () => {
    const list = listRef.current;
    if (list) {
      const view = list.getBoundingClientRect();
      const items = Array.from(list.querySelectorAll<HTMLElement>("[data-ayah]"));
      const inView = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return r.bottom > view.top && r.top < view.bottom;
      };
      const lit = activeAyah === null ? null : items.find((el) => el.dataset.ayah === String(activeAyah));
      const middle = view.top + view.height / 2;
      const anchor =
        lit && inView(lit)
          ? lit
          : items.reduce<HTMLElement | null>((best, el) => {
              const d = Math.abs(el.getBoundingClientRect().top - middle);
              return !best || d < Math.abs(best.getBoundingClientRect().top - middle) ? el : best;
            }, null);
      meaningAnchor.current = anchor
        ? { ayah: anchor.dataset.ayah ?? "", top: anchor.getBoundingClientRect().top }
        : null;
    }
    setShowMeaning(!showMeaning);
  };
  // Before paint, so the jump is never seen.
  useLayoutEffect(() => {
    const anchor = meaningAnchor.current;
    const list = listRef.current;
    meaningAnchor.current = null;
    if (!anchor || !list) return;
    const el = list.querySelector<HTMLElement>(`[data-ayah="${anchor.ayah}"]`);
    if (el) list.scrollTop += el.getBoundingClientRect().top - anchor.top;
  }, [showMeaning]);

  // Hands the view back to the recitation a few seconds after you stop
  // scrolling. Touch and wheel rather than the scroll event itself, because a
  // scroll event can't say whether it came from a finger or from the
  // scrollIntoView below — listening to that would make the view stop
  // following the moment it followed.
  //
  // A touch only counts once the finger has travelled. It was `touchstart`,
  // and every tap begins with one — so tapping an ayah to hear it seeked the
  // audio and, in the same gesture, told the view to stop following for six
  // seconds: the highlight moved and the page stayed where it was.
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const list = listRef.current;
    if (!list || !open) return;

    const pause = () => {
      setFollowing(false);
      clearTimeout(resumeTimer.current);
      resumeTimer.current = setTimeout(
        () => setFollowing(true),
        RESUME_AFTER_MS,
      );
    };

    let startY: number | null = null;
    const onTouchStart = (e: TouchEvent) => {
      startY = e.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY;
      if (startY === null || y === undefined) return;
      if (Math.abs(y - startY) >= SCROLL_SLOP_PX) pause();
    };

    list.addEventListener("touchstart", onTouchStart, { passive: true });
    list.addEventListener("touchmove", onTouchMove, { passive: true });
    list.addEventListener("wheel", pause, { passive: true });
    return () => {
      clearTimeout(resumeTimer.current);
      list.removeEventListener("touchstart", onTouchStart);
      list.removeEventListener("touchmove", onTouchMove);
      list.removeEventListener("wheel", pause);
    };
  }, [open]);

  // Tapping an ayah is asking to be taken to it, so it also ends a pause left
  // over from scrolling there — otherwise reading ahead and tapping what you
  // found seeks the audio and leaves the page parked for the rest of the six
  // seconds.
  const seekTo = (seconds: number) => {
    clearTimeout(resumeTimer.current);
    setFollowing(true);
    onSeek(seconds);
  };

  /** Repeats `entry` `times` over (null: until stopped), from a fresh count. */
  const loopAyah = (entry: TimedAyah, times: number | null) => {
    if (!current) return;
    setAyahLoop({
      trackId: current.id,
      ayah: entry.ayah,
      start: entry.startSeconds,
      end: entry.endSeconds,
      left: times,
      times,
    });
  };

  // The ayah a repeat would take: the one being recited, or between ayat the
  // next one to come.
  const loopTarget =
    active >= 0
      ? timeline.ayat[active]
      : (timeline.ayat.find((a) => a.startSeconds > currentTime) ?? null);

  /** The button cycles 3×, 5×, until stopped, off. */
  const cycleLoop = () => {
    if (!loopTarget) return;
    const at = ayahLoop ? LOOP_CHOICES.indexOf(ayahLoop.times) : -1;
    const next = at + 1 < LOOP_CHOICES.length ? LOOP_CHOICES[at + 1] : undefined;
    if (next === undefined) {
      setAyahLoop(null);
      return;
    }
    // Changing the count keeps the stretch being repeated. Looking the ayah up
    // again by number found its *first* recitation, so on a recording where
    // the reciter goes back (Gebril's Al-Alaq, 1-5 twice) a repeat set in the
    // second pass jumped back a minute when 3x was changed to 5x.
    if (ayahLoop) {
      setAyahLoop({ ...ayahLoop, left: next, times: next });
      return;
    }
    loopAyah(loopTarget, next);
    if (!isPlaying) onToggle();
  };

  // Keyed on the ayah number, not the index, so this fires once when the
  // recitation moves on rather than on every `currentTime` tick — the sheet
  // re-renders several times a second while playing.
  useEffect(() => {
    if (!open || !following || activeAyah === null) return;
    listRef.current
      ?.querySelector(`[data-ayah="${activeAyah}"]`)
      ?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  }, [open, following, activeAyah]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={sheetRef}
      className="sheet-rise fixed inset-0 z-60 flex flex-col bg-bg pt-safe pb-safe"
    >
      <header ref={headerRef} className="relative flex items-center justify-between px-4 py-1">
        <button
          onClick={dismiss}
          aria-label="Close follow along"
          className="flex h-12 w-12 items-center justify-center rounded-full text-muted transition hover:text-text"
        >
          <ChevronDown size={22} />
        </button>
        {/* In the room between the two controls, centred there and cut
            short if it must be: the size control is wider than the chevron
            now, and a name centred on the screen ran under it. */}
        <p className="pointer-events-none min-w-0 flex-1 truncate px-2 text-center text-xs font-medium tracking-wide text-muted uppercase">
          {timeline.surahName ?? "Follow along"}
        </p>
        {/* The Arabic's size, remembered on this phone. A minus, a plus and
            a dot for each size with the ones reached lit: the owner's pick
            from mock-ups (Nov 2026) over two bare letters, which said
            neither which size was on nor how many there were, and whose
            greyed one read as switched off. Each letter is a 48px target;
            the pill is only their backdrop. */}
        <div className="flex h-10 shrink-0 items-center rounded-full bg-surface-2" data-size-step={sizeStep}>
          <button
            onClick={() => setSizeStep(sizeStep - 1)}
            disabled={sizeStep === 0}
            aria-label="Smaller text"
            className="-my-1 flex h-12 w-11 items-center justify-center text-[13px] font-semibold text-text transition disabled:opacity-30"
          >
            A−
          </button>
          <span aria-hidden className="flex items-center gap-1">
            {ARABIC_SIZES.map((size, i) => (
              <span key={size} className={`h-1.5 w-1.5 rounded-full ${i <= sizeStep ? "bg-accent" : "bg-muted/35"}`} />
            ))}
          </span>
          <button
            onClick={() => setSizeStep(sizeStep + 1)}
            disabled={sizeStep === ARABIC_SIZES.length - 1}
            aria-label="Larger text"
            className="-my-1 flex h-12 w-11 items-center justify-center text-[17px] font-semibold text-text transition disabled:opacity-30"
          >
            A+
          </button>
        </div>
      </header>

      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto px-6"
        // Half a screen of padding top and bottom so the first and last ayah
        // can still be scrolled to the middle, where every other ayah is read.
        // Without it the highlight sits at the top of the screen for the
        // opening and the bottom for the ending, and the eye has to go looking
        // for it exactly where the recitation is hardest to follow.
        //
        // On the list inside rather than on this scroller: padding counts
        // toward a box's smallest size, so 90vh of it here stopped the
        // scroller shrinking and pushed the play button below the screen.
      >
        <ul className="mx-auto w-full max-w-lg" style={{ paddingTop: "40vh", paddingBottom: "50vh" }}>
          {lines.map((ayah) => {
            const isActive = ayah.ayah === activeAyah;
            return (
              <li key={ayah.ayah} data-ayah={ayah.ayah}>
                <button
                  onClick={() => {
                    // While repeating, a tap moves the repeat to that ayah.
                    if (ayahLoop) loopAyah(ayah, ayahLoop.times);
                    seekTo(ayah.startSeconds);
                  }}
                  // Right-aligned rather than centred: Arabic is read from the
                  // right, so a centred column makes every line start in a
                  // different place.
                  className={`w-full py-3 text-right ${
                    // On at once, off with a fade: a fade-in is a delay the
                    // eye reads as the light arriving late.
                    isActive ? "text-accent" : "text-muted/50 transition-colors duration-300"
                  } ${ayahLoop?.ayah === ayah.ayah ? "rounded-xl bg-accent/8" : ""}`}
                  dir="rtl"
                  lang="ar"
                >
                  <span className={`font-arabic ${ARABIC_SIZES[sizeStep]} leading-[2.2]`}>{ayah.text}</span>
                  {/* Ayah 0 is the Basmala, which every surah but At-Tawbah
                      opens with and which is not one of its numbered ayat —
                      Al-Fatihah counts it as ayah 1 and so never reaches
                      here. It gets the line and the highlight like anything
                      else, and no number, because it hasn't got one. */}
                  {ayah.ayah > 0 && (
                    <span
                      className={`ms-2 align-middle text-xs ${
                        isActive ? "text-accent/70" : "text-muted/40"
                      }`}
                    >
                      {ayah.ayah}
                    </span>
                  )}
                  {showMeaning && ayah.translation && (
                    <span
                      dir="ltr"
                      lang="en"
                      className={`meaning-in mt-1 block text-left text-[15px] leading-relaxed ${
                        isActive ? "text-text/85" : "text-muted/45"
                      }`}
                    >
                      {ayah.translation}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Pausing to dwell on an ayah is what reading along is for, and there
          was no way to do it here: the view covers the player, so it meant
          closing, pausing and opening again — found in the Simulator. In the
          footer rather than over the text, so it never sits on a line being
          read, and at the bottom, where a thumb already is. */}
      <footer className="relative flex shrink-0 flex-col items-center border-t border-border/40 px-4 pt-2 pb-3">
        {/* Its own line, never over the text: the ayah being repeated is
            exactly the one someone is reading. */}
        <p
          aria-live="polite"
          className={`mb-2 h-4 text-xs font-semibold text-accent ${ayahLoop ? "" : "invisible"}`}
        >
          {ayahLoop
            ? `Repeating ayah ${ayahLoop.ayah}${ayahLoop.left === null ? " until you stop" : ` · ${ayahLoop.left} to go`}`
            : " "}
        </p>
        <div className="relative flex w-full items-center justify-center">
        <button
          type="button"
          onClick={cycleLoop}
          disabled={!loopTarget && !ayahLoop}
          aria-pressed={Boolean(ayahLoop)}
          aria-label={
            ayahLoop
              ? `Repeating ayah ${ayahLoop.ayah} ${ayahLoop.times === null ? "until stopped" : `${ayahLoop.times} times`}. Tap to change.`
              : "Repeat this ayah"
          }
          className={`absolute left-6 flex h-12 min-w-12 items-center justify-center gap-1 rounded-full px-3 text-sm font-bold transition active:scale-95 disabled:opacity-30 ${
            ayahLoop ? "bg-accent text-black" : "bg-surface-2 text-text"
          }`}
        >
          <Repeat size={18} />
          {ayahLoop && <span>{ayahLoop.times === null ? "∞" : `${ayahLoop.times}×`}</span>}
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-label={isPlaying ? "Pause" : "Play"}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-text text-bg transition active:scale-95"
        >
          {isPlaying ? (
            <Pause size={22} fill="currentColor" />
          ) : (
            <Play size={22} fill="currentColor" className="ml-0.5" />
          )}
        </button>
        {/* English under each ayah, off by default; remembered on this
            phone. Opposite Repeat and drawn like it, as the translate mark
            Safari and Apple Music's lyrics use: it was "EN" in the top
            corner, which read as a language setting and sat out of a
            thumb's reach (Nov 2026). */}
        <button
          type="button"
          onClick={toggleMeaning}
          aria-pressed={showMeaning}
          aria-label={showMeaning ? "Hide English meaning" : "Show English meaning"}
          className={`absolute right-6 flex h-12 min-w-12 items-center justify-center rounded-full px-3 transition active:scale-95 ${
            showMeaning ? "bg-accent text-black" : "bg-surface-2 text-text"
          }`}
        >
          <Languages size={18} />
        </button>
        </div>
      </footer>
    </div>
  );
}

function uniqueAyat(ayat: TimedAyah[]): TimedAyah[] {
  const seen = new Set<number>();
  return ayat.filter((a) => (seen.has(a.ayah) ? false : (seen.add(a.ayah), true)));
}

const MEANING_KEY = "layl:show-meaning";

/**
 * Whether English is shown, remembered on this phone. Read through
 * useSyncExternalStore so the first render on the server (always off) and
 * the stored choice on the phone don't fight over hydration.
 */
function useMeaningPreference(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    subscribeMeaning,
    () => {
      try {
        return window.localStorage.getItem(MEANING_KEY) === "1";
      } catch {
        return false;
      }
    },
    () => false,
  );
  const set = (value: boolean) => {
    try {
      window.localStorage.setItem(MEANING_KEY, value ? "1" : "0");
    } catch {
      /* private browsing: it just won't be remembered */
    }
    window.dispatchEvent(new Event(MEANING_KEY));
  };
  return [on, set];
}

function subscribeMeaning(callback: () => void) {
  window.addEventListener(MEANING_KEY, callback);
  return () => window.removeEventListener(MEANING_KEY, callback);
}

/**
 * The Arabic's sizes, smallest first; the second is the one it opens at.
 * Five, a little apart, so each press of the stepper is a change you can
 * see. There were four (20, 24, 30, 36px) and a step saved then still means
 * about the same size now. Classes written out whole so Tailwind sees them.
 */
const ARABIC_SIZES = ["text-[22px]", "text-[26px]", "text-[30px]", "text-[35px]", "text-[41px]"] as const;
const DEFAULT_SIZE_STEP = 1;
const SIZE_KEY = "layl:arabic-size";

/** The Arabic's size, remembered on this phone; the same pattern as English. */
function useArabicSizePreference(): [number, (step: number) => void] {
  const step = useSyncExternalStore(
    subscribeSize,
    () => {
      try {
        const n = Number(window.localStorage.getItem(SIZE_KEY));
        return Number.isInteger(n) && n >= 0 && n < ARABIC_SIZES.length && window.localStorage.getItem(SIZE_KEY) !== null
          ? n
          : DEFAULT_SIZE_STEP;
      } catch {
        return DEFAULT_SIZE_STEP;
      }
    },
    () => DEFAULT_SIZE_STEP,
  );
  const set = (value: number) => {
    const clamped = Math.max(0, Math.min(ARABIC_SIZES.length - 1, value));
    try {
      window.localStorage.setItem(SIZE_KEY, String(clamped));
    } catch {
      /* private browsing: it just won't be remembered */
    }
    window.dispatchEvent(new Event(SIZE_KEY));
  };
  return [step, set];
}

function subscribeSize(callback: () => void) {
  window.addEventListener(SIZE_KEY, callback);
  return () => window.removeEventListener(SIZE_KEY, callback);
}

/**
 * Keeps the screen on while `on` (the owner's pick, Nov 2026): reading along,
 * the phone dimmed and locked mid-surah. Only while follow-along is open and
 * playing; paused or closed, the phone sleeps as it always does. The Screen
 * Wake Lock API — iOS releases the lock whenever the app is hidden, so it is
 * asked for again on coming back. Where the API is missing, nothing happens.
 */
function useScreenAwake(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock
        .request("screen")
        .then((l) => {
          if (cancelled) void l.release();
          else lock = l;
        })
        .catch(() => {});
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
