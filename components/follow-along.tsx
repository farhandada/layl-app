"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Languages, Pause, Play, Repeat, Repeat1, SkipBack, SkipForward, WholeWord } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import { PassageBox, PassageEnds, type Span } from "@/components/passage-box";
import { LOOP_CHOICES, loopLit, loopOver, loopRun, passageRun, stretchTo } from "@/lib/ayah-loop";
import { activeAyahIndex, placeAyahIndex } from "@/lib/ayah-timeline";
import { scrollBehavior } from "@/lib/motion";
import { chooseFitSize, longestTexts } from "@/lib/arabic-fit";
import { formatTime } from "@/lib/types";
import { wordIndexAt } from "@/lib/word-light";
import { WordPatch } from "@/lib/word-patch";
import { useSwipeToClose } from "@/components/use-swipe-to-close";

export type TimedAyah = {
  ayah: number;
  text: string;
  /** English meaning (Saheeh International), when the server sent one. */
  translation?: string | null;
  startSeconds: number;
  endSeconds: number;
  confidence: number;
  /**
   * When each word starts, one per word of `text` split on whitespace, in
   * the same time as the ayah. Only where the words measured cleanly
   * (lib/word-light.ts); absent, the ayah lights whole.
   */
  wordStarts?: number[];
  wordOrder?: number[];
  groupStarts?: number[];
  groupFirst?: number[];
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
 * How far inside the list's edge the lit ayah must be to count as on screen.
 * The list fades out toward both edges, so an ayah a few points in is there
 * and can't be read.
 */
const AWAY_EDGE_PX = 48;

/**
 * Where the recitation's ayah (`data-place`: the lit one, or between ayat the
 * one last recited) is when it isn't on screen, or null when it is.
 */
function whereIsPlace(list: HTMLElement): "up" | "down" | null {
  const lit = list.querySelector<HTMLElement>("[data-place]");
  if (!lit) return null;
  const view = list.getBoundingClientRect();
  const r = lit.getBoundingClientRect();
  if (r.bottom < view.top + AWAY_EDGE_PX) return "up";
  if (r.top > view.bottom - AWAY_EDGE_PX) return "down";
  return null;
}

/** What an ayah is called on a button: the Basmala has no number (ayah 0). */
const ayahName = (ayah: number) => (ayah === 0 ? "Basmala" : `Ayah ${ayah}`);

const END_OF_AYAH = "\u06DD";
/** The number as the mushaf writes it, for inside the end-of-ayah mark. */
function arabicDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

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
  const { current, ayahLoop, setAyahLoop, readTime, seek, duration } = usePlayer();
  const [showMeaning, setShowMeaning] = useMeaningPreference();
  // A size chosen with A−/A+ (a step), or null: fit the recitation, the
  // largest size at which its longest ayah can be read in place
  // (lib/arabic-fit.ts). Measured on the page, so it lives in a store the
  // layout effect below writes and the render reads before the first paint.
  const [chosenStep, setChosenStep] = useArabicSizePreference();
  const [fit] = useState(createFitStore);
  const fittedPx = useSyncExternalStore(fit.subscribe, fit.get, fit.get);
  const arabicPx = chosenStep !== null ? ARABIC_SIZES[chosenStep] : (fittedPx ?? FIT_BEFORE_MEASURED);
  const sizeStep = Math.max(0, ARABIC_SIZES.findLastIndex((size) => size <= arabicPx));
  const [following, setFollowing] = useState(true);
  // Where the lit ayah is once you have scrolled it off the screen: the way
  // back is then a pill to tap, not the page moving by itself.
  const [away, setAway] = useState<"up" | "down" | null>(null);
  const [sheet, setSheet] = useState<"none" | "repeat" | "text">("none");
  // Repeat: the passage being chosen on the page, and where in the timeline
  // it was opened (`near`), so a reciter who goes back is repeated in the
  // pass being heard. Kept after, for the box to fade where it stood.
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<(Span & { near: number }) | null>(null);
  const [repeatOpening, setRepeatOpening] = useState(0);
  const closeRepeat = useRef<(() => void) | null>(null);
  const afterRepeat = useRef<"none" | "repeat" | "text">("none");
  // From the header only: the list below is wherever the recitation has got
  // to, so a downward drag on it means "show me the ayat above", never "close".
  const { ref: sheetRef, dismiss } = useSwipeToClose({
    enabled: open && !choosing,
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
  // A repeat holds its last ayah lit through the jump back (loopLit), so the
  // instant the playhead reads as the next ayah never lights it or scrolls
  // the page down to it. By place in the timeline, so a second recitation of
  // an ayah stays the one lit.
  const repeating = ayahLoop ? loopRun(timeline.ayat, ayahLoop) : null;
  const active =
    ayahLoop && repeating ? loopLit(ayahLoop, repeating, isPlaying ? readTime() : currentTime, heard) : heard;
  const activeAyah = active >= 0 ? timeline.ayat[active].ayah : null;
  // Where the page is kept: the lit ayah, or between ayat the one last
  // recited (placeAyahIndex). The way back points here, so a pause between
  // ayat neither hides it nor counts as having come back.
  const place = active >= 0 ? active : placeAyahIndex(timeline.ayat, isPlaying ? readTime() : currentTime);
  const placeAyah = place >= 0 ? timeline.ayat[place].ayah : null;

  // Word by word (lib/word-light.ts, lib/word-patch.ts): a patch behind the
  // word being recited, in an ayah whose words measured cleanly. Per frame,
  // straight on the DOM like the ayah tick above, and only when the word
  // does. A glide only from the word before while playing; a seek, a new
  // ayah or a pause places it. Paused, once, on the element's own time.
  const [wordsOn, setWordsOn] = useWordLightPreference();
  const hasWords = timeline.ayat.some((a) => a.wordStarts || a.groupStarts);
  const activeEntry = active >= 0 ? timeline.ayat[active] : null;
  // An ayah lit in part (lib/word-light.ts): the same light, some of its
  // starts lighting several words together. `groupFirst` says which.
  const wordStarts = wordsOn ? (activeEntry?.wordStarts ?? activeEntry?.groupStarts) : undefined;
  const wordOrder = activeEntry?.wordStarts ? activeEntry.wordOrder : undefined;
  const groupFirst = activeEntry?.wordStarts ? undefined : activeEntry?.groupFirst;
  const pausedAt = isPlaying ? null : currentTime;
  const patchLayerRef = useRef<HTMLLIElement>(null);
  const patchRef = useRef<WordPatch | null>(null);
  // Which word was lit, across runs of the effect below: a new run for the
  // same ayah carries on from it (and may glide); a new ayah never does.
  const litWordRef = useRef<{ entry: TimedAyah; index: number } | null>(null);
  // Set when the switch turns the light on, so it arrives with a fade.
  const fadeInRef = useRef(false);
  useEffect(() => {
    const layer = patchLayerRef.current;
    if (!open || !layer) return;
    const patch = (patchRef.current ??= new WordPatch(layer));
    if (!wordStarts || !activeEntry || activeAyah === null) {
      patch.hide();
      litWordRef.current = null;
      return;
    }
    const li = listRef.current?.querySelector(`li[data-ayah="${activeAyah}"]`);
    const spans = li ? Array.from(li.querySelectorAll<HTMLElement>("[data-word]")) : [];
    // Start i lights word wordOrder[i]: a reciter going back inside the
    // ayah has more starts than words (lib/word-light.ts).
    const wordOf = (i: number) => (groupFirst ? groupFirst[i] : wordOrder ? wordOrder[i] : i);
    // The last word start i lights: itself, but for a group lit together.
    const lastOf = (i: number) => (groupFirst ? (i + 1 < groupFirst.length ? groupFirst[i + 1] : spans.length) - 1 : wordOf(i));
    if (
      groupFirst
        ? groupFirst.length !== wordStarts.length || groupFirst[groupFirst.length - 1] >= spans.length
        : wordOrder
          ? wordOrder.some((k) => k >= spans.length)
          : spans.length !== wordStarts.length
    ) {
      patch.hide();
      return;
    }
    let raf = 0;
    // The first frame of every run marks its word: the cleanup of the run
    // before cleared the marks, even when the word itself carries on (a
    // pause re-runs this with the same word lit).
    let first = true;
    const paint = () => {
      const index = wordIndexAt(wordStarts, readTime());
      const prev = litWordRef.current;
      if (first || !prev || prev.entry !== activeEntry || prev.index !== index) {
        first = false;
        const word = index < 0 ? -1 : wordOf(index);
        const last = index < 0 ? -1 : lastOf(index);
        spans.forEach((el, i) => el.toggleAttribute("data-now", i >= word && i <= last && index >= 0));
        if (index < 0) patch.hide();
        else
          patch.show(last > word ? spans.slice(word, last + 1) : spans[word], {
            // On to the next word as said; going back is placed, like a seek.
            glide:
              isPlaying &&
              prev?.entry === activeEntry &&
              prev.index === index - 1 &&
              lastOf(index - 1) === word - 1,
            fadeIn: fadeInRef.current,
          });
        fadeInRef.current = false;
        litWordRef.current = { entry: activeEntry, index };
      }
      if (isPlaying) raf = requestAnimationFrame(paint);
    };
    paint();
    // The text moving under it — the size, English, the phone turning — is
    // followed at once, never glided.
    const watch = new ResizeObserver(() => patch.relayout());
    watch.observe(listRef.current?.querySelector("ul") ?? layer);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      spans.forEach((el) => el.removeAttribute("data-now"));
    };
  }, [open, wordStarts, wordOrder, groupFirst, activeEntry, activeAyah, isPlaying, readTime, pausedAt]);
  const toggleWords = () => {
    fadeInRef.current = !wordsOn;
    setWordsOn(!wordsOn);
  };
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

    // Back to following by itself only while the lit ayah is still on
    // screen. Scrolled right away from it, the page stays where you put it
    // and "Back to ayah N" is the way back: it used to snap back after six
    // seconds wherever you were, mid-sentence if you were reading ahead.
    const pause = () => {
      setFollowing(false);
      clearTimeout(resumeTimer.current);
      resumeTimer.current = setTimeout(() => {
        resumeTimer.current = undefined;
        const where = whereIsPlace(list);
        setAway(where);
        if (!where) setFollowing(true);
      }, RESUME_AFTER_MS);
    };

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setAway(whereIsPlace(list));
      });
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
    list.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(resumeTimer.current);
      resumeTimer.current = undefined;
      cancelAnimationFrame(frame);
      list.removeEventListener("scroll", onScroll);
      list.removeEventListener("touchstart", onTouchStart);
      list.removeEventListener("touchmove", onTouchMove);
      list.removeEventListener("wheel", pause);
    };
  }, [open]);

  // Tapping an ayah is asking to be taken to it, so it also ends a pause left
  // over from scrolling there — otherwise reading ahead and tapping what you
  // found seeks the audio and leaves the page parked for the rest of the six
  // seconds.
  //
  // `recenter` makes the placing below happen even when the ayah hasn't
  // changed: an ayah taller than the list is otherwise placed only as it
  // lights, so "Back to ayah N" on one hid the pill and left the page where
  // it was, paused, or jumped it there 0.7s later, playing (Al-Baqarah 22 at
  // the largest size, Nov 30 2026).
  const [recenter, setRecenter] = useState(0);
  const follow = () => {
    clearTimeout(resumeTimer.current);
    resumeTimer.current = undefined;
    setFollowing(true);
    setAway(null);
    setRecenter((n) => n + 1);
  };
  const seekTo = (seconds: number) => {
    follow();
    onSeek(seconds);
  };

  /** Repeats a run of the timeline `times` over (null: until stopped), from a fresh count. */
  const loopEntries = (run: { first: number; last: number }, times: number | null) => {
    if (current) setAyahLoop(loopOver(current.id, timeline.ayat, run, times));
  };

  // The ayah a repeat would take: the one being recited, or between ayat the
  // next one to come.
  const loopTarget = active >= 0 ? active : timeline.ayat.findIndex((a) => a.startSeconds > currentTime);

  const openRepeat = () => {
    if (ayahLoop && repeating) setPicked({ from: ayahLoop.ayah, to: ayahLoop.lastAyah, near: repeating.first });
    else if (loopTarget >= 0) {
      const { ayah } = timeline.ayat[loopTarget];
      setPicked({ from: ayah, to: ayah, near: loopTarget });
    } else return;
    setChoosing(true);
    // Tapped again while the sheet is still sliding away: it comes back up.
    if (sheet === "repeat") afterRepeat.current = "repeat";
    else setSheet("repeat");
  };

  /** The box as it is dragged; `pick` is where it is let go. */
  const showPick = (span: Span) => {
    if (picked && passageRun(timeline.ayat, span.from, span.to, picked.near)) setPicked({ ...span, near: picked.near });
  };
  // Already repeating, the new passage is what repeats, at the count it had.
  const pick = (span: Span) => {
    if (!picked) return;
    const run = passageRun(timeline.ayat, span.from, span.to, picked.near);
    if (!run) return;
    showPick(span);
    if (!ayahLoop || (ayahLoop.ayah === span.from && ayahLoop.lastAyah === span.to)) return;
    loopEntries(run, ayahLoop.times);
    const t = now();
    if (t < timeline.ayat[run.first].startSeconds - 0.25 || t >= timeline.ayat[run.last].endSeconds) {
      seek(timeline.ayat[run.first].startSeconds);
    }
  };

  /** Off, or a count (null: until stopped), from the Repeat sheet. */
  const chooseLoop = (times: number | null | "off") => {
    setChoosing(false);
    closeRepeat.current?.();
    if (times === "off") {
      setAyahLoop(null);
      return;
    }
    // Changing the count keeps the stretch being repeated. Looking the ayah up
    // again by number found its *first* recitation, so on a recording where
    // the reciter goes back (Gebril's Al-Alaq, 1-5 twice) a repeat set in the
    // second pass jumped back a minute when 3x was changed to 5x.
    if (ayahLoop) {
      setAyahLoop({ ...ayahLoop, left: times, times });
      follow();
      return;
    }
    const run = picked && passageRun(timeline.ayat, picked.from, picked.to, picked.near);
    if (!run) return;
    loopEntries(run, times);
    // The one ayah being recited carries on from where it is. A passage, or
    // an ayah the reciter has since left, is heard from its beginning.
    // (Going there plays, as a tap on an ayah does.)
    if (run.first !== run.last || run.first !== loopTarget) {
      seekTo(timeline.ayat[run.first].startSeconds);
      return;
    }
    follow();
    if (!isPlaying) onToggle();
  };

  /**
   * To an entry of the timeline while a repeat is on. One ayah's repeat moves
   * there with you. A passage's stays put: inside it you carry on repeating
   * from there, and outside it is over.
   */
  const goWhileRepeating = (index: number) => {
    if (!ayahLoop) return;
    if (ayahLoop.ayah === ayahLoop.lastAyah) loopEntries({ first: index, last: index }, ayahLoop.times);
    else if (!repeating || index < repeating.first || index > repeating.last) setAyahLoop(null);
  };
  const tapAyah = (entry: TimedAyah) => {
    if (choosing && picked) {
      pick(stretchTo(picked.from, picked.to, entry.ayah));
      return;
    }
    let index = timeline.ayat.indexOf(entry);
    if (ayahLoop && repeating && repeating.first !== repeating.last) {
      // Said twice, the one in the passage.
      const inside = timeline.ayat.findIndex((a, i) => i >= repeating.first && i <= repeating.last && a.ayah === entry.ayah);
      if (inside >= 0) index = inside;
    }
    goWhileRepeating(index);
    seekTo(timeline.ayat[index].startSeconds);
  };

  // Back and forward an ayah, in recited order (a reciter who goes back has
  // an ayah in the timeline twice). Back is a music player's back: the start
  // of this ayah first, the one before it when already at the start.
  const now = () => (isPlaying ? readTime() : currentTime);
  const nextEntry = timeline.ayat.find((a) => a.startSeconds > now() + 0.05) ?? null;
  const stepAyah = (direction: 1 | -1) => {
    const t = now();
    let target: TimedAyah | null = nextEntry;
    if (direction < 0) {
      const at = active >= 0 ? active : timeline.ayat.findIndex((a) => a.startSeconds > t);
      const here = active >= 0 ? timeline.ayat[active] : null;
      target =
        here && t - here.startSeconds > BACK_RESTARTS_AFTER_SECONDS
          ? here
          : (timeline.ayat[(at < 0 ? timeline.ayat.length : at) - 1] ?? timeline.ayat[0] ?? null);
    }
    if (!target) return;
    goWhileRepeating(timeline.ayat.indexOf(target));
    seekTo(target.startSeconds);
  };

  // Brings the lit ayah to the middle whenever it changes. Every ayah is the
  // one size, lit or not, so nothing on the page moves but the scroll: for a
  // day (Nov 27 2026) the lit ayah was drawn larger than the rest, and each
  // change shrank one block and grew the next. Held still by measurement it
  // still read as a lurch, and the owner said so the same day: "when it goes
  // from one ayah to the next it just looks a little bit weird … make it the
  // same size". A layout effect, so the first placing on opening is never
  // seen from the top of the surah.
  // The fitted size, measured before the first paint of an opening and again
  // when Amiri arrives or the screen changes size. Declared ahead of the
  // placing below, which must measure the ayat at the size they will have.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    const texts = longestTexts(timeline.ayat.map((a) => a.text));
    const measure = () => {
      const sample = list.querySelector<HTMLElement>('[data-ayah] [lang="ar"]');
      if (!sample || texts.length === 0) return;
      // A copy of a real line — its font, line height and balancing — at the
      // real line's width, with an end mark of three digits on every text.
      const probe = sample.cloneNode(false) as HTMLElement;
      probe.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;width:${sample.clientWidth}px`;
      list.appendChild(probe);
      const tallestAt = (size: number) => {
        probe.style.fontSize = `${size}px`;
        let tallest = 0;
        for (const text of texts) {
          probe.textContent = `${text} ${END_OF_AYAH}${arabicDigits(286)}`;
          tallest = Math.max(tallest, probe.offsetHeight);
        }
        return tallest;
      };
      fit.set(chooseFitSize(tallestAt, list.clientHeight * TALL_READING_SHARE));
      probe.remove();
    };
    measure();
    let live = true;
    document.fonts?.ready.then(() => {
      if (live) measure();
    });
    const resized = new ResizeObserver(measure);
    resized.observe(list);
    return () => {
      live = false;
      resized.disconnect();
    };
  }, [open, timeline.ayat, fit]);

  const opened = useRef(false);
  const placed = useRef<number | null>(null);
  const recentered = useRef(0);
  const placedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) {
      opened.current = false;
      placed.current = null;
      placedAt.current = null;
      return;
    }
    // The size the ayat are drawn at changed under the last placing: the
    // first opening of a recitation places at the default size, and the fit
    // above only lands in the render after (React applies its store's new
    // value once this commit's layout effects have all run). Placed again as
    // if opening — straight there, a tall ayah included — or Ya-Sin, fitted
    // at 36, glided from a 28px offset and Al-Baqarah 282 was left off the
    // screen (bug dive, Dec 1 2026).
    const resized = placedAt.current !== null && placedAt.current !== sizeStep;
    placedAt.current = sizeStep;
    if (resized) opened.current = false;
    const want = placeAyah === null ? null : list.querySelector<HTMLElement>(`[data-ayah="${placeAyah}"]`);
    const changed = placed.current !== placeAyah || recentered.current !== recenter;
    placed.current = placeAyah;
    recentered.current = recenter;
    // Straight there on opening; a glide from the top of a long surah is a
    // second of blur before the first ayah can be read.
    //
    // An ayah taller than the list (Al-Baqarah 282 is a page) can't be
    // centred without losing both ends, so it is put with its first line
    // just under the top fade. And it is only placed when it becomes the lit
    // one: reading down it by hand and then being followed again would
    // otherwise throw you back to its first line every six seconds.
    if (following && !choosing && want) {
      const room = list.clientHeight;
      const tall = want.offsetHeight > room * TALL_AYAH_SHARE;
      const behavior = opened.current ? scrollBehavior() : "auto";
      if (!tall) want.scrollIntoView({ behavior, block: "center" });
      else if (changed || !opened.current) {
        const top = want.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
        list.scrollTo({ top: top - room * TALL_AYAH_TOP, behavior });
      }
    }
    opened.current = true;
    // The lit ayah can walk on or off the screen with nobody scrolling.
    // Parked with it back in view and no resume pending, follow again.
    const id = requestAnimationFrame(() => {
      const where = whereIsPlace(list);
      setAway(where);
      if (!where && !resumeTimer.current) setFollowing(true);
    });
    return () => cancelAnimationFrame(id);
  }, [open, following, choosing, placeAyah, recenter, timeline.ayat, sizeStep]);

  // An ayah taller than the list is read down in time with the reciter: its
  // Arabic moves up the screen at the pace the ayah is recited, so the words
  // being said stay on it without a finger. By time, not by word — nothing
  // here knows where in an ayah a word falls — which over a page-long ayah
  // is within a line or two, and a line or two is on screen. It waits for
  // the glide that placed the ayah, and stops the moment you scroll.
  useEffect(() => {
    const list = listRef.current;
    if (!open || !following || choosing || !isPlaying || !activeEntry || !list) return;
    const el = list.querySelector<HTMLElement>(`[data-ayah="${activeEntry.ayah}"]`);
    const arabic = el?.querySelector<HTMLElement>('[lang="ar"]');
    const room = list.clientHeight;
    if (!el || !arabic || el.offsetHeight <= room * TALL_AYAH_SHARE) return;
    const extra = arabic.offsetHeight - room * TALL_READING_SHARE;
    const length = activeEntry.endSeconds - activeEntry.startSeconds;
    if (extra <= 0 || length <= 0) return;
    const began = performance.now();
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (performance.now() - began < TALL_GLIDE_AFTER_MS) return;
      const done = Math.min(1, Math.max(0, (readTime() - activeEntry.startSeconds) / length));
      const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
      const target = top - room * TALL_AYAH_TOP + done * extra;
      if (Math.abs(list.scrollTop - target) > 0.5) list.scrollTop = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, following, choosing, isPlaying, activeEntry, readTime, showMeaning, sizeStep]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // A sheet over this view takes its own Escape.
      if (e.key === "Escape" && sheet === "none") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, sheet]);

  if (!open) return null;

  const max = duration > 0 ? duration : current?.durationSeconds || 0;
  const progress = max > 0 ? (Math.min(currentTime, max) / max) * 100 : 0;
  const spanName = (from: number, to: number) => {
    const one = (n: number) => ayahName(n).toLowerCase().replace("basmala", "the Basmala");
    return from === to ? one(from) : `${one(from)} to ${one(to).replace("ayah ", "")}`;
  };
  // What the box is round: what is being chosen, else what is repeating.
  const marked = choosing || repeating !== null;
  const boxed: Span | null = !choosing && ayahLoop && repeating ? { from: ayahLoop.ayah, to: ayahLoop.lastAyah } : picked;
  const inBox = (ayah: number) => marked && boxed !== null && ayah >= boxed.from && ayah <= boxed.to;
  const preview = (active >= 0 ? timeline.ayat[active] : null) ?? lines.find((a) => a.ayah > 0) ?? lines[0];
  // Two chips of one fixed width each. Sized to their words and centred as a
  // pair they slid sideways whenever "Repeat ayah" became its count, English
  // with it (seen in the Simulator; the owner: "it goes out of place and
  // doesn't stay into place"). On is green words in a green ring: as a faint
  // tint alone it was hard to tell from off, and filled solid the pair was a
  // green bar across the bottom of a screen whose one accent is the ayah mark.
  const chip = (on: boolean) =>
    `flex h-12 min-w-0 items-center justify-center gap-1.5 rounded-full px-1.5 text-sm font-semibold transition-colors disabled:opacity-30 ${
      on ? "bg-accent/15 text-accent ring-[1.5px] ring-accent/80 ring-inset" : "bg-surface-2 text-text"
    }`;

  return (
    <div
      ref={sheetRef}
      className="sheet-rise fixed inset-0 z-60 flex flex-col bg-bg pt-safe pb-safe"
      style={{ "--ar": `${arabicPx}px` } as React.CSSProperties}
    >
      {/* The night card's blue, faintly, behind the ayah being read. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_55%_at_50%_42%,rgba(12,30,51,0.85),transparent_70%)]"
      />
      <header ref={headerRef} className="relative flex shrink-0 items-center justify-between px-2 py-1">
        <button
          onClick={() => (choosing ? closeRepeat.current?.() : dismiss())}
          aria-label="Close follow along"
          className="flex h-12 w-12 items-center justify-center rounded-full text-muted transition hover:text-text"
        >
          <ChevronDown size={22} />
        </button>
        <p className="pointer-events-none min-w-0 flex-1 truncate px-2 text-center text-[15px] font-semibold">
          {timeline.surahName ?? "Follow along"}
        </p>
        {/* The text's size, behind one button: it is set once, and the
            stepper that sat here took a third of the bar (Nov 2026). English
            is the footer's chip only: it was a switch in this sheet too, left
            behind when the footer got named buttons (Nov 27), and the owner
            asked why there were two (Nov 30 2026). */}
        <button
          onClick={() => {
            if (sheet !== "repeat") return setSheet("text");
            afterRepeat.current = "text";
            closeRepeat.current?.();
          }}
          aria-label="Text size"
          className="flex h-12 w-12 items-center justify-center"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-[15px] font-semibold">
            Aa
          </span>
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        <div
          ref={listRef}
          // Faded out toward both edges, so the ayah in the middle is the one
          // the eye lands on and the rest arrive and leave quietly.
          className="h-full overflow-y-auto px-6 [mask-image:linear-gradient(180deg,transparent,#000_13%,#000_87%,transparent)]"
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
          <ul className="relative isolate mx-auto w-full max-w-lg" style={{ paddingTop: "40vh", paddingBottom: "50vh" }}>
            {/* The patch behind the word being recited: two, so one can
                leave while the other arrives (lib/word-patch.ts). First in
                the list and each ayah `relative` after it, so the text is
                drawn over it. Not -z-10: on iOS a layer behind its parent
                inside this masked scroller isn't drawn at all (seen in the
                Simulator, Dec 1 2026; Playwright's WebKit drew it). */}
            <li ref={patchLayerRef} aria-hidden role="presentation" className="pointer-events-none absolute inset-0 z-0">
              <div className="absolute top-0 left-0 bg-accent/11 opacity-0 shadow-[0_0_0.45em_0.2em_color-mix(in_oklab,var(--color-accent)_11%,transparent)]" />
              <div className="absolute top-0 left-0 bg-accent/11 opacity-0 shadow-[0_0_0.45em_0.2em_color-mix(in_oklab,var(--color-accent)_11%,transparent)]" />
            </li>
            <PassageBox listRef={listRef} span={boxed} show={marked} choosing={choosing} />
            {lines.map((ayah) => (
              // Everything lit-or-not below hangs off `data-lit`.
              <li
                key={ayah.ayah}
                data-ayah={ayah.ayah}
                data-lit={ayah.ayah === activeAyah ? "" : undefined}
                data-place={ayah.ayah === placeAyah ? "" : undefined}
                className="group relative"
              >
                <button
                  onClick={() => tapAyah(ayah)}
                  aria-pressed={choosing ? inBox(ayah.ayah) : undefined}
                  // Centred, one ayah in focus: the owner's pick (look 3 of
                  // mockups/follow-along, Nov 27 2026) over the right-aligned
                  // list this was. The lit ayah is the only one in full
                  // white; the rest are faint, there to be scrolled to and
                  // tapped. The light is the whole difference: same size.
                  className="w-full rounded-2xl px-1 py-3.5 text-center"
                >
                  <span
                    dir="rtl"
                    lang="ar"
                    // On at once, off with a fade: a fade-in is a delay the
                    // eye reads as the light arriving late.
                    className={`block font-arabic text-[length:var(--ar)] leading-[1.9] text-balance transition-colors duration-500 group-data-[lit]:text-text group-data-[lit]:transition-none ${
                      inBox(ayah.ayah) ? "text-text/70" : "text-muted/40"
                    }`}
                  >
                    {/* Word by word: each word its own box, for the patch
                        behind it to measure (lib/word-patch.ts). Every
                        ayah, so a pass that has words finds them. */}
                    {ayah.text
                      .split(/\s+/)
                      .filter(Boolean)
                      .map((word, i) => (
                        <Fragment key={i}>
                          {i > 0 && " "}
                          <span data-word={i}>{word}</span>
                        </Fragment>
                      ))}
                    {/* The end-of-ayah mark with its number inside, as a
                        mushaf has it; it was a small Latin digit. Ayah 0 is
                        the Basmala, which every surah but At-Tawbah opens
                        with and which is not one of its numbered ayat —
                        Al-Fatihah counts it as ayah 1 and so never reaches
                        here. It gets the line and the highlight like anything
                        else, and no mark, because it hasn't got a number. */}
                    {ayah.ayah > 0 && (
                      <span className="ms-[0.2em] text-accent/30 transition-colors duration-500 group-data-[lit]:text-accent group-data-[lit]:transition-none">
                        {/* One string: as two text nodes the number was
                            drawn beside the mark, not inside it. */}
                        {`${END_OF_AYAH}${arabicDigits(ayah.ayah)}`}
                      </span>
                    )}
                  </span>
                  {showMeaning && ayah.translation && (
                    <span
                      dir="ltr"
                      lang="en"
                      className={`meaning-in mt-1.5 block px-2 font-meaning text-[16px] leading-[1.5] italic transition-colors duration-500 group-data-[lit]:text-[#c0c9d3] group-data-[lit]:transition-none ${
                        inBox(ayah.ayah) ? "text-muted/80" : "text-muted/40"
                      }`}
                    >
                      {ayah.translation}
                    </span>
                  )}
                </button>
              </li>
            ))}
            <PassageEnds
              listRef={listRef}
              span={boxed}
              show={choosing}
              name={ayahName}
              onMove={showPick}
              onDone={pick}
              onTap={(n) => picked && pick(stretchTo(picked.from, picked.to, n))}
            />
          </ul>
        </div>
        {!following && !choosing && away && placeAyah !== null && (
          <button
            type="button"
            onClick={follow}
            className="absolute bottom-3 left-1/2 flex h-11 -translate-x-1/2 items-center gap-1.5 rounded-full bg-accent pr-4 pl-3.5 text-sm font-semibold whitespace-nowrap text-black shadow-lg shadow-black/50 transition active:scale-95"
          >
            {away === "up" ? <ArrowUp size={17} strokeWidth={2.4} /> : <ArrowDown size={17} strokeWidth={2.4} />}
            Back to {ayahName(placeAyah).toLowerCase().replace("basmala", "the Basmala")}
          </button>
        )}
      </div>

      {/* Everything a thumb needs, at the bottom where it already is: the
          recitation's line, an ayah back and on, and the two things that
          change how you read. Named, because three bare icons here were
          guessed at (Nov 2026): the repeat was the player's repeat-the-surah
          mark and nobody could tell it meant this ayah. */}
      <footer className="relative shrink-0 px-6 pt-1 pb-3">
        <input
          type="range"
          min={0}
          max={max || 1}
          step={1}
          value={Math.min(currentTime, max)}
          onChange={(e) => {
            follow();
            seek(Number(e.target.value));
          }}
          aria-label="Seek"
          // A 4px line in a 44px field, as in the player (globals.css).
          className="-my-4 h-11 w-full"
          style={{ "--range-progress": `${progress}%` } as React.CSSProperties}
        />
        <div className="flex items-center justify-between text-xs text-muted tabular-nums">
          <span className="w-12">{formatTime(currentTime)}</span>
          <span className="font-semibold text-text/80" data-now-ayah>
            {activeAyah === null ? "" : ayahName(activeAyah)}
          </span>
          <span className="w-12 text-right">
            {max > 0 ? `-${formatTime(Math.max(0, max - currentTime))}` : "--:--"}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-center gap-7">
          <button
            type="button"
            onClick={() => stepAyah(-1)}
            aria-label="Previous ayah"
            className="flex h-12 w-12 items-center justify-center rounded-full text-text transition active:scale-90"
          >
            <SkipBack size={24} fill="currentColor" />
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
          <button
            type="button"
            onClick={() => stepAyah(1)}
            disabled={!nextEntry}
            aria-label="Next ayah"
            className="flex h-12 w-12 items-center justify-center rounded-full text-text transition active:scale-90 disabled:opacity-30"
          >
            <SkipForward size={24} fill="currentColor" />
          </button>
        </div>
        {/* Shares of the row, not sizes of the labels: the chips never move
            as a label changes ("Repeat" to "2 of 5"). The shares are each
            chip's own width (icon, gap and longest label, in pt), so
            "Word by word" (owner's name for it, Dec 4 2026) shows whole on a
            375pt phone; test:words-phone holds it. */}
        <div className="mx-auto mt-2.5 grid w-full max-w-[372px] grid-cols-[minmax(0,77fr)_minmax(0,81fr)_minmax(0,117fr)] gap-2">
          {/* One tap opens the counts. It cycled 3×, 5×, until stopped, off
              on the button itself, which nothing on screen said. While
              repeating it holds which ayah and which pass. */}
          <button
            type="button"
            onClick={openRepeat}
            disabled={loopTarget < 0 && !ayahLoop}
            aria-pressed={Boolean(ayahLoop)}
            aria-live="polite"
            aria-label={
              ayahLoop
                ? `Repeating ${spanName(ayahLoop.ayah, ayahLoop.lastAyah)} ${ayahLoop.times === null ? "until stopped" : `${ayahLoop.times} times`}. Tap to change.`
                : "Repeat this ayah"
            }
            className={chip(Boolean(ayahLoop))}
          >
            {ayahLoop && ayahLoop.ayah !== ayahLoop.lastAyah ? <Repeat size={17} className="shrink-0" /> : <Repeat1 size={17} className="shrink-0" />}
            {/* Which ayah is the tinted block above; this says which pass. */}
            <span className="truncate tabular-nums">
              {/* Short: three chips share the row (Words, Dec 2026), and
                  "Repeat ayah" / "Repeat 2 of 5" were cut to "Repeat …".
                  The icon says repeat; the label says which pass. */}
              {ayahLoop
                ? ayahLoop.times === null || ayahLoop.left === null
                  ? "∞"
                  : `${ayahLoop.times - ayahLoop.left + 1} of ${ayahLoop.times}`
                : "Repeat"}
            </span>
          </button>
          {/* English under each ayah, off by default; remembered on this
              phone. */}
          <button
            type="button"
            onClick={toggleMeaning}
            aria-pressed={showMeaning}
            aria-label={showMeaning ? "Hide English meaning" : "Show English meaning"}
            className={chip(showMeaning)}
          >
            <Languages size={17} className="shrink-0" />
            English
          </button>
          {/* The word being recited, lit (lib/word-light.ts). On by
              default, remembered on this phone; off where this recitation
              has no word times, so the row never changes shape. */}
          <button
            type="button"
            onClick={toggleWords}
            data-usage="tap:word-by-word"
            disabled={!hasWords}
            aria-pressed={hasWords && wordsOn}
            aria-label={wordsOn ? "Stop lighting each word" : "Light each word"}
            className={chip(hasWords && wordsOn)}
          >
            <WholeWord size={17} className="shrink-0" />
            <span className="truncate">Word by word</span>
          </button>
        </div>
      </footer>

      {sheet === "repeat" && (
        <BottomSheet
          key={repeatOpening}
          clear
          closeRef={closeRepeat}
          usage="sheet:repeat"
          title={picked ? `Repeat ${spanName(picked.from, picked.to)}` : "Repeat"}
          onClose={() => {
            const next = afterRepeat.current;
            afterRepeat.current = "none";
            if (next === "repeat") return setRepeatOpening((n) => n + 1);
            setChoosing(false);
            setSheet(next);
          }}
        >
          <div className="flex gap-2 px-5 pt-1 pb-3">
            {(["off", ...LOOP_CHOICES] as const).map((choice) => {
              const on = ayahLoop ? choice === ayahLoop.times : choice === "off";
              return (
                <button
                  key={String(choice)}
                  type="button"
                  onClick={() => chooseLoop(choice)}
                  aria-pressed={on}
                  aria-label={choice === "off" ? "Off" : choice === null ? "Until stopped" : `${choice} times`}
                  className={`flex h-14 flex-1 items-center justify-center rounded-2xl text-base font-semibold transition active:scale-95 ${
                    on ? "bg-accent text-black" : "bg-surface-2 text-text"
                  }`}
                >
                  {choice === "off" ? "Off" : choice === null ? "∞" : `${choice}×`}
                </button>
              );
            })}
          </div>
        </BottomSheet>
      )}

      {sheet === "text" && (
        <BottomSheet usage="sheet:text" title="Text" onClose={() => setSheet("none")}>
          {preview && (
            // The padding outside the clamp: inside it, the clipped box
            // reached into the padding and a third line's marks showed under
            // the ellipsis (seen at 24px on Al-Ahzab 22, Nov 30 2026).
            <div className="px-5 pb-3">
              <p
                dir="rtl"
                lang="ar"
                className="line-clamp-2 text-center font-arabic leading-[1.85]"
                style={{ fontSize: arabicPx }}
              >
                {preview.text}
              </p>
            </div>
          )}
          <div className="flex min-h-14 items-center border-t border-border/60 px-5">
            <span className="flex-1">Arabic size</span>
            {/* A minus, a plus and a dot for each size with the ones reached
                lit: the owner's pick from mock-ups (Nov 2026) over two bare
                letters, which said neither which size was on nor how many
                there were. */}
            <div className="flex items-center gap-3" data-size-step={sizeStep} data-size-px={arabicPx}>
              <button
                onClick={() => setChosenStep(sizeStep - 1)}
                disabled={sizeStep === 0}
                aria-label="Smaller text"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-[13px] font-semibold transition active:scale-95 disabled:opacity-30"
              >
                A−
              </button>
              <span aria-hidden className="flex items-center gap-1.5">
                {ARABIC_SIZES.map((size, i) => (
                  <span key={size} className={`h-1.5 w-1.5 rounded-full ${i <= sizeStep ? "bg-accent" : "bg-muted/35"}`} />
                ))}
              </span>
              <button
                onClick={() => setChosenStep(sizeStep + 1)}
                disabled={sizeStep === ARABIC_SIZES.length - 1}
                aria-label="Larger text"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-[17px] font-semibold transition active:scale-95 disabled:opacity-30"
              >
                A+
              </button>
            </div>
          </div>
          {/* On until A−/A+ is pressed; on again goes back to the size that
              fits each recitation. */}
          <button
            type="button"
            role="switch"
            aria-checked={chosenStep === null}
            onClick={() => setChosenStep(chosenStep === null ? sizeStep : null)}
            className="flex min-h-14 w-full items-center border-t border-border/60 px-5 text-left"
          >
            <span className="flex-1">Fit to recitation</span>
            <span className={`relative h-[30px] w-[50px] rounded-full transition-colors ${chosenStep === null ? "bg-accent" : "bg-surface-2"}`}>
              <span
                className={`absolute top-[3px] left-[3px] h-6 w-6 rounded-full bg-white transition-transform ${
                  chosenStep === null ? "translate-x-5" : ""
                }`}
              />
            </span>
          </button>
        </BottomSheet>
      )}
    </div>
  );
}

function uniqueAyat(ayat: TimedAyah[]): TimedAyah[] {
  const seen = new Set<number>();
  return ayat.filter((a) => (seen.has(a.ayah) ? false : (seen.add(a.ayah), true)));
}

const WORD_LIGHT_KEY = "layl:word-light";

/**
 * Whether the word being recited is lit, remembered on this phone. On
 * unless switched off: it is the point of the measuring, and an ayah it
 * can't light carries on lighting whole either way.
 */
function useWordLightPreference(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    subscribeWordLight,
    () => {
      try {
        return window.localStorage.getItem(WORD_LIGHT_KEY) !== "0";
      } catch {
        return true;
      }
    },
    () => true,
  );
  const set = (value: boolean) => {
    try {
      window.localStorage.setItem(WORD_LIGHT_KEY, value ? "1" : "0");
    } catch {
      /* private browsing: it just won't be remembered */
    }
    window.dispatchEvent(new Event(WORD_LIGHT_KEY));
  };
  return [on, set];
}

function subscribeWordLight(callback: () => void) {
  window.addEventListener(WORD_LIGHT_KEY, callback);
  return () => window.removeEventListener(WORD_LIGHT_KEY, callback);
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
 * The Arabic's sizes in px, smallest first: the steps A−/A+ walk. Every ayah
 * is drawn at one of them, lit or not. 28 was the fixed default until Nov 30
 * 2026; now a recitation opens at the size that fits it (lib/arabic-fit.ts),
 * which can be 22, so 22 is a step too.
 */
const ARABIC_SIZES = [22, 24, 28, 32, 36, 41, 46] as const;
/** Before the first measuring, which happens before the first paint. */
const FIT_BEFORE_MEASURED = 28;
/** An ayah over this share of the list's height is placed by its top, not its middle. */
const TALL_AYAH_SHARE = 0.74;
/** Where its top goes, as a share of the list's height: clear of the fade at the top edge. */
const TALL_AYAH_TOP = 0.13;
/** How much of the list a tall ayah's Arabic is read in; the rest is left for its meaning under it. */
const TALL_READING_SHARE = 0.6;
/** How long after a tall ayah is lit before it starts moving, so the glide that placed it finishes first. */
const TALL_GLIDE_AFTER_MS = 700;
/** Back restarts the ayah being recited once it is this far in; before that it goes to the one before. */
const BACK_RESTARTS_AFTER_SECONDS = 2;
// Fitting the recitation became the default (the owner's pick, Nov 30 2026),
// so a new key: a size chosen under the old fixed default goes back to fit.
const SIZE_KEY = "layl:arabic-size-4";

/** The Arabic size chosen on this phone as a step, or null to fit each
 * recitation; the same pattern as English. */
function useArabicSizePreference(): [number | null, (step: number | null) => void] {
  const step = useSyncExternalStore(
    subscribeSize,
    () => {
      try {
        const kept = window.localStorage.getItem(SIZE_KEY);
        const n = kept === null ? NaN : Number(kept);
        return Number.isInteger(n) && n >= 0 && n < ARABIC_SIZES.length ? n : null;
      } catch {
        return null;
      }
    },
    () => null,
  );
  const set = (value: number | null) => {
    try {
      if (value === null) window.localStorage.removeItem(SIZE_KEY);
      else window.localStorage.setItem(SIZE_KEY, String(Math.max(0, Math.min(ARABIC_SIZES.length - 1, value))));
    } catch {
      /* private browsing: it just won't be remembered */
    }
    window.dispatchEvent(new Event(SIZE_KEY));
  };
  return [step, set];
}

/** The fitted size of one open view: written by its measuring, read by its render. */
function createFitStore() {
  let px: number | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => px,
    set(next: number) {
      if (next === px) return;
      px = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function subscribeSize(callback: () => void) {
  window.addEventListener(SIZE_KEY, callback);
  return () => window.removeEventListener(SIZE_KEY, callback);
}

