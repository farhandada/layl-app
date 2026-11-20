"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Heart, Play, Plus } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import SurahArabic from "@/components/surah-arabic";
import { usePlayer } from "@/components/player-provider";
import { useAccountId } from "@/components/role-provider";
import { useToast } from "@/components/toast-provider";
import { clipAudio, isPrimingClipAudio } from "@/lib/clip-audio";
import type { FeedClip } from "@/lib/clip-feed";
import { followingSurahs } from "@/lib/following-surahs";
import { localDateKey } from "@/lib/local-date";
import { playbackVolumeFor } from "@/lib/loudness";
import { emitStreakEarned, type StreakEarned } from "@/lib/streak-event";
import { surahArtUrl } from "@/lib/surah-art";
import type { PlayerTrack } from "@/lib/types";

/** Same pace the player reports at; /api/plays caps a report at 30s. */
const REPORT_EVERY_MS = 15_000;
/** Leaving a playing clip sooner than this is read as "not this one". */
const SKIPPED_UNDER_SECONDS = 5;
/** How close to the end the next page is asked for. */
const FETCH_WHEN_LEFT = 3;
/** Two taps this close together are a like, not a pause and a play. */
const DOUBLE_TAP_MS = 300;
/** Slides this far either side of the one on screen are drawn in full. */
const DRAWN_AROUND = 1;

const post = (url: string, body: object) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });

/** What the feed noticed, for lib/clip-feed.ts's draw. Never waited on. */
function signal(trackId: string, kind: "heard" | "skipped") {
  post("/api/clips", { trackId, kind }).catch(() => {});
}

/**
 * Discover: short passages, one to a screen, swiped through like reels (the
 * owner's idea, Nov 2026). A passage repeats until you swipe; what you hear
 * through and what you swipe past shapes what comes next, with no buttons
 * for it (lib/clip-feed.ts, lib/clips.ts).
 *
 * **Its own audio, not the player's.** A clip is a window on a recitation,
 * looped; the player's element carries a queue, a resume point and the lock
 * screen for whole recitations, and a clip must not disturb any of that:
 * "Pick up where you left off" still has to say where you left off. The two
 * are kept from sounding together in both directions, here.
 *
 * **Two elements, taking turns** (lib/clip-audio.ts): the one not playing
 * holds the next passage, loaded and placed, so a swipe is a play() and
 * nothing else. They outlive this screen so the tap on the Discover tab can
 * unlock them, which is what lets the feed open playing on an iPhone; opened
 * without that tap, play() is refused and the passage waits for one.
 *
 * Nothing here goes through Web Audio, for the rule in CLAUDE.md: the loop
 * and the levelling are `currentTime` and `volume` on the element.
 */
