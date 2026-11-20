"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Heart, Play } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import ReciterAvatar from "@/components/reciter-avatar";
import SurahArabic from "@/components/surah-arabic";
import { usePlayer } from "@/components/player-provider";
import { useAccountId } from "@/components/role-provider";
import { useToast } from "@/components/toast-provider";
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
 * **Its own `<audio>`, not the player's.** A clip is a window on a
 * recitation, looped; the player's element carries a queue, a resume point
 * and the lock screen for whole recitations, and a clip must not disturb any
 * of that: "Pick up where you left off" still has to say where you left off.
 * The two are kept from sounding together in both directions, here.
 *
 * **One element for the whole feed.** iOS only lets audio start from a tap,
 * but an element that has been started by one may be given a new source and
 * played again without another. So the first clip waits for a tap, and every
 * swipe after it plays by itself — which is the whole feel of the thing. A
 * new element per slide would need a tap per slide.
 *
 * Nothing here goes through Web Audio, for the rule in CLAUDE.md: the loop
 * and the levelling are `currentTime` and `volume` on the element.
 */
export default function DiscoverFeed({ initial }: { initial: FeedClip[] }) {
  const [clips, setClips] = useState(initial);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** Ayah lit in the clip on screen, as an index into its `ayat`. */
  const [lit, setLit] = useState(-1);
  const [hearts, setHearts] = useState<Record<string, boolean>>({});
  const [follows, setFollows] = useState<Record<string, boolean>>({});

  const player = usePlayer();
  const accountId = useAccountId();
  const toast = useToast();

  const audioRef = useRef<HTMLAudioElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  /** Set by the first tap; after it a swipe may start audio by itself. */
  const unlockedRef = useRef(false);
  const clipsRef = useRef(clips);
  const activeRef = useRef(active);
  const loadedRef = useRef<string | null>(null);
  /** Seconds of the clip on screen actually played, for heard and skipped. */
  const heardRef = useRef({ seconds: 0, signalled: false });
  /** Wall-clock listening not yet reported, and when it last ran. */
  const pendingRef = useRef({ seconds: 0, since: 0 });
  const fetchingRef = useRef(false);

  useEffect(() => {
    clipsRef.current = clips;
    activeRef.current = active;
  }, [clips, active]);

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
        p.seconds += (performance.now() - p.since) / 1000;
        p.since = audioRef.current && !audioRef.current.paused ? performance.now() : 0;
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

  // ---- playing a clip ----------------------------------------------------
  const start = useCallback(
    (clip: FeedClip) => {
      const el = audioRef.current;
      if (!el) return;
      // Never two recitations at once: the feed takes over from the player.
      if (player.isPlaying) player.toggle();
      el.volume = playbackVolumeFor(clip.track.loudnessLufs, clip.track.truePeakDb);
      if (loadedRef.current !== clip.id) {
        loadedRef.current = clip.id;
        // The fragment starts the download near the clip rather than at 0;
        // the assignment once metadata is in is what places it exactly.
        el.src = `${clip.track.audioUrl}#t=${clip.startSeconds.toFixed(2)}`;
        const place = () => {
          if (loadedRef.current === clip.id) el.currentTime = clip.startSeconds;
        };
        el.addEventListener("loadedmetadata", place, { once: true });
      }
      el.play().catch(() => {
        // Refused (no tap yet, or the source failed): it shows as paused.
      });
    },
    // The player's own identity changes every render; only these are read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player.isPlaying, player.toggle],
  );

  const toggle = () => {
    const el = audioRef.current;
    const clip = clips[active];
    if (!el || !clip) return;
    unlockedRef.current = true;
    if (!el.paused && loadedRef.current === clip.id) el.pause();
    else start(clip);
  };

  // The player started something (Play surah, the mini player): the feed
  // gives way.
  useEffect(() => {
    if (player.isPlaying) audioRef.current?.pause();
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

  // A new slide: settle up for the one left, then play this one if a tap has
  // ever allowed it.
  const previousRef = useRef<FeedClip | null>(null);
  useEffect(() => {
    const clip = clips[active];
    const previous = previousRef.current;
    if (!clip || previous?.id === clip.id) return;
    if (previous) {
      flush(previous.track.id);
      const h = heardRef.current;
      if (!h.signalled && h.seconds > 0 && h.seconds < SKIPPED_UNDER_SECONDS) signal(previous.track.id, "skipped");
    }
    previousRef.current = clip;
    heardRef.current = { seconds: 0, signalled: false };
    if (barRef.current) barRef.current.style.width = "0%";
    if (unlockedRef.current) start(clip);
    // `start` changes with the player's state; a slide change is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, clips]);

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
    const el = audioRef.current;
    if (!el) return;
    let frame = 0;
    let last = performance.now();

    const tick = () => {
      const clip = clipsRef.current[activeRef.current];
      if (!clip || loadedRef.current !== clip.id) return;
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
    const onPlay = () => {
      setPlaying(true);
      last = performance.now();
      pendingRef.current.since = performance.now();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(loop);
    };
    const onPause = () => {
      setPlaying(false);
      cancelAnimationFrame(frame);
      flush(clipsRef.current[activeRef.current]?.track.id);
      pendingRef.current.since = 0;
    };
    el.addEventListener("play", onPlay);
    el.addEventListener("pause", onPause);
    el.addEventListener("timeupdate", tick);
    const onHide = () => flush(clipsRef.current[activeRef.current]?.track.id);
    window.addEventListener("pagehide", onHide);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("timeupdate", tick);
      window.removeEventListener("pagehide", onHide);
      // Leaving the tab: stop, and count what was heard.
      el.pause();
      flush(clipsRef.current[activeRef.current]?.track.id);
    };
  }, [flush]);

  // ---- the three buttons ---------------------------------------------------
  const hearted = (t: PlayerTrack) => hearts[t.id] ?? t.isFavorite ?? false;
  const followed = (c: FeedClip) => follows[c.track.reciterId] ?? c.following;

  const setHeart = (t: PlayerTrack) => {
    const next = !hearted(t);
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
  /** The whole recitation, from this point, in the real player. */
  const playSurah = (c: FeedClip) => {
    const el = audioRef.current;
    const from = el && loadedRef.current === c.id ? el.currentTime : c.startSeconds;
    el?.pause();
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
    <div
      className="fixed inset-x-0 top-0 z-20 bg-bg md:left-[14rem]"
      style={{ bottom: stack }}
    >
      <audio ref={audioRef} preload="auto" playsInline />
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
            className="relative h-full snap-start snap-always overflow-hidden"
            aria-label={`${clip.track.surahName ?? clip.track.title}, ${clip.track.reciterName}`}
          >
            {Math.abs(i - active) <= DRAWN_AROUND && (
              <Slide
                clip={clip}
                isActive={i === active}
                playing={i === active && playing}
                lit={i === active ? lit : -1}
                hearted={hearted(clip.track)}
                following={followed(clip)}
                onToggle={toggle}
                onHeart={() => setHeart(clip.track)}
                onFollow={() => setFollow(clip)}
                onPlaySurah={() => playSurah(clip)}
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
  if (letters < 160) return "text-[30px] leading-[2.1]";
  if (letters < 320) return "text-[26px] leading-[2.1]";
  return "text-[23px] leading-[2.05]";
}

function Slide({
  clip,
  isActive,
  playing,
  lit,
  hearted,
  following,
  onToggle,
  onHeart,
  onFollow,
  onPlaySurah,
}: {
  clip: FeedClip;
  isActive: boolean;
  playing: boolean;
  lit: number;
  hearted: boolean;
  following: boolean;
  onToggle: () => void;
  onHeart: () => void;
  onFollow: () => void;
  onPlaySurah: () => void;
}) {
  const { track } = clip;
  const textRef = useRef<HTMLDivElement>(null);
  // A recitation with no picture shows its surah, as everywhere else.
  const photo = track.reciterPhotoUrl ?? track.coverUrl ?? (track.surahNumber ? surahArtUrl(track.surahNumber) : null);
  const range = clip.ayahFrom === clip.ayahTo ? `${clip.ayahFrom}` : `${clip.ayahFrom}–${clip.ayahTo}`;
  const meaning = lit >= 0 ? clip.ayat[lit]?.translation : null;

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

      {/* Everything but the buttons is one target: tap to pause or play. */}
      <button
        type="button"
        onClick={onToggle}
        aria-label={playing ? "Pause" : "Play"}
        className="absolute inset-0 flex flex-col px-5 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-28 text-left"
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
              </span>
            ))}
          </span>
        </span>

        {/* Kept as tall when empty, so the Arabic doesn't jump as it changes. */}
        <span className="mt-3 line-clamp-3 block min-h-[3lh] text-[14px] leading-snug text-text/75">
          {meaning}
        </span>

        {isActive && !playing && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm">
              <Play size={34} fill="currentColor" className="ml-1 text-white" />
            </span>
          </span>
        )}
      </button>

      {/* Reciter and the three things you can do, within thumb reach. */}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 px-4 pb-4">
        <PrefetchLink href={`/reciter/${track.reciterId}`} className="flex min-h-12 min-w-0 flex-1 items-center gap-3">
          <ReciterAvatar name={track.reciterName} src={track.reciterPhotoUrl} className="h-11 w-11 shrink-0 rounded-full" />
          <span className="min-w-0">
            <span className="line-clamp-2 text-[15px] leading-tight font-semibold">{track.reciterName}</span>
          </span>
        </PrefetchLink>
        <button
          type="button"
          onClick={onFollow}
          aria-pressed={following}
          className={`flex min-h-12 shrink-0 items-center rounded-full border px-4 text-[13px] font-semibold active:scale-95 ${
            following ? "border-accent text-accent" : "border-white/30 text-text"
          }`}
        >
          {following ? "Following" : "Follow"}
        </button>
        <button
          type="button"
          onClick={onHeart}
          aria-pressed={hearted}
          aria-label={hearted ? "Remove from Favorites" : "Add to Favorites"}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full active:scale-90"
        >
          <Heart size={26} className={hearted ? "text-accent" : "text-text"} fill={hearted ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="absolute inset-x-0 bottom-[4.75rem] flex px-4">
        <button
          type="button"
          onClick={onPlaySurah}
          className="flex min-h-12 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-black active:scale-95"
        >
          <Play size={16} fill="currentColor" />
          Play surah
        </button>
      </div>
    </>
  );
}