export default function DiscoverFeed({ initial }: { initial: FeedClip[] }) {
  const [clips, setClips] = useState(initial);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** The play glyph: paused by a tap, or play() refused for want of one. */
  const [waiting, setWaiting] = useState(false);
  /** Ayah lit in the clip on screen, as an index into its `ayat`. */
  const [lit, setLit] = useState(-1);
  const [hearts, setHearts] = useState<Record<string, boolean>>({});
  const [follows, setFollows] = useState<Record<string, boolean>>({});
  /** Bumped by a double tap, to draw the heart again each time. */
  const [burst, setBurst] = useState(0);

  const player = usePlayer();
  const playerRef = useRef(player);
  const accountId = useAccountId();
  const toast = useToast();

  const scrollerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const clipsRef = useRef(clips);
  const activeRef = useRef(active);
  /** Seconds of the clip on screen actually played, for heard and skipped. */
  const heardRef = useRef({ seconds: 0, signalled: false });
  /** Wall-clock listening not yet reported, and when it last ran. */
  const pendingRef = useRef({ seconds: 0, since: 0 });
  const fetchingRef = useRef(false);
  const tapRef = useRef<{ at: number; timer: number | null } | null>(null);

  useEffect(() => {
    clipsRef.current = clips;
    activeRef.current = active;
    playerRef.current = player;
  });

  /** The element whose turn slide `i` is; the other holds what comes next. */
  const elementFor = (i: number) => clipAudio()?.[i % 2] ?? null;

  // ---- the page under the bottom stack ---------------------------------
  // The mini player comes and goes, so the stack's height isn't a constant.
  const [stack, setStack] = useState(64);
  useEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-bottom-stack]");
    if (!el) return;
    const measure = () => setStack(el.offsetHeight);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- telling the server ----------------------------------------------
  /** Listening since the last report, toward the day's goal. */
  const flush = useCallback(
    (trackId: string | undefined) => {
      const p = pendingRef.current;
      if (p.since) {
        const el = clipAudio()?.[activeRef.current % 2];
        p.seconds += (performance.now() - p.since) / 1000;
        p.since = el && !el.paused ? performance.now() : 0;
      }
      const seconds = Math.round(p.seconds);
      if (!trackId || seconds < 1) return;
      p.seconds = 0;
      post("/api/plays", {
        trackId,
        event: "clip",
        elapsedSeconds: seconds,
        localDate: localDateKey(),
        accountId,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { streakEarned?: StreakEarned } | null) => {
          if (data?.streakEarned) emitStreakEarned(data.streakEarned);
        })
        .catch(() => {});
    },
    [accountId],
  );

  // ---- loading and playing ----------------------------------------------
  /** Puts a passage in an element, at its start, without playing it. */
  const load = (el: HTMLAudioElement, clip: FeedClip) => {
    el.volume = playbackVolumeFor(clip.track.loudnessLufs, clip.track.truePeakDb);
    if (el.dataset.clip === clip.id) return;
    el.dataset.clip = clip.id;
    // The fragment starts the download near the passage rather than at 0;
    // the assignment once metadata is in is what places it exactly.
    el.src = `${clip.track.audioUrl}#t=${clip.startSeconds.toFixed(2)}`;
    el.addEventListener(
      "loadedmetadata",
      () => {
        if (el.dataset.clip === clip.id) el.currentTime = clip.startSeconds;
      },
      { once: true },
    );
  };

  const play = (i: number) => {
    const el = elementFor(i);
    const clip = clipsRef.current[i];
    if (!el || !clip) return;
    load(el, clip);
    el.play().then(
      () => setWaiting(false),
      // Refused: no tap has unlocked it yet, or the source failed.
      () => {
        if (activeRef.current === i) setWaiting(true);
      },
    );
  };

  // A new slide: settle up for the one left, play this one, and get the one
  // after it ready in the other element.
  const previousRef = useRef<FeedClip | null>(null);
  useEffect(() => {
    const clip = clips[active];
    const previous = previousRef.current;
    if (!clip) return;
    if (previous?.id !== clip.id) {
      if (previous) {
        flush(previous.track.id);
        const h = heardRef.current;
        if (!h.signalled && h.seconds > 0 && h.seconds < SKIPPED_UNDER_SECONDS) signal(previous.track.id, "skipped");
      }
      previousRef.current = clip;
      heardRef.current = { seconds: 0, signalled: false };
      if (barRef.current) barRef.current.style.width = "0%";
      const other = elementFor(active + 1);
      other?.pause();
      for (const el of clipAudio() ?? []) delete el.dataset.clipActive;
      const el = elementFor(active);
      if (el) el.dataset.clipActive = "true";
      play(active);
    }
    // The next passage, whenever it becomes known (a page arriving counts).
    const next = clips[active + 1];
    const idle = elementFor(active + 1);
    if (next && idle) {
      load(idle, next);
      // A source alone doesn't always fetch on a phone until asked.
      if (idle.paused && idle.readyState === 0) idle.load();
    }
    // `play` and `load` read refs; a slide or a new page is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, clips]);

  // The player started something (Continue full surah): the feed gives way,
  // the moment the player is actually sounding. Only a start made while the
  // feed is open counts. Arriving with a recitation already playing is the
  // other direction — the feed takes over (onPlay below) — and until Nov
  // 2026 this ran on arrival too and stopped the feed's first passage a
  // moment after it began, which the owner met as "it stops".
  const playerWasPlayingRef = useRef(player.isPlaying);
  useEffect(() => {
    const started = player.isPlaying && !playerWasPlayingRef.current;
    playerWasPlayingRef.current = player.isPlaying;
    if (started) for (const el of clipAudio() ?? []) el.pause();
  }, [player.isPlaying]);

  // ---- which slide is on screen ------------------------------------------
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = Number((e.target as HTMLElement).dataset.index);
          if (Number.isInteger(i)) setActive(i);
        }
      },
      { root, threshold: 0.6 },
    );
    for (const el of root.querySelectorAll("[data-index]")) io.observe(el);
    return () => io.disconnect();
  }, [clips.length]);

  // ---- more clips ----------------------------------------------------------
  useEffect(() => {
    if (clips.length - active > FETCH_WHEN_LEFT || fetchingRef.current) return;
    fetchingRef.current = true;
    const seen = [...new Set(clips.map((c) => c.track.id))].slice(-150).join(",");
    fetch(`/api/clips?seen=${seen}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { clips: FeedClip[] } | null) => {
        if (!data?.clips.length) return;
        setClips((old) => {
          const have = new Set(old.map((c) => c.id));
          return [...old, ...data.clips.filter((c) => !have.has(c.id))];
        });
      })
      .catch(() => {})
      .finally(() => {
        fetchingRef.current = false;
      });
  }, [active, clips]);

  // ---- the clock: loop, lit ayah, progress ---------------------------------
  // Read off the element every frame while it's on screen, and on
  // `timeupdate` as well, which is what still fires with the phone locked.
  useEffect(() => {
    const els = clipAudio();
    if (!els) return;
    let frame = 0;
    let last = performance.now();
    const current = () => els[activeRef.current % 2];

    const tick = () => {
      const el = current();
      const clip = clipsRef.current[activeRef.current];
      if (!clip || el.dataset.clip !== clip.id) return;
      const now = performance.now();
      if (!el.paused) heardRef.current.seconds += (now - last) / 1000;
      last = now;

      const t = el.currentTime;
      if (t >= clip.endSeconds - 0.03 || t < clip.startSeconds - 1) {
        // Round again. Heard through once is the signal; the fifth time
        // round says nothing the first didn't.
        if (t >= clip.endSeconds - 0.03 && !heardRef.current.signalled) {
          heardRef.current.signalled = true;
          signal(clip.track.id, "heard");
        }
        el.currentTime = clip.startSeconds;
        return;
      }
      const at = clip.ayat.findIndex((a) => t >= a.startSeconds - 0.02 && t < a.endSeconds);
      setLit((was) => (was === at ? was : at));
      if (barRef.current) {
        const done = (t - clip.startSeconds) / (clip.endSeconds - clip.startSeconds);
        barRef.current.style.width = `${Math.min(100, Math.max(0, done * 100))}%`;
      }
      if (pendingRef.current.since && now - pendingRef.current.since >= REPORT_EVERY_MS) flush(clip.track.id);
    };
    const loop = () => {
      tick();
      frame = requestAnimationFrame(loop);
    };
    const onPlay = (e: Event) => {
      if (isPrimingClipAudio() || e.target !== current()) return;
      // Never two recitations at once: the feed takes over from the player.
      if (playerRef.current.isPlaying) playerRef.current.toggle();
      setPlaying(true);
      last = performance.now();
      pendingRef.current.since = performance.now();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(loop);
    };
    const onPause = (e: Event) => {
      if (isPrimingClipAudio() || e.target !== current()) return;
      setPlaying(false);
      cancelAnimationFrame(frame);
      flush(clipsRef.current[activeRef.current]?.track.id);
      pendingRef.current.since = 0;
    };
    const onTime = (e: Event) => {
      if (e.target === current()) tick();
    };
    const onHide = () => flush(clipsRef.current[activeRef.current]?.track.id);
    // Leaving the app stops the feed, and coming back carries on (the
    // owner's ask, Nov 2026): a reel doesn't play in your pocket. Unlike a
    // whole recitation in the player, which is meant to.
    let resumeOnReturn = false;
    const onVisibility = () => {
      const el = current();
      if (document.hidden) {
        resumeOnReturn = !el.paused;
        for (const e of els) e.pause();
      } else if (resumeOnReturn) {
        resumeOnReturn = false;
        // Already unlocked by the tap that started it.
        el.play().catch(() => setWaiting(true));
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    for (const el of els) {
      el.addEventListener("play", onPlay);
      el.addEventListener("pause", onPause);
      el.addEventListener("timeupdate", onTime);
    }
    window.addEventListener("pagehide", onHide);
    return () => {
      cancelAnimationFrame(frame);
      for (const el of els) {
        el.removeEventListener("play", onPlay);
        el.removeEventListener("pause", onPause);
        el.removeEventListener("timeupdate", onTime);
        // Leaving the tab: stop.
        el.pause();
        delete el.dataset.clipActive;
      }
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      // …and count what was heard.
      flush(clipsRef.current[activeRef.current]?.track.id);
      // So a remount plays again: without this, React's development
      // double-mount paused the passage here and the effect above, seeing
      // the same slide as before, never restarted it.
      previousRef.current = null;
    };
  }, [flush]);

  // ---- hearts and follows ----------------------------------------------
  const hearted = (t: PlayerTrack) => hearts[t.id] ?? t.isFavorite ?? false;
  const followed = (c: FeedClip) => follows[c.track.reciterId] ?? c.following;

  const setHeart = (t: PlayerTrack, next: boolean) => {
    if (hearted(t) === next) return;
    setHearts((h) => ({ ...h, [t.id]: next }));
    post("/api/favorites", { trackId: t.id, favorite: next })
      .then((res) => {
        if (!res.ok) throw new Error();
      })
      .catch(() => {
        setHearts((h) => ({ ...h, [t.id]: !next }));
        toast("Couldn't update. Check your connection and try again.");
      });
  };
  const setFollow = (c: FeedClip) => {
    const id = c.track.reciterId;
    const next = !followed(c);
    setFollows((f) => ({ ...f, [id]: next }));
    post("/api/follows", { reciterId: id, follow: next })
      .then((res) => {
        if (!res.ok) throw new Error();
      })
      .catch(() => {
        setFollows((f) => ({ ...f, [id]: !next }));
        toast("Couldn't update. Check your connection and try again.");
      });
  };

  // ---- taps ----------------------------------------------------------------
  /**
   * One tap pauses or plays; two close together like, as on a reel, and a
   * double tap only ever likes — it never takes a heart back.
   *
   * A pause waits out the double-tap window, or the first tap of a like would
   * stop the recitation. A play does not wait: it has to happen inside the
   * tap for iOS to allow it, and a like's first tap starting a paused passage
   * is no harm.
   */
  const onTap = () => {
    const el = elementFor(active);
    const clip = clips[active];
    if (!el || !clip) return;
    const now = performance.now();
    const before = tapRef.current;
    if (before && now - before.at < DOUBLE_TAP_MS) {
      if (before.timer !== null) window.clearTimeout(before.timer);
      tapRef.current = null;
      setHeart(clip.track, true);
      setBurst((n) => n + 1);
      return;
    }
    if (el.paused) {
      tapRef.current = { at: now, timer: null };
      play(active);
      return;
    }
    const timer = window.setTimeout(() => {
      tapRef.current = null;
      el.pause();
      setWaiting(true);
    }, DOUBLE_TAP_MS);
    tapRef.current = { at: now, timer };
  };

  /**
   * The whole recitation from this point, in the real player. The passage
   * keeps sounding until the player is — the effect above stops it then — so
   * the hand-over is the same voice carrying on, not a silence and a start.
   */
  const continueSurah = (c: FeedClip) => {
    const el = elementFor(active);
    const from = el && el.dataset.clip === c.id ? el.currentTime : c.startSeconds;
    setWaiting(false);
    player.playQueue([c.track], 0, from);
    fetch(`/api/reciters/${c.track.reciterId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks: PlayerTrack[] } | null) => {
        if (data) player.continueAfter(c.track.id, followingSurahs(c.track, data.tracks));
      })
      .catch(() => {});
  };

  if (clips.length === 0) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center px-8 text-center text-sm text-muted">
        Nothing to discover yet
      </div>
    );
  }

  return (
    <div className="fixed inset-x-0 top-0 z-20 bg-bg md:left-[14rem]" style={{ bottom: stack }}>
      <div
        ref={scrollerRef}
        className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none]"
      >
        {clips.map((clip, i) => (
          <section
            key={clip.id}
            data-index={i}
            // The passage's edges, for pnpm test:phone to hold playback to.
            data-start={clip.startSeconds}
            data-end={clip.endSeconds}
            // Clipped, not hidden: a hidden box can still be scrolled, and when
            // the mini player appeared and the slide got shorter, focus moved
            // it 34px up and cut the surah's name off (seen at phone size).
            className="relative h-full snap-start snap-always overflow-clip"
            aria-label={`${clip.track.surahName ?? clip.track.title}, ${clip.track.reciterName}`}
          >
            {Math.abs(i - active) <= DRAWN_AROUND && (
              <Slide
                clip={clip}
                playing={i === active && playing}
                waiting={i === active && waiting && !playing}
                lit={i === active ? lit : -1}
                burst={i === active ? burst : 0}
                hearted={hearted(clip.track)}
                following={followed(clip)}
                onTap={onTap}
                onHeart={() => setHeart(clip.track, !hearted(clip.track))}
                onFollow={() => setFollow(clip)}
                onContinue={() => continueSurah(clip)}
              />
            )}
          </section>
        ))}
      </div>
      {/* How far through the passage, along the bottom edge. */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 block h-0.5 bg-white/10">
        <span ref={barRef} className="block h-full bg-accent" style={{ width: "0%" }} />
      </span>
    </div>
  );
}

/** Arabic sized to the passage: a short one large, a long one still fitting. */
function sizeFor(clip: FeedClip): string {
  const letters = clip.ayat.reduce((n, a) => n + a.text.length, 0);
  if (letters < 160) return "text-[28px] leading-[2]";
  if (letters < 320) return "text-[25px] leading-[2]";
  return "text-[23px] leading-[2]";
}

function Slide({
  clip,
  playing,
  waiting,
  lit,
  burst,
  hearted,
  following,
  onTap,
  onHeart,
  onFollow,
  onContinue,
}: {
  clip: FeedClip;
  playing: boolean;
  waiting: boolean;
  lit: number;
  burst: number;
  hearted: boolean;
  following: boolean;
  onTap: () => void;
  onHeart: () => void;
  onFollow: () => void;
  onContinue: () => void;
}) {
  const { track } = clip;
  const textRef = useRef<HTMLDivElement>(null);
  // A recitation with no picture shows its surah, as everywhere else.
  const photo = track.reciterPhotoUrl ?? track.coverUrl ?? surahArtUrl(track.surahNumber);
  const range = clip.ayahFrom === clip.ayahTo ? `${clip.ayahFrom}` : `${clip.ayahFrom}–${clip.ayahTo}`;

  // Keep the lit ayah in the middle of the text. Set on the box itself, not
  // scrollIntoView, which would scroll the feed along with it.
  useEffect(() => {
    const box = textRef.current;
    const line = lit >= 0 ? box?.querySelector<HTMLElement>(`[data-line="${lit}"]`) : null;
    if (!box) return;
    if (!line) {
      box.scrollTop = 0;
      return;
    }
    const top = line.offsetTop - (box.clientHeight - line.offsetHeight) / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [lit]);

  return (
    <>
      {/* The reciter behind the words, dimmed until it is atmosphere: the
          Arabic is what's being read, and a sharp face under it fights it. */}
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt=""
          decoding="async"
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-md"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-bg/70 via-bg/55 to-bg" />

      {/* Everything but the buttons is one target: tap to pause or play,
          twice to like. */}
      <button
        type="button"
        onClick={onTap}
        aria-label={playing ? "Pause" : "Play"}
        className="absolute inset-0 flex touch-manipulation flex-col overflow-clip px-5 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-[10rem] text-left"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-semibold">{track.surahName ?? track.title}</span>
            <span className="block text-[13px] text-muted">
              {clip.ayahFrom === clip.ayahTo ? "Ayah" : "Ayat"} {range}
            </span>
          </span>
          <SurahArabic number={track.surahNumber} className="text-2xl text-text/80" />
        </span>

        <span
          ref={textRef}
          dir="rtl"
          lang="ar"
          className="font-arabic mt-5 block min-h-0 flex-1 overflow-hidden text-right [mask-image:linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)]"
        >
          <span className="block py-[12%]">
            {clip.ayat.map((a, n) => (
              <span
                key={`${a.ayah}-${a.startSeconds}`}
                data-line={n}
                data-lit={n === lit ? a.ayah : undefined}
                className={`block py-1 ${sizeFor(clip)} ${
                  // On at once, off with a fade, as in follow-along. Before
                  // anything plays the passage is simply legible.
                  n === lit ? "text-text" : lit < 0 ? "text-text/70" : "text-text/35 transition-colors duration-300"
                }`}
              >
                {a.text}
                <span className="ms-2 align-middle font-sans text-xs text-muted/70">{a.ayah}</span>
                {/* Its meaning straight under it, lit with it: one block at
                    the foot of the screen changed under the reader's eye and
                    was a long way from the line it was about. */}
                {a.translation && (
                  <span
                    dir="ltr"
                    lang="en"
                    className={`mt-0.5 mb-2 block text-left font-sans text-[15px] leading-snug ${
                      n === lit ? "text-text/85" : lit < 0 ? "text-text/55" : "text-text/30"
                    }`}
                  >
                    {a.translation}
                  </span>
                )}
              </span>
            ))}
          </span>
        </span>

        {waiting && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm">
              <Play size={34} fill="currentColor" className="ml-1 text-white" />
            </span>
          </span>
        )}
        {burst > 0 && (
          <span key={burst} className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Heart size={110} fill="currentColor" className="heart-pop text-accent drop-shadow-lg" />
          </span>
        )}
      </button>

      {/* The rail, where a reel keeps it: the reciter, follow under the
          picture, the heart. Right side, low, under the thumb. */}
      <div className="absolute right-3 bottom-4 flex w-12 flex-col items-center">
        <PrefetchLink
          href={`/reciter/${track.reciterId}`}
          aria-label={track.reciterName}
          className="block rounded-full ring-2 ring-white/70 active:opacity-80"
        >
          <ReciterAvatar name={track.reciterName} src={track.reciterPhotoUrl} className="h-12 w-12 rounded-full" />
        </PrefetchLink>
        {/* A small mark on a 48px-wide target, tucked under the picture. */}
        <button
          type="button"
          onClick={onFollow}
          aria-pressed={following}
          aria-label={following ? `Unfollow ${track.reciterName}` : `Follow ${track.reciterName}`}
          className="-mt-3 flex h-9 w-12 items-start justify-center active:scale-90"
        >
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-full ${
              following ? "bg-surface-2 text-accent" : "bg-accent text-black"
            }`}
          >
            {following ? <Check size={15} strokeWidth={3} /> : <Plus size={16} strokeWidth={3} />}
          </span>
        </button>
        <button
          type="button"
          onClick={onHeart}
          aria-pressed={hearted}
          aria-label={hearted ? "Remove from Favorites" : "Add to Favorites"}
          className="mt-2 flex h-12 w-12 items-center justify-center active:scale-90"
        >
          <Heart size={30} className={hearted ? "text-accent" : "text-text"} fill={hearted ? "currentColor" : "none"} />
        </button>
      </div>

      {/* Who, and the way on into the whole recitation. */}
      <div className="absolute bottom-4 left-4 right-20">
        <PrefetchLink href={`/reciter/${track.reciterId}`} className="block truncate text-[15px] font-semibold">
          {track.reciterName}
        </PrefetchLink>
        <button
          type="button"
          onClick={onContinue}
          className="mt-2 flex min-h-12 max-w-full items-center gap-2 rounded-full bg-white/12 px-4 text-[13px] font-semibold text-text backdrop-blur-md active:scale-95"
        >
          <Play size={14} fill="currentColor" className="shrink-0" />
          <span className="truncate">Continue full surah</span>
        </button>
      </div>
    </>
  );
}
