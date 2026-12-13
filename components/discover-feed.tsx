"use client";

import { countUsage } from "@/lib/usage-client";
import { holdNowPlaying, releaseNowPlaying } from "@/lib/now-playing";
import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Bookmark, Check, Heart, Play } from "lucide-react";
import AutoScrollSwitch from "@/components/auto-scroll-switch";
import IconSwap from "@/components/icon-swap";
import PrefetchLink from "@/components/prefetch-link";
import CreditLine from "@/components/credit-line";
import ReciterAvatar from "@/components/reciter-avatar";
import SurahArabic from "@/components/surah-arabic";
import { OPEN_PLAYER_EVENT, PLAYER_CLOSED_EVENT } from "@/components/player-bar";
import { usePlayer } from "@/components/player-provider";
import { useAccountId } from "@/components/role-provider";
import { useToast } from "@/components/toast-provider";
import { followedNow, setFollowed } from "@/lib/follow-state";
import {
  clipAudio,
  clipElement,
  clipPlaced,
  clipReady,
  healClip,
  guardClip,
  clipState,
  wakeClips,
  clipTime,
  currentClipId,
  feed,
  feedState,
  followPending,
  forget,
  hushClips,
  keepClips,
  nextPlayIs,
  holdScenes,
  loadFeed,
  moreFeed,
  playClip,
  prepareClip,
  restartClip,
  seekClip,
  setFeedMode,
  unlockClips,
  clipsUnlocked,
  type FeedMode,
} from "@/lib/clip-audio";
import { noteAudio } from "@/lib/audio-session";
import { atPassageEnd, autoScrollOn, useAutoScroll } from "@/lib/auto-scroll";
import { useScreenAwake } from "@/lib/screen-awake";
import { framesStart, framesStop, heard, mark, note, report, thirdTap, timed, waited } from "@/lib/clip-diag";
import type { FeedClip } from "@/lib/clip-feed";
import { QUICK_SECONDS } from "@/lib/clip-rank";
import { feedScenes, scenePlaceholder, sceneUrl, SKY_LIGHT, type Scene } from "@/lib/clip-scene";
import { fitAyah } from "@/lib/fit-ayah";
import { followingSurahs } from "@/lib/following-surahs";
import { noteTodaySeconds } from "@/lib/today-listening";
import { localDateKey } from "@/lib/local-date";
import { emitStreakEarned, type StreakEarned } from "@/lib/streak-event";
import type { PlayerTrack } from "@/lib/types";
import { wordIndexAt } from "@/lib/word-light";
import { WordPatch } from "@/lib/word-patch";
import { ayahMark, hueOf } from "@/lib/ayah-mark";

/** Same pace the player reports at; /api/plays caps a report at 30s. */
const REPORT_EVERY_MS = 15_000;
/** How close to the end the next page is asked for. */
const FETCH_WHEN_LEFT = 3;
/** Two taps this close together are a like. */
const DOUBLE_TAP_MS = 280;
/**
 * How long a tap on a playing passage waits before it pauses, for a second
 * finger to come down and make it a like instead. Measured from the finger
 * lifting to the next one landing, which in a double tap is the short gap
 * (the long one, tap to tap, is what DOUBLE_TAP_MS allows for).
 */
const PAUSE_AFTER_MS = 160;
/** A finger has to travel this far before a touch is a swipe and not a tap. */
const DRAG_STARTS_PX = 8;
/**
 * When letting go turns the page, as Instagram's reels and every paged
 * scroller on an iPhone decide it: by where the slide is, or by how fast
 * the finger was going as it left.
 *
 * Carried past half the screen, it turns. Short of that it goes back,
 * unless the finger was flicking that way when it lifted (FLICK_PX_PER_MS,
 * read off the last FLICK_WINDOW_MS of the touch and no more). A flick the
 * other way at the end goes back wherever the slide is.
 *
 * It was a sixth of the screen (0.16), or 0.3 px/ms averaged over the whole
 * touch: a slow drag of 105px turned the page, and so did 40px moved in a
 * tenth of a second whatever the finger did after. The owner, Dec 4 2026:
 * "make it similar to Instagram where you don't fully scroll until you go
 * to a specific amount… I feel like it's not the same."
 */
const TURN_AT_FRACTION = 0.5;
const FLICK_PX_PER_MS = 0.5;
const FLICK_WINDOW_MS = 100;
/** A flick has to have gone somewhere: under this it is a tap that slipped. */
const FLICK_MIN_PX = 24;
/** How long a turn slides; the slides' own transition is the same. */
const TURN_MS = 260;
/** The first-visit peek (see `canPeek`): how far, when, and for how long. */
const PEEK_FRACTION = 0.12;
const PEEK_FIRST_MS = 2500;
const PEEK_AGAIN_MS = 4000;
const PEEK_HOLD_MS = 420;
/** Slides this far either side of the one on screen are drawn in full. */
const DRAWN_AROUND = 1;

/** Only fetched when the bookmark is tapped. */
const AddToPlaylistSheet = lazy(() => import("@/components/add-to-playlist-sheet"));

const post = (url: string, body: object) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });

/**
 * What the feed noticed, for lib/clip-feed.ts's draw: the reciter, and the
 * passage, whose theme the server counts for this listener alone. Never
 * waited on.
 */
function signal(clip: FeedClip, kind: "left" | "liked", seconds?: number, sent?: number) {
  post("/api/clips", {
    trackId: clip.track.id,
    kind,
    ayahFrom: clip.ayahFrom,
    ayahTo: clip.ayahTo,
    ...(kind === "left" ? { seconds, sent, length: clip.endSeconds - clip.startSeconds } : {}),
  }).catch(() => {});
}

/**
 * A passage is left: how long it was played. The server scores it
 * (lib/clip-rank.ts `afterListen`): a swipe inside QUICK_SECONDS counts
 * against the reciter, staying counts for, by how long. `away` is the app
 * or the tab being left rather than a swipe: putting the phone down three
 * seconds into a passage is not a verdict on the reciter, so a short one
 * says nothing. A visit can be reported more than once — left for another
 * app 20s in, come back to and heard out — so each report carries what the
 * last one said (`sent`) and the server adds the difference. Once the whole
 * passage has been reported there is nothing more to say: the fifth time
 * round says nothing the first didn't.
 */
function left(clip: FeedClip, heard: { seconds: number; sent: number }, away = false) {
  const length = clip.endSeconds - clip.startSeconds;
  const seconds = Math.round(Math.min(heard.seconds, length) * 10) / 10;
  if (!(seconds > 0) || heard.sent >= length - 1) return;
  // A second report needs a second's more to say.
  if (heard.sent > 0 && seconds < heard.sent + 1) return;
  if (seconds < QUICK_SECONDS && (away || heard.sent > 0)) return;
  signal(clip, "left", seconds, heard.sent);
  heard.sent = seconds;
}

/** Passages already counted as liked: a heart taken back and given again is one like. */
const likedOnce = new Set<string>();
function liked(clip: FeedClip) {
  if (likedOnce.has(clip.id)) return;
  likedOnce.add(clip.id);
  signal(clip, "liked");
}

/**
 * Why nothing is sounding, when nothing is: the listener paused it, iOS
 * wants a tap first, or the whole recitation took over. Null while it is
 * playing or on its way to — which is what a loading line is drawn for.
 */
type Rest = "user" | "blocked" | "handed" | null;

/**
 * Discover: short passages, one to a screen, swiped through like reels (the
 * owner's idea, Nov 2026). A passage repeats until you swipe; what you hear
 * through and what you swipe past shapes what comes next, with no buttons
 * for it (lib/clip-feed.ts, lib/clips.ts).
 *
 * The passages, their audio and the two elements that play them live in
 * lib/clip-audio.ts, outside React, because they have to be ready before
 * this screen exists: the Discover tab's tap starts the first passage
 * itself. So this component can mount to find its audio already playing,
 * and has to take that as it finds it.
 *
 * **Its own audio, not the player's.** A clip is a window on a recitation,
 * looped; the player's element carries a queue, a resume point and the lock
 * screen for whole recitations, and a clip must not disturb any of that:
 * "Pick up where you left off" still has to say where you left off. The two
 * are kept from sounding together in both directions, here.
 *
 * Nothing here goes through Web Audio, for the rule in CLAUDE.md: the loop
 * and the levelling are `currentTime` and `volume` on the element.
 */
export default function DiscoverFeed() {
  const [mode, setMode] = useState<FeedMode>(() => feedState.mode);
  /** The diagnostics panel's text while it is open (lib/clip-diag.ts). */
  const [panel, setPanel] = useState<string | null>(null);
  // No fade in. It came in over 180ms for a few hours (Dec 5 2026), over the
  // screen its tab was tapped on, and for those frames that screen showed
  // through the ayah: Search's faces and rows under the passage, the
  // owner's "not really the best". A reel app's tab changes in one frame,
  // and so does this; the mini player folds away behind the tabs on its
  // own (components/player-bar.tsx).
  const pick = (next: FeedMode) => {
    if (next === mode) {
      // Three quick taps on the open tab's name: what this phone measured.
      if (thirdTap()) setPanel(report());
      return;
    }
    // Inside the tap, so whatever the other tab plays first may start.
    hushClips();
    unlockClips();
    setFeedMode(next);
    setMode(next);
  };
  return (
    <>
      {/* Keyed on the tab: each is its own feed with its own place, and
          switching is leaving one and arriving at the other. */}
      <Feed key={mode} mode={mode} />
      {/* The two tabs, where a reel app keeps them (the owner's pick, Nov
          2026): everything, or only the reciters you follow. Over the feed
          and above the layout's status-bar fade. */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[35] flex items-center gap-1 px-3 pt-[calc(env(safe-area-inset-top)+0.25rem)] md:left-[14rem]">
        {(
          [
            ["forYou", "For you"],
            ["following", "Following"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => pick(value)}
            aria-pressed={mode === value}
            data-feed-tab={value}
            className={`pointer-events-auto flex min-h-12 items-center px-2 text-[19px] font-bold tracking-tight [text-shadow:0_1px_8px_rgb(0_0_0/0.5)] ${
              mode === value ? "text-white" : "text-white/50"
            }`}
          >
            {label}
          </button>
        ))}
        <AutoScrollSwitch />
      </div>
      {panel !== null && (
        <div className="fixed inset-0 z-[60] flex flex-col bg-black/95 p-4 pt-[calc(env(safe-area-inset-top)+1rem)]">
          <div className="mb-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(panel).then(
                  () => setPanel((p) => (p === null ? p : `COPIED\n${p}`)),
                  () => {},
                );
              }}
              className="min-h-12 flex-1 rounded-full bg-accent px-4 text-sm font-semibold text-black"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={() => setPanel(null)}
              className="min-h-12 flex-1 rounded-full border border-border px-4 text-sm font-semibold"
            >
              Close
            </button>
          </div>
          <pre className="min-h-0 flex-1 overflow-auto text-[11px] leading-snug whitespace-pre-wrap text-green-300 select-text">
            {panel}
          </pre>
        </div>
      )}
    </>
  );
}

function Feed({ mode }: { mode: FeedMode }) {
  const [clips, setClips] = useState<FeedClip[]>(() => feed().clips);
  // Where you left it: the feed is the same feed when you come back.
  const [active, setActive] = useState(() => Math.min(feed().position, Math.max(0, feed().clips.length - 1)));
  const [failed, setFailed] = useState(false);
  /** Asked and answered with nothing: Following, with nobody followed. */
  const [empty, setEmpty] = useState(false);
  // The tab's tap may have started it already.
  const [playing, setPlaying] = useState(() => {
    const el = clipElement();
    return !!el && !el.paused && !el.dataset.priming && currentClipId() === feed().clips[feed().position]?.id;
  });
  const [rest, setRest] = useState<Rest>(null);
  // Left to scroll by itself, the phone must not lock under it: leaving the
  // app stops the feed (below), so a lock 30s into a 2-minute passage would
  // end Auto scroll's run. Held only while it is on and sounding, as the
  // full player holds it (lib/screen-awake.ts).
  const autoScroll = useAutoScroll();
  useScreenAwake(autoScroll && playing);
  /** Asked to play and waiting on audio: at the start, or having outrun it. */
  const [stalled, setStalled] = useState(false);
  /** The ayah lit, and the passage it belongs to — see where it's passed down. */
  const [lit, setLit] = useState<{ clip: string; index: number }>({ clip: "", index: -1 });
  const [hearts, setHearts] = useState<Record<string, boolean>>({});
  const [follows, setFollows] = useState<Record<string, boolean>>({});
  /** Bumped by a double tap, to draw the heart again each time. */
  const [burst, setBurst] = useState<{ clip: string; n: number }>({ clip: "", n: 0 });
  /** The recitation being saved to a playlist, while its sheet is open. */
  const [saving, setSaving] = useState<string | null>(null);

  const player = usePlayer();
  const playerRef = useRef(player);
  const accountId = useAccountId();
  const toast = useToast();

  const pagerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: number;
    y0: number;
    dy: number;
    moved: boolean;
    /** Where the finger was and when, lately: its speed as it lifts. */
    trail: { y: number; t: number }[];
  } | null>(null);
  /** The touch that just ended was a swipe, so the click after it is not a tap. */
  const swipedRef = useRef(false);
  const wheelAtRef = useRef(0);
  const barRef = useRef<HTMLSpanElement>(null);
  /** The finger on the progress line, and the time it is showing. */
  const scrubRef = useRef<number | null>(null);
  const scrubTimeRef = useRef<HTMLSpanElement>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const clipsRef = useRef(clips);
  const activeRef = useRef(active);
  /** The slide the three on screen are laid out around: `active`, as rendered. */
  const laidRef = useRef(active);
  /** Seconds of the clip on screen actually played, for heard and skipped. */
  const heardRef = useRef({ seconds: 0, sent: 0 });
  /** Wall-clock listening not yet reported, and when it last ran. */
  const pendingRef = useRef({ seconds: 0, since: 0 });
  const fetchingRef = useRef(false);
  /** Asks for the next page, unless one is already on its way. */
  const askMoreRef = useRef<() => void>(() => {});
  /** The last tap, while a second one could still make it a like. */
  const tapRef = useRef<{ at: number; timer?: number; again: boolean } | null>(null);

  useEffect(() => {
    clipsRef.current = clips;
    activeRef.current = active;
    laidRef.current = active;
    playerRef.current = player;
  });

  // ---- the passages, if the app hadn't fetched them yet -------------------
  const fetchFirst = useCallback(() => {
    loadFeed().then(
      (all) => {
        setFailed(false);
        setEmpty(all.length === 0);
        setClips(all);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(() => {
    note(`feed drawn (${feed().clips.length} passages in hand)`);
    if (feed().clips.length === 0) fetchFirst();
  }, [fetchFirst]);

  // ---- the page under the bottom stack ---------------------------------
  /**
   * The feed runs down to the top of the tabs, and is told so before it is
   * first painted, straight on the element.
   *
   * It was state, 64 to begin with and measured in an effect: on arriving,
   * the feed was drawn one or two frames at the guess (5px short of the bar
   * in Safari, with Home showing in the strip; 20px under it in the Home
   * Screen app) and then jumped, everything pinned to its foot with it
   * (frame by frame in WebKit, Dec 4 2026). And it was the whole stack's
   * height, mini player included, so it would have followed the bar as that
   * folds away (components/player-bar.tsx): the tabs' top doesn't move.
   *
   * Rounded down, never to the nearest: in the Home Screen app the
   * home-indicator padding makes the height fractional, so the feed could
   * stop short of the bar and leave a sliver with the screen underneath
   * showing through — white specks along the bar's top edge on the owner's
   * iPhone (Nov 22 2026). Down, the feed runs under the bar by less than a
   * pixel, where the bar covers it.
   */
  const boxRef = useRef<HTMLDivElement | null>(null);
  const fitBox = useCallback(() => {
    const box = boxRef.current;
    const el = document.querySelector<HTMLElement>("[data-bottom-stack]");
    if (!box || !el) return;
    const all = el.getBoundingClientRect();
    const nav = el.querySelector("nav")?.getBoundingClientRect();
    // No tabs drawn (a desktop's sidebar): whatever the stack holds.
    const over = nav && nav.height > 0 ? all.bottom - nav.top : all.height;
    box.style.bottom = `${Math.floor(over)}px`;
  }, []);
  const setBox = useCallback(
    (el: HTMLDivElement | null) => {
      boxRef.current = el;
      fitBox();
    },
    [fitBox],
  );
  useEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-bottom-stack]");
    if (!el) return;
    const ro = new ResizeObserver(fitBox);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitBox]);

  // ---- telling the server ----------------------------------------------
  /** Listening since the last report, toward the day's goal. */
  const flush = useCallback(
    (trackId: string | undefined) => {
      const p = pendingRef.current;
      if (p.since) {
        const el = clipElement();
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
        .then((data: { streakEarned?: StreakEarned; todaySeconds?: number; date?: string } | null) => {
          if (data?.streakEarned) emitStreakEarned(data.streakEarned);
          noteTodaySeconds(data?.date, data?.todaySeconds);
        })
        .catch(() => {});
    },
    [accountId],
  );

  // ---- playing ---------------------------------------------------------
  /**
   * Makes slide `i` the one that sounds, now, without waiting for React.
   * Where its opening is already in, play() happens inside this very call —
   * from a swipe that is the finger's own event, which is also the surest
   * thing iOS can be given.
   */
  const sound = (i: number) => {
    const clip = clipsRef.current[i];
    if (!clip) return;
    activeRef.current = i;
    playClip(clip).then(
      () => {
        if (activeRef.current === i) setRest(null);
      },
      // Refused: no tap has unlocked it yet, or it could not be fetched.
      () => {
        if (activeRef.current === i) setRest("blocked");
      },
    );
  };
  /**
   * Plays slide `i` again from where it stopped, if what it stopped on is
   * still there; from its start if not. `seekTo` moves it first.
   *
   * "If it is still there" was not asked until Nov 2026. A phone may empty
   * the stream's buffer, or drop the stream, while the app is in the
   * background, and play() on that waits for audio that by the feed's own
   * books arrived long ago: the owner came back, tapped, and nothing
   * happened until the app was closed. So what is held is checked first,
   * and a play that has not moved the clock is taken for the same thing
   * however it came about, and started from nothing. Since Dec 6 2026 both
   * are the audio's own business (`healClip`, `guardClip`), asked of every
   * play: a swipe had neither.
   */
  const resumeAt = (i: number, seekTo?: number) => {
    const clip = clipsRef.current[i];
    const el = clipElement();
    setRest(null);
    if (!clip) return;
    healClip(clip);
    if (el && currentClipId() === clip.id && clipPlaced() && clipReady(clip)) {
      if (seekTo !== undefined) seekClip(seekTo);
      // Left at the passage's end (the owner's log, Dec 6 2026: back in the
      // app with the clock on the last of the audio and nothing ahead of
      // it): round again, as it would have gone had it been playing.
      else if (clipTime() >= clip.endSeconds - 0.3) restartClip();
      el.play().catch(() => setRest("blocked"));
      // Watched until it sounds; started from nothing if it doesn't
      // (lib/clip-audio.ts `guardClip`).
      guardClip(clip);
    } else {
      nextPlayIs("tap");
      sound(i);
    }
  };
  const resumeRef = useRef(resumeAt);
  useEffect(() => {
    resumeRef.current = resumeAt;
  });
  // A new slide: settle up for the one left, play this one, and get the one
  // after it ready in the other element.
  const previousRef = useRef<FeedClip | null>(null);
  useEffect(() => {
    const clip = clips[active];
    if (!clip) return;
    feed().position = active;
    const previous = previousRef.current;
    if (previous?.id !== clip.id) {
      if (previous) {
        flush(previous.track.id);
        left(previous, heardRef.current);
      }
      previousRef.current = clip;
      heardRef.current = { seconds: 0, sent: 0 };
      if (barRef.current) barRef.current.style.width = "0%";
      // Unless a swipe (`sound`) or the tab's tap already has it going. "Has
      // it" is not enough: a remount pauses everything on its way out
      // (React's development double-mount does exactly that), so one that is
      // the right passage but silent is started again.
      const el = clipElement();
      if (currentClipId() !== clip.id || !el || el.paused) sound(active);
      // A swipe inside one stream starts no play event to say so.
      else announce(clip, true);
    }
    // What comes next, whenever it becomes known (a page arriving counts):
    // the openings of the next three, so a thumb moving through them finds
    // each one ready. Only the passage that is sounding is fetched whole.
    for (const c of clips.slice(active + 1, active + 4)) prepareClip(c);
    // The slide on screen's own too: only `warm()` held it before, so the
    // Following tab, a list fetched again, or a tap before warm() had its
    // answer drew the slide without it.
    holdScenes(clips, active, active + 3);
    keepClips(clips.slice(Math.max(0, active - 1), active + 4));
    // `sound` reads refs; a slide or a new page is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, clips]);

  // The player started something (Continue full surah): the feed gives way,
  // the moment the player is actually sounding. Only a start made while the
  // feed is open counts. Arriving with a recitation already playing is the
  // other direction — the feed takes over (`begin` below) — and until Nov
  // 2026 this ran on arrival too and stopped the feed's first passage a
  // moment after it began, which the owner met as "it stops".
  const playerWasPlayingRef = useRef(player.isPlaying);
  useEffect(() => {
    const started = player.isPlaying && !playerWasPlayingRef.current;
    if (player.isPlaying !== playerWasPlayingRef.current) note(`  player says ${player.isPlaying ? "playing" : "not playing"}`);
    playerWasPlayingRef.current = player.isPlaying;
    if (started) {
      hushClips();
      releaseNowPlaying();
    }
  }, [player.isPlaying]);

  // The full player was put away: the surah stops and the passage takes the
  // sound back, as a reel does when what was opened over it is closed. It
  // used to play on under a silent feed, which the owner met as wrong at
  // once (Nov 2026). The surah keeps its place (Pick up where you left off
  // has it), and the passage carries on from where the surah had reached
  // if that is still inside it, so closing is the same voice going on. A
  // surah paused in the player leaves the passage paused: nothing starts
  // that wasn't sounding.
  useEffect(() => {
    const back = () => {
      const p = playerRef.current;
      const i = activeRef.current;
      const clip = clipsRef.current[i];
      if (!p.isPlaying) {
        setRest((r) => (r === "handed" ? "user" : r));
        return;
      }
      const at = p.currentTime;
      p.pause();
      const inside = clip && p.current?.id === clip.track.id && at > clip.startSeconds && at < clip.endSeconds - 1;
      resumeRef.current(i, inside ? at : undefined);
    };
    window.addEventListener(PLAYER_CLOSED_EVENT, back);
    return () => window.removeEventListener(PLAYER_CLOSED_EVENT, back);
  }, []);

  // ---- turning the page -----------------------------------------------
  /**
   * The feed is paged by hand, not by the browser's scroll snapping, which
   * is what it was first: Safari's snap takes its time settling, and the
   * owner felt it against Instagram at once ("when you're scrolling through,
   * it's a little bit slow"). Here the slide is under the finger from the
   * first pixel (a CSS variable, no render), and on letting go it is decided
   * there and then: the next passage starts sounding as the slide begins to
   * move, not when it has arrived. Three slides exist at a time, each placed
   * by how far it is from the one on screen.
   */
  /**
   * Puts the three slides where they belong, `dy` pixels off, by writing
   * each one's own transform. It was one CSS variable on their parent, read
   * by all three — and a custom property is inherited, so every pixel of a
   * drag made the browser restyle every element inside all three slides.
   * On a phone that is the difference between following the finger and
   * trailing it (the owner, twice: "not smooth", Nov 2026).
   */
  const place = (dy: number, glide: boolean) => {
    const pager = pagerRef.current;
    if (!pager) return;
    for (const el of pager.children as HTMLCollectionOf<HTMLElement>) {
      const i = Number(el.dataset.index);
      if (!Number.isInteger(i)) continue;
      el.style.transition = glide ? `transform ${TURN_MS}ms cubic-bezier(0.22, 0.8, 0.2, 1)` : "none";
      el.style.transform = `translate3d(0, calc(${(i - laidRef.current) * 100}% + ${dy}px), 0)`;
    }
  };
  /** Ends a turn: the slides are told which of them is on screen. */
  const settleRef = useRef<{ timer: number; finish: () => void } | null>(null);
  /**
   * `auto` is Auto scroll turning the page at a passage's end
   * (lib/auto-scroll.ts): not a swipe, so not counted or logged as one, and
   * the next passage is started before the slide moves, in this call. The
   * stream runs on past the passage's last ayah, and a frame's wait would
   * let the start of the next ayah, which isn't in the passage, be heard.
   * playClip asks healClip and guardClip as every play does.
   */
  const turn = (by: number, how: "swipe" | "auto" = "swipe") => {
    const pager = pagerRef.current;
    const from = activeRef.current;
    const to = Math.min(clipsRef.current.length - 1, Math.max(0, from + by));
    // A swipe on at the last passage: ask once more. The page asked for
    // when it came into view brought nothing new (a small library, a
    // Following tab of two passages), and nothing else would ask again.
    if (to === from && by > 0) askMoreRef.current();
    if (to === from || !pager) return;
    if (how === "auto") {
      touched(`auto scroll to passage ${to + 1}`);
      sound(to);
    } else {
      touched(`swipe ${by > 0 ? "down" : "up"} to passage ${to + 1}`);
      countUsage("discover:swipe");
      if (!swipedOnce()) markSwiped();
    }
    // The picture first, by CSS alone: the slides as they are, pushed one
    // screen along. React is only told once that has finished, so nothing
    // it has to do — a new slide, the effects below — can sit between the
    // finger and the movement.
    place((from - to) * pager.clientHeight, true);
    // Then the sound, one frame on. It was first, in the finger's own
    // event, and on the owner's phone moving the stream and calling play()
    // holds the page 85-190 ms (the panel's STALL lines, Nov 2026: "seek,
    // play, play returned" inside every one) — with the glide not yet
    // handed to the compositor, so the slide sat still under a lifted
    // finger for that long on every swipe. Once the frame that starts the
    // glide is out, the same call can take what it takes and the slide
    // keeps moving. The element was started by a tap long before, so iOS
    // does not need this play() to be inside the gesture.
    activeRef.current = to;
    if (how === "swipe") nextPlayIs("swipe");
    requestAnimationFrame(() =>
      window.setTimeout(() => {
        // Unless another swipe has gone past it, or the next touch settled
        // this turn early and the slide's own effect already started it.
        if (activeRef.current === to && currentClipId() !== clipsRef.current[to]?.id) timed("start of sound", () => sound(to));
      }, 0),
    );
    const finish = () => {
      settleRef.current = null;
      // No glide for what React is about to write: the slides are already
      // where the new layout puts them.
      for (const el of pager.children as HTMLCollectionOf<HTMLElement>) el.style.transition = "none";
      timed("slides redrawn", () => flushSync(() => setActive(to)));
    };
    settleRef.current = { timer: window.setTimeout(finish, TURN_MS), finish };
  };
  const autoTurnRef = useRef(() => turn(1, "auto"));
  useEffect(() => {
    autoTurnRef.current = () => turn(1, "auto");
  });
  useEffect(
    () => () => {
      if (settleRef.current) window.clearTimeout(settleRef.current.timer);
    },
    [],
  );
  /**
   * Until the first swipe on this phone, the passage lifts a little and
   * settles back, twice, showing the edge of the one under it. Nothing on a
   * slide says another is there, and a passage repeats, so someone who
   * hasn't used Reels hears the same minute go round and takes it for all
   * there is (the owner asked for whatever wasn't intuitive, Nov 22 2026).
   * A "Swipe up" label was tried first: on a 667pt screen there is no gap
   * for it that a long ayah doesn't fill (the ayah's box ends 22px above the
   * reciter's row), so a movement it is, which takes no room.
   */
  const canPeek = clips.length > 1 && active === 0;
  useEffect(() => {
    if (!canPeek || swipedOnce()) return;
    const timers: number[] = [];
    const idle = () => !dragRef.current && !settleRef.current && activeRef.current === 0;
    const peekAt = (ms: number) =>
      timers.push(
        window.setTimeout(() => {
          const pager = pagerRef.current;
          if (!pager || !idle()) return;
          place(-Math.round(pager.clientHeight * PEEK_FRACTION), true);
          timers.push(
            window.setTimeout(() => {
              // A finger that landed mid-peek owns the slides now.
              if (idle()) place(0, true);
            }, PEEK_HOLD_MS),
          );
        }, ms),
      );
    peekAt(PEEK_FIRST_MS);
    peekAt(PEEK_FIRST_MS + PEEK_AGAIN_MS);
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [canPeek]);
  /** A turn still sliding is finished at once: for the next touch. */
  const settleNow = () => {
    const s = settleRef.current;
    if (!s) return;
    window.clearTimeout(s.timer);
    s.finish();
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // A finger down again soon after a tap: that tap's pause is called off,
    // and this touch, if it ends as a tap too, is a like.
    const tapped = tapRef.current;
    if (tapped) {
      if (performance.now() - tapped.at < DOUBLE_TAP_MS) {
        if (tapped.timer !== undefined) window.clearTimeout(tapped.timer);
        tapped.timer = undefined;
        tapped.again = true;
      } else if (tapped.timer === undefined) tapRef.current = null;
    }
    timed("settle", settleNow);
    mark("finger down");
    framesStart();
    swipedRef.current = false;
    dragRef.current = {
      id: e.pointerId,
      y0: e.clientY,
      dy: 0,
      moved: false,
      trail: [{ y: e.clientY, t: e.timeStamp }],
    };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const pager = pagerRef.current;
    if (!d || !pager || e.pointerId !== d.id) return;
    let dy = e.clientY - d.y0;
    d.trail.push({ y: e.clientY, t: e.timeStamp });
    while (d.trail.length > 2 && e.timeStamp - d.trail[0].t > FLICK_WINDOW_MS) d.trail.shift();
    if (!d.moved) {
      if (Math.abs(dy) < DRAG_STARTS_PX) return;
      d.moved = true;
      swipedRef.current = true;
      try {
        pager.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the browser doesn't hold (a test's): it still drags.
      }
    }
    // Nothing above the first or below the last: it gives a little and stops.
    if ((dy > 0 && activeRef.current === 0) || (dy < 0 && activeRef.current >= clipsRef.current.length - 1)) dy *= 0.25;
    d.dy = dy;
    place(dy, false);
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const pager = pagerRef.current;
    if (!d || e.pointerId !== d.id) return;
    dragRef.current = null;
    mark("finger up");
    framesStop(d.moved ? "swipe" : "tap");
    if (!d.moved) {
      // A tap, where it lands on the passage and not on a button over it.
      // Taken here, off the finger lifting, not off `click`: the like's
      // second tap is known for what it is the moment it lands.
      if (e.type === "pointerup" && (e.target as Element).closest?.("[data-feed-tap]")) onTap();
      return;
    }
    // A swipe: whatever tap came before it is over.
    tapRef.current = null;
    if (!pager) return;
    // How fast the finger was going as it left: over the trail's last
    // tenth of a second, on the events' own clock. A finger that stopped
    // before lifting has no speed, however fast it got there.
    const from = d.trail.find((p) => e.timeStamp - p.t <= FLICK_WINDOW_MS) ?? d.trail[d.trail.length - 1];
    const rested = e.timeStamp - d.trail[d.trail.length - 1].t > FLICK_WINDOW_MS;
    const speed = rested ? 0 : (e.clientY - from.y) / Math.max(1, e.timeStamp - from.t);
    const way = d.dy < 0 ? 1 : -1;
    const flicked = Math.abs(speed) > FLICK_PX_PER_MS && Math.abs(d.dy) > FLICK_MIN_PX;
    // The flick's own way: one made back toward where it began cancels.
    const far = flicked ? (speed < 0 ? 1 : -1) === way : Math.abs(d.dy) > pager.clientHeight * TURN_AT_FRACTION;
    const before = activeRef.current;
    if (far) turn(way);
    // Not far enough, or nothing that way: back where it was.
    if (activeRef.current === before) place(0, true);
  };
  // ---- the progress line, dragged -----------------------------------------
  /**
   * The line along the bottom is the passage's length and can be dragged,
   * as a reel's can: the owner asked for a way "to see how long it is… and
   * to go back as well" (Nov 2026). While a finger is on it the line, the
   * time and the ayah shown follow the finger and the recitation plays on
   * where it was; it moves once, on letting go. Seeking on every pixel
   * would be a stutter of syllables, and each seek holds that phone's page
   * (the panel's STALL lines).
   */
  const scrubAt = (e: React.PointerEvent<HTMLElement>): number | null => {
    const clip = clipsRef.current[activeRef.current];
    if (!clip) return null;
    const box = e.currentTarget.getBoundingClientRect();
    const done = Math.min(1, Math.max(0, (e.clientX - box.left) / Math.max(1, box.width)));
    const length = clip.endSeconds - clip.startSeconds;
    const t = clip.startSeconds + done * length;
    if (barRef.current) barRef.current.style.width = `${done * 100}%`;
    if (scrubTimeRef.current) scrubTimeRef.current.textContent = `${clock(done * length)} / ${clock(length)}`;
    const at = clip.ayat.findIndex((a) => t >= a.startSeconds - 0.02 && t < a.endSeconds);
    if (at >= 0) setLit((was) => (was.clip === clip.id && was.index === at ? was : { clip: clip.id, index: at }));
    return t;
  };
  const onScrubDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer the browser doesn't hold (a test's): it still drags.
    }
    scrubRef.current = e.pointerId;
    setScrubbing(true);
    scrubAt(e);
  };
  const onScrubMove = (e: React.PointerEvent<HTMLElement>) => {
    if (scrubRef.current === e.pointerId) scrubAt(e);
  };
  const onScrubEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (scrubRef.current !== e.pointerId) return;
    const t = e.type === "pointerup" ? scrubAt(e) : null;
    scrubRef.current = null;
    setScrubbing(false);
    if (t !== null) seekClip(t);
  };

  /** A mouse wheel or trackpad, for the app on a desktop. */
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (Math.abs(e.deltaY) < 24 || now - wheelAtRef.current < 450) return;
    wheelAtRef.current = now;
    turn(e.deltaY > 0 ? 1 : -1);
  };

  // ---- more clips ----------------------------------------------------------
  useEffect(() => {
    askMoreRef.current = () => {
      if (fetchingRef.current) return;
      fetchingRef.current = true;
      moreFeed()
        .then(setClips)
        .catch(() => {})
        .finally(() => {
          fetchingRef.current = false;
        });
    };
  });
  useEffect(() => {
    if (clips.length === 0 || clips.length - active > FETCH_WHEN_LEFT) return;
    askMoreRef.current();
  }, [active, clips]);

  // ---- the clock: loop, lit ayah, progress ---------------------------------
  // Read off the element every frame while it's on screen, and on
  // `timeupdate` as well, which is what still fires with the phone locked.
  useEffect(() => {
    const els = clipAudio();
    if (els.length === 0) return;
    let frame = 0;
    let last = performance.now();
    const current = () => clipElement();

    const tick = () => {
      const el = current();
      const clip = clipsRef.current[activeRef.current];
      // Only once this passage is the one in the element and placed: until
      // then the clock is the last passage's, or nothing's.
      if (!el || !clip || currentClipId() !== clip.id || !clipPlaced() || el.seeking) return;
      // A finger on the progress line has the line and the lit ayah.
      if (scrubRef.current !== null) return;
      const now = performance.now();
      if (!el.paused) heardRef.current.seconds += (now - last) / 1000;
      last = now;

      const t = clipTime();
      if (t >= clip.endSeconds - 0.03) {
        // Round again. Heard through once is the signal; the fifth time
        // round says nothing the first didn't.
        // Reaching the end is the whole passage, a finger on the line or not.
        const h = heardRef.current;
        h.seconds = Math.max(h.seconds, clip.endSeconds - clip.startSeconds);
        left(clip, h);
        // Or on to the next, with Auto scroll on (lib/auto-scroll.ts).
        const busy = !!dragRef.current || !!settleRef.current;
        if (atPassageEnd({ auto: autoScrollOn(), at: activeRef.current, count: clipsRef.current.length, busy }) === "next") {
          autoTurnRef.current();
          return;
        }
        restartClip();
        return;
      }
      if (!el.paused) heard(clip.id, t);
      // The ayah being recited; in the breath between two (up to
      // MAX_JOIN_SECONDS, lib/clips.ts), the one just finished. With nothing
      // found there the slide fell back to the passage's first ayah until
      // the next began. Its word light ends with its own last word either way.
      let at = clip.ayat.findIndex((a) => t >= a.startSeconds - 0.02 && t < a.endSeconds);
      if (at < 0) at = clip.ayat.findLastIndex((a) => t >= a.endSeconds);
      setLit((was) => (was.clip === clip.id && was.index === at ? was : { clip: clip.id, index: at }));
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
    /** Everything a play starts that isn't React state. */
    const begin = () => {
      // Never two recitations at once: the feed takes over from the player.
      // pause, not toggle: isPlaying is what React last heard, and a toggle
      // on a player already stopped would start it.
      playerRef.current.pause();
      announce(clipsRef.current[activeRef.current], true);
      last = performance.now();
      pendingRef.current.since = performance.now();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(loop);
    };
    const mine = (e: Event) => e.target === current() && !(e.target as HTMLElement).dataset.priming;
    const onPlay = (e: Event) => {
      if (!mine(e)) return;
      mark("ev play");
      begin();
      setPlaying(true);
    };
    // "play" says it was asked to; "playing" says sound is coming out. With
    // a passage that starts on its opening seconds the two can be apart.
    const onWaiting = (e: Event) => {
      if (!mine(e)) return;
      mark("ev waiting");
      setStalled(true);
      waited();
    };
    const onPlaying = (e: Event) => {
      if (mine(e)) setStalled(false);
    };
    const onPause = (e: Event) => {
      if (!mine(e)) return;
      mark("ev pause");
      setPlaying(false);
      // Unless it stopped for the player (Continue full surah), whose tile
      // it then is.
      if (!playerRef.current.isPlaying) announce(clipsRef.current[activeRef.current], false);
      cancelAnimationFrame(frame);
      flush(clipsRef.current[activeRef.current]?.track.id);
      pendingRef.current.since = 0;
    };
    const onTime = (e: Event) => {
      if (e.target === current()) tick();
    };
    const onHide = () => {
      const clip = clipsRef.current[activeRef.current];
      flush(clip?.track.id);
      if (clip) left(clip, heardRef.current, true);
    };
    // Leaving the app stops the feed, and it stays stopped on coming back
    // until a tap (the owner's pick, Nov 2026, over carrying on by itself,
    // which shipped for an hour): a reel doesn't play in your pocket, and
    // it doesn't start talking when the phone is picked up again. Unlike a
    // whole recitation in the player, which is meant to keep going.
    const onVisibility = () => {
      if (!document.hidden) {
        // Back: whatever was lost while away is fetched again now, the
        // passage on screen and the ones a swipe would reach, so the tap or
        // swipe that plays one finds it ready.
        const at = activeRef.current;
        // What the audio was found holding, for the log: the one line that
        // says afterwards what the phone did while the app was away.
        noteAudio("discover", `back: ${clipState()}`);
        for (const clip of clipsRef.current.slice(Math.max(0, at - 1), at + 4)) prepareClip(clip);
        wakeClips();
        return;
      }
      const el = current();
      const wasPlaying = !!el && !el.paused;
      const leaving = clipsRef.current[activeRef.current];
      if (leaving) left(leaving, heardRef.current, true);
      hushClips();
      if (wasPlaying) setRest("user");
    };
    document.addEventListener("visibilitychange", onVisibility);
    for (const el of els) {
      el.addEventListener("play", onPlay);
      el.addEventListener("waiting", onWaiting);
      el.addEventListener("playing", onPlaying);
      el.addEventListener("pause", onPause);
      el.addEventListener("timeupdate", onTime);
    }
    window.addEventListener("pagehide", onHide);
    // Already sounding when the screen arrived: its play event has been and
    // gone, so pick it up from here.
    const now = current();
    if (now && !now.paused && !now.dataset.priming) begin();
    return () => {
      // Named on the panel beside a stall when the tab is left (`leaving`).
      mark("feed stops");
      cancelAnimationFrame(frame);
      for (const el of els) {
        el.removeEventListener("play", onPlay);
        el.removeEventListener("waiting", onWaiting);
        el.removeEventListener("playing", onPlaying);
        el.removeEventListener("pause", onPause);
        el.removeEventListener("timeupdate", onTime);
        // Leaving the tab: stop.
        el.pause();
      }
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      releaseNowPlaying();
      // …and count what was heard.
      const last = clipsRef.current[activeRef.current];
      flush(last?.track.id);
      if (last) left(last, heardRef.current, true);
      // So a remount plays again: without this, React's development
      // double-mount paused the passage here and the effect above, seeing
      // the same slide as before, never restarted it.
      previousRef.current = null;
    };
  }, [flush]);

  // ---- hearts and follows ----------------------------------------------
  const hearted = (t: PlayerTrack) => hearts[t.id] ?? t.isFavorite ?? false;
  // Its own taps, then a tap on another screen since the app opened
  // (lib/follow-state.ts), then what the page of clips was drawn with.
  const followed = (c: FeedClip) =>
    follows[c.track.reciterId] ?? followedNow(c.track.reciterId) ?? c.following;

  const setHeart = (t: PlayerTrack, next: boolean) => {
    if (hearted(t) === next) return;
    setHearts((h) => ({ ...h, [t.id]: next }));
    post("/api/favorites", { trackId: t.id, favorite: next })
      .then((res) => {
        if (!res.ok) throw new Error();
      })
      .catch(() => {
        setHearts((h) => ({ ...h, [t.id]: !next }));
        toast("Couldn't update. Check your connection and try again.", { failed: true });
      });
  };
  const setFollow = (c: FeedClip) => {
    const id = c.track.reciterId;
    const next = !followed(c);
    setFollows((f) => ({ ...f, [id]: next }));
    setFollowed(id, next);
    // The other tab's list was drawn from who was followed then.
    if (mode === "forYou") forget("following");
    const write = post("/api/follows", { reciterId: id, follow: next });
    followPending(write);
    write
      .then((res) => {
        if (!res.ok) throw new Error();
      })
      .catch(() => {
        setFollows((f) => ({ ...f, [id]: !next }));
        setFollowed(id, !next);
        toast("Couldn't update. Check your connection and try again.", { failed: true });
      });
  };

  // ---- taps ----------------------------------------------------------------
  /**
   * One tap pauses or plays; two close together like, as on a reel, and a
   * double tap only ever likes — it never takes a heart back.
   *
   * Third version, each bought by the owner's words (Nov 2026). First a
   * pause waited out the whole double-tap window: "a little bit slow".
   * Then the first tap paused at once and a second put it back, with the
   * play mark held back so a like wouldn't flash it — so every like cut
   * the recitation for a quarter-second, the mark could still flash on a
   * slow double tap, and the heart came only with the second *click*: "it
   * takes a while to like… the liking aspect is flawed". Now taps are read
   * off the finger itself. A like is known when the second finger lands,
   * so the first tap's pause only has to wait for that (PAUSE_AFTER_MS, not
   * the tap-to-tap window), and when it comes nothing was paused and no
   * mark was drawn: a like touches nothing but the heart.
   */
  const pauseNow = () => {
    touched("tap: pause");
    clipElement()?.pause();
    setRest("user");
  };
  // Play again from where it was: the passage is still in the element.
  const resume = () => {
    touched("tap: play");
    resumeAt(active);
  };
  const isSounding = () => {
    const el = clipElement();
    return !!el && !el.paused && currentClipId() === clips[active]?.id;
  };
  const onTap = () => {
    const clip = clips[active];
    if (!clip) return;
    const before = tapRef.current;
    tapRef.current = null;
    if (before?.again) {
      touched("double tap: like");
      setHeart(clip.track, true);
      liked(clip);
      setBurst((b) => ({ clip: clip.id, n: b.n + 1 }));
      return;
    }
    const at = performance.now();
    if (!isSounding()) {
      // Reached without the tab's tap (a reload, a link), nothing has been
      // unlocked: this tap is every element's permission to play from here
      // on, and without it the first swipe sat silent. The passage plays
      // inside it, first, and the unlock after (see startFromTap).
      if (!clipsUnlocked()) {
        resume();
        unlockClips();
        tapRef.current = { at, again: false };
        return;
      }
      // Otherwise it waits as a pause does, for a second finger: played at
      // once, a like on a paused passage started it too (Nov 2026).
      const timer = window.setTimeout(() => {
        if (tapRef.current?.timer !== timer) return;
        tapRef.current = { at, again: false };
        if (!isSounding()) resume();
      }, PAUSE_AFTER_MS);
      tapRef.current = { at, timer, again: false };
      return;
    }
    const timer = window.setTimeout(() => {
      if (tapRef.current?.timer !== timer) return;
      tapRef.current = null;
      if (isSounding()) pauseNow();
    }, PAUSE_AFTER_MS);
    tapRef.current = { at, timer, again: false };
  };
  /** The screen reader's button: no double tap to wait for. */
  const onToggle = () => (isSounding() ? pauseNow() : resume());

  /**
   * The whole recitation from this point, in the real player, opened full
   * screen. The passage
   * keeps sounding until the player is — the effect above stops it then — so
   * the hand-over is the same voice carrying on, not a silence and a start.
   */
  const continueSurah = (c: FeedClip) => {
    const from = currentClipId() === c.id && clipPlaced() ? clipTime() : c.startSeconds;
    // Asking for the rest of the surah is the plainest "more of this".
    liked(c);
    setRest("handed");
    watchHandOver(from);
    player.playQueue([c.track], 0, from);
    // …and the full player comes up over the feed, so "continue" visibly
    // goes somewhere. Closing it is back to the feed.
    window.dispatchEvent(new Event(OPEN_PLAYER_EVENT));
    fetch(`/api/reciters/${c.track.reciterId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks: PlayerTrack[] } | null) => {
        if (data) player.continueAfter(c.track.id, followingSurahs(c.track, data.tracks));
      })
      .catch(() => {});
  };

  if (clips.length === 0) {
    return (
      <div
        ref={setBox}
        data-feed
        className={`fixed inset-x-0 top-0 bottom-16 z-20 flex items-center justify-center bg-bg md:left-[14rem]`}
      >
        {failed ? (
          <button
            type="button"
            onClick={fetchFirst}
            className="min-h-12 rounded-full border border-border px-5 text-sm font-semibold"
          >
            Try again
          </button>
        ) : empty ? (
          <div className="flex flex-col items-center gap-4 px-10 text-center">
            <p className="text-sm text-muted">
              {mode === "following" ? "No followed reciters yet" : "Nothing to discover yet"}
            </p>
            {mode === "following" && (
              <PrefetchLink
                href="/reciters"
                className="flex min-h-12 items-center rounded-full border border-border px-5 text-sm font-semibold"
              >
                Browse reciters
              </PrefetchLink>
            )}
          </div>
        ) : (
          <span aria-busy="true" className="h-10 w-10 animate-pulse rounded-full bg-surface-2" />
        )}
      </div>
    );
  }

  const paused = rest === "user" || rest === "blocked";
  // Each passage's night scene, never the one the slide before it has
  // (lib/clip-scene.ts). A page kept from before scenes has none: the glow alone.
  const scenes = feedScenes(clips);
  return (
    <div ref={setBox} data-feed className={`fixed inset-x-0 top-0 bottom-16 z-20 bg-bg md:left-[14rem]`}>
      <div
        ref={pagerRef}
        data-pager
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onWheel={onWheel}
        // The page turns under the finger here, so the browser must not try
        // to scroll, select or call out anything in it.
        className="relative h-full touch-none overflow-clip select-none [-webkit-touch-callout:none]"
      >
        {clips.map((clip, i) =>
          Math.abs(i - active) > DRAWN_AROUND ? null : (
            <section
              key={clip.id}
              data-index={i}
              // The passage's edges, for pnpm test:phone to hold playback to.
              data-start={clip.startSeconds}
              data-end={clip.endSeconds}
              // Placed by how far it is from the slide on screen; a drag and
              // a turn write over this by hand (`place`), and React writes
              // it again only when `active` changes. Clipped, not hidden: a hidden box can still be
              // scrolled, and one was, by focus, cutting the top off.
              style={{ transform: `translate3d(0, ${(i - active) * 100}%, 0)` }}
              className="absolute inset-0 overflow-clip will-change-transform"
              aria-label={`${clip.track.surahName ?? clip.track.title}, ${clip.track.reciterName}`}
            >
              <Slide
                clip={clip}
                scene={scenes[i]}
                playing={i === active && playing}
                paused={i === active && paused && !playing}
                // Only ever this passage's own: one number shared by every
                // slide showed the new passage at the old one's ayah for a
                // moment after a swipe.
                lit={i === active && lit.clip === clip.id ? lit.index : -1}
                // The heart is the passage's it was given on: one count
                // shared by every slide drew it again on the next passage
                // after a swipe ("the like is still flashing", the owner).
                burst={burst.clip === clip.id ? burst.n : 0}
                hearted={hearted(clip.track)}
                following={followed(clip)}
                onToggle={onToggle}
                onHeart={() => {
                  if (!hearted(clip.track)) liked(clip);
                  setHeart(clip.track, !hearted(clip.track));
                }}
                onFollow={() => setFollow(clip)}
                onSave={() => setSaving(clip.track.id)}
                onContinue={() => continueSurah(clip)}
              />
            </section>
          ),
        )}
      </div>
      {/* How far through the passage, along the bottom edge; breathing while
          the audio is still on its way, so a wait reads as a wait. Both are
          always there and one is hidden: the bar is written to by ref. */}
      {/* …and dragged, to go back or on within the passage: a strip a thumb
          can land on, with the line at its foot. Outside the pager, so a
          drag along it is never a swipe. */}
      <div
        data-scrub
        onPointerDown={onScrubDown}
        onPointerMove={onScrubMove}
        onPointerUp={onScrubEnd}
        onPointerCancel={onScrubEnd}
        className="absolute inset-x-0 bottom-0 h-8 touch-none select-none [-webkit-tap-highlight-color:transparent]"
      />
      <span
        aria-hidden
        className={`pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-4 py-1.5 text-[17px] font-semibold tabular-nums text-white ${scrubbing ? "" : "hidden"}`}
      >
        <span ref={scrubTimeRef} />
      </span>
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 bottom-1.5 block rounded-full bg-white/25 transition-[height] duration-100 ${scrubbing ? "h-1.5" : "h-[3px]"}`}
      >
        <span
          data-loading={rest === null && (!playing || stalled) ? "" : undefined}
          className={`absolute inset-0 animate-pulse bg-accent/60 ${rest === null && (!playing || stalled) ? "" : "hidden"}`}
        />
        <span
          ref={barRef}
          data-feed-bar
          className={`relative block h-full rounded-full bg-accent ${rest === null && (!playing || stalled) && !scrubbing ? "invisible" : ""}`}
          style={{ width: "0%" }}
        >
          {/* The knob is what says the line can be dragged. It was a bare
              2px line on the tab bar's edge, which read as a border: the
              owner, Nov 2026, "you don't know it's there". The same white
              knob on green as the full player's own line. */}
          <span
            data-scrub-knob
            className={`absolute right-0 top-1/2 block translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.5)] transition-[width,height] duration-100 ${scrubbing ? "size-4" : "size-3"}`}
          />
        </span>
      </span>
      {saving && (
        <Suspense fallback={null}>
          <AddToPlaylistSheet trackIds={[saving]} onClose={() => setSaving(null)} />
        </Suspense>
      )}
    </div>
  );
}

/**
 * A finger on the feed, in the audio log (/account/audio-log). The owner,
 * sending that log on Dec 6 2026: "if there's something where it also gets
 * the touch". Without it a pause in the log could be a tap or the phone,
 * and a swipe inside the stream left no line at all.
 */
function touched(what: string): void {
  noteAudio("touch", `discover, ${what}`);
}

/**
 * Tells the phone's Now Playing tile that this passage is what sounds, so
 * the Dynamic Island and the lock screen show it and their button works on
 * it (lib/now-playing.ts says what they showed before).
 */
function announce(clip: FeedClip | undefined, playing: boolean): void {
  if (!clip) return;
  const placed = currentClipId() === clip.id && clipPlaced();
  holdNowPlaying({
    title: `${clip.track.surahName ?? clip.track.title} · ${clip.ayahFrom === clip.ayahTo ? clip.ayahFrom : `${clip.ayahFrom}–${clip.ayahTo}`}`,
    artist: clip.track.reciterName,
    album: "Discover",
    artworkUrl: clip.track.artworkUrl,
    playing,
    duration: clip.endSeconds - clip.startSeconds,
    position: placed ? clipTime() - clip.startSeconds : 0,
    // The lock screen's and the Dynamic Island's button. Asked and watched
    // like any other play (lib/clip-audio.ts), and written in the log.
    onPlay: () => {
      noteAudio("lock screen play", "discover");
      healClip(clip);
      if (currentClipId() === clip.id && clipPlaced() && clipReady(clip)) {
        void clipElement()?.play().catch(() => {});
        guardClip(clip);
      } else void playClip(clip).catch(() => {});
    },
    onPause: () => {
      noteAudio("lock screen pause", "discover");
      clipElement()?.pause();
    },
  });
}

/**
 * Shows a scene once its picture is in, with a fade; one already in the
 * phone's cache is shown without waiting for a load that has been and gone.
 */
function sceneIn(img: HTMLImageElement | null) {
  if (!img) return;
  // The small inline copy under it is let go once the picture covers it: a
  // blurred layer per slide drawn, moved by every turn, for nothing.
  const small = img.parentElement?.querySelector<HTMLElement>("[data-scene-small]");
  const drop = () => small && (small.hidden = true);
  // On the panel: whether a phone draws its slides with the picture in hand
  // (nothing on this Mac is that phone's network).
  const name = img.dataset.scene;
  if (img.complete && img.naturalWidth > 0) {
    note(`  scene ${name} in hand`);
    img.dataset.in = "";
    drop();
    return;
  }
  const asked = performance.now();
  img.addEventListener(
    "load",
    () => {
      note(`  scene ${name} came ${Math.round(performance.now() - asked)} ms after its slide`);
      img.dataset.in = "";
      img.addEventListener("transitionend", drop, { once: true });
      // A slide moved away mid-fade may never finish it.
      window.setTimeout(drop, 1000);
    },
    { once: true },
  );
}

/**
 * The stars that come and go over the scene being recited: where on the
 * slide (percent), how far into its turn each starts and how long a turn is
 * (seconds), and its size (px). In the sky only — every scene's top half is
 * sky — out of step with one another, and the larger ones kept to the top
 * and the edges, clear of where the ayah is read.
 */
const TWINKLES: readonly (readonly [x: number, y: number, delay: number, turn: number, size: number])[] = [
  [12, 9, 0, 4.2, 2],
  [31, 21, 1.7, 5.1, 2],
  [54, 6, 0.9, 3.6, 3],
  [22, 37, 2.6, 4.8, 2],
  [68, 30, 3.3, 4.4, 2],
  [88, 14, 1.2, 3.9, 2],
  [43, 44, 2.1, 5.6, 2],
  [6, 24, 3.8, 4.6, 3],
  [76, 8, 2.9, 5.3, 2],
  [94, 33, 0.4, 4.1, 2],
  [38, 12, 4.4, 3.4, 2],
  [61, 19, 1.4, 6.2, 2],
  [16, 48, 3.1, 5.0, 2],
  [83, 42, 2.3, 4.5, 3],
];

/**
 * Writes what the player's own element does after "Continue full surah" on
 * the diagnostics panel, for a minute and a half. On the owner's phone the
 * hand-over had "like a one minute pause", and the mini player showed for
 * half a second after the sheet was closed and went (Nov 2026); in the iOS
 * Simulator the recitation carried on at once and the bar stayed. So what
 * the element was asked and what it answered is read off that phone: every
 * media event with its time since the tap, whether play() was refused and
 * as what, when its clock first moved, and when the passage fell silent.
 */
function watchHandOver(from: number): void {
  const el = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
  const t0 = performance.now();
  const since = () => `+${Math.round(performance.now() - t0)} ms`;
  note(`CONTINUE tapped, from ${from.toFixed(1)}s${el ? `, player rs=${el.readyState} paused=${el.paused}` : ", NO player element"}`);
  if (!el) return;
  const events = ["loadstart", "loadedmetadata", "canplay", "seeking", "seeked", "waiting", "stalled", "play", "playing", "pause", "error", "emptied", "abort"];
  const on = (e: Event) =>
    note(`  player ${e.type} ${since()} t=${el.currentTime.toFixed(1)} rs=${el.readyState}${el.error ? ` ERR ${el.error.code}` : ""}`);
  let moved = false;
  const onTime = () => {
    if (moved || el.paused || el.currentTime < from + 0.1) return;
    moved = true;
    note(`  player SOUND ${since()} t=${el.currentTime.toFixed(1)}`);
  };
  const clips = [...document.querySelectorAll<HTMLAudioElement>("audio[data-clip-audio]")];
  const onClipPause = () => note(`  passage fell silent ${since()}`);
  const play = el.play;
  el.play = function () {
    const asked = play.call(el);
    asked.then(
      () => note(`  player play() accepted ${since()}`),
      (err: unknown) => note(`  player play() REFUSED ${String((err as Error)?.name)} ${since()}`),
    );
    return asked;
  };
  for (const type of events) el.addEventListener(type, on);
  el.addEventListener("timeupdate", onTime);
  for (const c of clips) c.addEventListener("pause", onClipPause);
  window.setTimeout(() => {
    for (const type of events) el.removeEventListener(type, on);
    el.removeEventListener("timeupdate", onTime);
    for (const c of clips) c.removeEventListener("pause", onClipPause);
    el.play = play;
  }, 90_000);
}

/** Seconds as m:ss. */
function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** One ayah large and centred: a first size by length; `fitAyah` makes it fit. */
function oneSize(text: string): string {
  if (text.length <= 70) return "text-[34px] leading-[1.95]";
  if (text.length <= 150) return "text-[29px] leading-[1.95]";
  if (text.length <= 280) return "text-[25px] leading-[1.95]";
  if (text.length <= 480) return "text-[21px] leading-[1.9]";
  return "text-[18px] leading-[1.85]";
}

function Slide({
  clip,
  scene,
  playing,
  paused,
  lit,
  burst,
  hearted,
  following,
  onToggle,
  onHeart,
  onFollow,
  onSave,
  onContinue,
}: {
  clip: FeedClip;
  scene: { scene: Scene; variant: number } | null;
  playing: boolean;
  paused: boolean;
  lit: number;
  burst: number;
  hearted: boolean;
  following: boolean;
  onToggle: () => void;
  onHeart: () => void;
  onFollow: () => void;
  onSave: () => void;
  onContinue: () => void;
}) {
  // Bumped by a tap that hearts: one beat and a ring on that tap only.
  const [heartBeat, setHeartBeat] = useState(0);
  // Same for Follow's tick: popped in on the tap, not on a slide that opens followed.
  const [followTap, setFollowTap] = useState(false);
  const { track } = clip;
  const range = clip.ayahFrom === clip.ayahTo ? `${clip.ayahFrom}` : `${clip.ayahFrom}–${clip.ayahTo}`;
  // Before anything is lit, the passage's first ayah: the screen is never
  // empty over a passage that is about to be recited.
  const shown = Math.max(0, lit);
  const ayah = clip.ayat[shown];
  const hue = hueOf(track.surahNumber);

  // Word by word, as Follow along has it (lib/word-light.ts,
  // lib/word-patch.ts; the owner's pick for Discover, Dec 4 2026, "as long
  // as the word for word is pretty accurate"): a glow behind the word being
  // recited, only in an ayah whose words measured cleanly. Any other ayah is
  // lit whole, as before. Per frame and straight on the DOM, so React never
  // renders the motion; paused, it is placed once.
  const wordsRef = useRef<HTMLSpanElement>(null);
  const patchLayerRef = useRef<HTMLSpanElement>(null);
  // The patch of the ayah on screen and the word it last lit. Kept across
  // runs of the effect below, so a pause or a play neither blinks the glow
  // nor loses which word a glide would come from; a new ayah is a new layer.
  const patchRef = useRef<{ layer: HTMLElement; patch: WordPatch; was: number } | null>(null);
  const wordStarts = lit >= 0 ? ayah?.wordStarts : undefined;
  const wordOrder = ayah?.wordOrder;
  const words = ayah ? ayah.text.split(/\s+/).filter(Boolean) : [];
  // Whether this ayah will be lit word by word, known from the ayah alone
  // and so from the first frame it is drawn. It was known only once the
  // recitation had reached it: a passage arrived with every word white,
  // and a fifth of a second later all but one fell back to grey (220ms in
  // WebKit; the owner, Dec 4 2026: "it starts all white, and then like 0.1
  // seconds later becomes like grayish… it kind of looks weird"). Now it
  // arrives as it will be read: every word sat back, grey. Its first word
  // waited white at first, which still read as a white flash before the
  // glow; the owner, Dec 5 2026: "if you could just start off with the
  // gray, wouldn't that be better?" A word is white only while it is said.
  const willLight =
    !!ayah?.wordStarts &&
    (wordOrder ? wordOrder.every((k) => k < words.length) : words.length === ayah.wordStarts.length);
  const ayahStart = ayah?.startSeconds ?? 0;
  const ayahEnd = ayah?.endSeconds ?? 0;
  useEffect(() => {
    const layer = patchLayerRef.current;
    if (!layer) return;
    if (patchRef.current?.layer !== layer) patchRef.current = { layer, patch: new WordPatch(layer), was: -1 };
    const held = patchRef.current;
    const { patch } = held;
    const spans = Array.from(wordsRef.current?.querySelectorAll<HTMLElement>("[data-word]") ?? []);
    // Start i lights word wordOrder[i]: a reciter going back inside the
    // ayah has more starts than words.
    const wordOf = (i: number) => (wordOrder ? wordOrder[i] : i);
    const fits =
      wordStarts && (wordOrder ? wordOrder.every((k) => k < spans.length) : spans.length === wordStarts.length);
    if (!wordStarts || !fits) {
      patch.hide();
      // Not reached yet: every word waits grey.
      spans.forEach((el) => el.removeAttribute("data-now"));
      held.was = -1;
      return;
    }
    let raf = 0;
    const paint = () => {
      const t = clipTime();
      // A finger on the progress line shows an ayah the recitation isn't
      // in: no word of it is being said.
      const index = t >= ayahStart - 0.2 && t < ayahEnd ? wordIndexAt(wordStarts, t) : -1;
      if (index !== held.was) {
        const word = index < 0 ? -1 : wordOf(index);
        spans.forEach((el, i) => el.toggleAttribute("data-now", i === word));
        if (index < 0) patch.hide();
        // On to the next word as said; anything else is placed, like a seek.
        else patch.show(spans[word], { glide: playing && held.was === index - 1 && wordOf(index - 1) === word - 1 });
        held.was = index;
      }
      if (playing) raf = requestAnimationFrame(paint);
    };
    paint();
    // The ayah arrives sliding four pixels (`meaning-in`) and may be fitted
    // smaller after the font loads: follow the words wherever they settle.
    const settle = () => patch.relayout();
    layer.parentElement?.addEventListener("animationend", settle);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(settle);
    watch?.observe(layer);
    return () => {
      cancelAnimationFrame(raf);
      layer.parentElement?.removeEventListener("animationend", settle);
      watch?.disconnect();
    };
  }, [clip.id, shown, lit, wordStarts, wordOrder, ayahStart, ayahEnd, playing]);

  return (
    <>
      {/* A glow in the surah's own colour, no photograph (the owner left
          the choice to "whichever is more appealing", Nov 2026). A blurred
          reciter photo sat here first: it was only as good as the photo,
          muddy behind half the library, and the face is in the corner
          anyway. Two soft lights over the app's night blue, drawn once and
          still — nothing here repaints while the words change. */}
      {!scene && (
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background: `radial-gradient(120% 70% at 85% 8%, hsl(${hue} 55% 34% / 0.55), transparent 60%), radial-gradient(110% 60% at 5% 78%, hsl(${(hue + 40) % 360} 50% 26% / 0.5), transparent 62%), linear-gradient(180deg, #0b1220 0%, #070b14 100%)`,
          }}
        />
      )}
      {/* The night scene, over the glow it replaces once it has loaded (the
          owner, Dec 4 2026: the feed "looks the same every single time";
          drawn night scenes "look fantastic", alternating, matched to "the
          vibe of what the ayah is giving" — lib/clip-scene.ts). A picture,
          so the pager moves one layer; it drifts, slowly, only while this
          passage is being recited, and the stars over it come and go. */}
      {scene && (
        <div aria-hidden className="scene absolute inset-0 overflow-clip" data-still={playing ? undefined : ""}>
          <div className="scene-drift absolute inset-0">
            {/* The scene itself, small and inline, until its picture is in:
                the glow under a scene was "another background for a sec"
                (the owner, Dec 12 2026) whenever the picture was still on
                its way. Blurred, it reads as the picture coming into focus. */}
            <span
              data-scene-small
              className="absolute -inset-6 bg-cover bg-top blur-lg"
              style={{ backgroundImage: `url(${scenePlaceholder(scene)})` }}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={sceneIn}
              src={sceneUrl(scene)}
              alt=""
              decoding="async"
              draggable={false}
              data-scene={scene.scene}
              // Held by its top: on a shorter slide (Safari's bars) the ground
              // is what is cut, never the sky pushed up under the tabs.
              className="relative h-full w-full object-cover object-top opacity-0 transition-opacity duration-700 data-[in]:opacity-100"
            />
            {/* What moves over the picture. On every slide drawn, held
                still (`data-still`) until it is the one being recited: put
                there only while playing, the mist arrived in a single frame
                whenever sound came back (pnpm test:motion). */}
            {
              <>
                {/* The picture's own box (402 by 874, held by its top), so
                    these sit on what is drawn in it wherever the slide ends. */}
                <div className="absolute inset-x-0 top-0 aspect-[402/874]">
                  {/* Two thin bands of mist above the horizon, crossing
                      opposite ways. */}
                  <span
                    className="scene-mist absolute top-[50%] -left-[30%] h-[9%] w-[160%] bg-[radial-gradient(closest-side,rgb(255_255_255/0.13),transparent)]"
                    style={{ "--t": "24s" } as React.CSSProperties}
                  />
                  <span
                    className="scene-mist absolute top-[57%] -left-[30%] h-[7%] w-[160%] bg-[radial-gradient(closest-side,rgb(255_255_255/0.1),transparent)] [animation-direction:alternate-reverse]"
                    style={{ "--t": "33s" } as React.CSSProperties}
                  />
                  {/* The moon's, crescent's or star's halo, breathing: all
                      three are drawn at the same place, top right
                      (scripts/discover-scenes-draw.js, x 322 y 112-118). */}
                  {/* The glow the picture already has round its moon or
                      star (drawn 140 of 402 wide, all three in the same
                      place, top right: scripts/discover-scenes-draw.js),
                      swelling and easing. Soft from its centre out, with no
                      edge: a ring was tried, and its inner edge drew the
                      crescent's dark side as a disc. */}
                  {SKY_LIGHT.includes(scene.scene) && (
                    <span
                      className={`scene-halo absolute top-[13%] left-[80.1%] -mt-[35%] -ml-[35%] aspect-square w-[70%] rounded-full ${
                        scene.scene === "star"
                          ? "bg-[radial-gradient(closest-side,rgb(225_230_255/0.3),rgb(200_210_255/0.09)_38%,transparent)]"
                          : "bg-[radial-gradient(closest-side,rgb(246_239_217/0.24),rgb(246_239_217/0.08)_40%,transparent)]"
                      }`}
                    />
                  )}
                  {/* …and the full moon's light on the water under it
                      (horizon at 566 of 874). */}
                  {scene.scene === "water" && (
                    <span className="scene-shimmer absolute top-[65.2%] left-[80.1%] -ml-[13%] h-[19%] w-[26%] bg-[radial-gradient(closest-side,rgb(246_239_217/0.42),transparent)]" />
                  )}
                </div>
              </>
            }
          </div>
          {/* The stars, on a layer of their own that goes the other way to
              the picture: sky passing sky is what the eye reads as moving.
              Inside the picture's layer they rode with it, and the whole
              scene read as one still (the owner, Dec 5 2026: "not
              noticeable"). */}
          <div className="scene-stars absolute inset-0">
            {TWINKLES.map(([x, y, delay, turn, size], i) => (
              <span
                key={i}
                className={`scene-twinkle absolute rounded-full bg-white ${size > 2 ? "shadow-[0_0_6px_1px_rgb(255_255_255/0.55)]" : ""}`}
                style={{ left: `${x}%`, top: `${y}%`, width: size, height: size, "--d": `${delay}s`, "--t": `${turn}s` } as React.CSSProperties}
              />
            ))}
          </div>
        </div>
      )}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/55 to-transparent" />

      {/* Everything but the buttons is one target: tap to pause or play,
          twice to like. */}
      {/* Not a button, on purpose. Every button and link in this app dims to
          55% while pressed (globals.css, lib/press.ts), which is right for a
          control and wrong here: the whole passage is the target, so a press
          dimmed the words — "it seems like you're pressing the ayah" (the
          owner, Nov 2026). Pressing this must change nothing but the play
          mark, as pressing a video does. The real button for a screen
          reader is beside it. */}
      <button type="button" onClick={onToggle} className="sr-only">
        {playing ? "Pause" : "Play"}
      </button>
      {/* Taps are read by the pager, off the finger (`onTap` above). */}
      {/* The words' box is centred between "For you" and the reciter's
          row, not pushed up under the tabs. It sat 94px above the slide's
          middle (top 60px, bottom 248px kept), leaving a band of empty sky
          under every short ayah; the owner, Dec 5 2026: "the recitation
          should be a little bit more centralized". Moved down 36px with its
          height kept (290px on an iPhone 15 in Safari), so `fitAyah` sizes
          every ayah as before; the empty slot under it (h-14, where the play
          mark sat until Dec 5 2026) ends at the reciter row's top (153px off
          the bottom). */}
      <div
        data-feed-tap
        className="absolute inset-0 flex flex-col overflow-clip px-5 pt-[calc(env(safe-area-inset-top)+6rem)] pb-[9.75rem] text-left select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]"
      >
        {/* One ayah at a time, as a reel shows one line: the ayah being
            recited, large and centred, with its meaning under it (picked
            over the whole passage with one ayah lit, which the owner saw
            side by side, Nov 2026). The meaning belongs to the words it is
            under, and nothing has to scroll, which is what cut the first
            ayah off twice. Keyed on the ayah so each arrives with the same
            short fade. */}
        <span className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden text-center">
          {ayah && (
            <span
              key={shown}
              ref={fitAyah}
              className="meaning-in relative isolate block w-full"
              data-lit={lit >= 0 ? ayah.ayah : undefined}
            >
              {/* The glow behind the word being recited: two, so one can
                  leave as the other arrives (lib/word-patch.ts). First, and
                  the words `relative` after it, so they are drawn over it;
                  not -z-10, which iOS doesn't draw (see Follow along). */}
              <span ref={patchLayerRef} data-word-patch aria-hidden className="pointer-events-none absolute inset-0 z-0">
                <span className="absolute top-0 left-0 block bg-accent/11 opacity-0 shadow-[0_0_0.45em_0.2em_color-mix(in_oklab,var(--color-accent)_11%,transparent)]" />
                <span className="absolute top-0 left-0 block bg-accent/11 opacity-0 shadow-[0_0_0.45em_0.2em_color-mix(in_oklab,var(--color-accent)_11%,transparent)]" />
              </span>
              <span
                ref={wordsRef}
                dir="rtl"
                lang="ar"
                // With words to light, the rest of the ayah sits back a
                // little and the word being said is full white (the look
                // the owner picked, Dec 4 2026). On at once, off with a
                // fade, as every light here is.
                data-words={willLight ? "" : undefined}
                className={`group/ar relative block font-arabic text-text ${oneSize(ayah.text)}`}
              >
                {words.map((word, i) => (
                    <Fragment key={i}>
                      {i > 0 && " "}
                      <span
                        data-word={i}
                        className="transition-colors duration-300 group-data-[words]/ar:text-text/60 data-[now]:text-text! data-[now]:transition-none"
                      >
                        {word}
                      </span>
                    </Fragment>
                  ))}
                {/* The mark with its number inside, in the app's green, as
                    Follow along has it. One string: as two text nodes the
                    number is drawn beside the mark, not inside it. */}
                <span className="ms-[0.2em] text-accent">{ayahMark(ayah.ayah)}</span>
              </span>
              {ayah.translation && (
                <span
                  lang="en"
                  data-meaning
                  className="relative mx-auto mt-4 block max-w-[34ch] font-meaning text-[16.5px] leading-[1.42] text-text/80 italic"
                >
                  {ayah.translation}
                </span>
              )}
            </span>
          )}
        </span>

        {/* The slot the play mark had under the words (Nov 25 to Dec 5 2026),
            kept empty: the words box was centred and every ayah sized with
            these 56px there (`fitAyah`), and giving them back would move
            both. */}
        <span aria-hidden className="h-14 shrink-0" />

        {/* Paused: the play mark in the middle of the slide, as a reel has
            it. It began there, solid black, and sat on the translation —
            "believing m▶n" (walk of the app, Nov 25 2026) — so it went to a
            slot under the words, which the owner found "at the bottom… in a
            bad spot" (Dec 5 2026) and, shown the middle, top right and above
            the heart side by side, picked the middle. Glass this time, not
            black: the words under it are dimmed, not cut out. */}
        {paused && (
          <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="glyph-in flex h-[76px] w-[76px] items-center justify-center rounded-full bg-white/16 backdrop-blur-[10px]">
              <Play size={32} fill="currentColor" className="ml-1 text-white" />
            </span>
          </span>
        )}

        {burst > 0 && (
          <span key={burst} className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Heart size={110} fill="currentColor" className="heart-pop text-white drop-shadow-lg" />
          </span>
        )}
      </div>

      {/* The column of actions at the right, low, under the thumb: like,
          and save to a playlist. No counts (the owner's pick: with a handful
          of listeners they would read 0 and 1), and no share until there is
          a page a stranger can open. */}
      <div className="absolute right-2 bottom-10 flex w-12 flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => {
            if (!hearted) setHeartBeat((n) => n + 1);
            onHeart();
          }}
          aria-pressed={hearted}
          aria-label={hearted ? "Remove from Favorites" : "Add to Favorites"}
          className="relative flex h-12 w-12 items-center justify-center active:scale-90"
        >
          <span key={heartBeat} className={`flex ${heartBeat ? "success-pulse" : ""}`}>
            <IconSwap
              on={hearted}
              onIcon={<Heart size={30} className="text-accent" fill="currentColor" />}
              offIcon={<Heart size={30} className="text-white" fill="none" />}
            />
          </span>
          {heartBeat > 0 && hearted ? <span key={`ring-${heartBeat}`} className="success-ring m-1.5 text-accent" aria-hidden /> : null}
        </button>
        <button
          type="button"
          onClick={onSave}
          aria-label="Add to playlist"
          className="flex h-12 w-12 items-center justify-center active:scale-90"
        >
          <Bookmark size={29} className="text-white" />
        </button>
      </div>

      {/* Bottom left, as on a reel: who it is with Follow beside the name,
          then which passage, then the way on into the whole recitation. */}
      {/* Clear of the strip along the bottom that the progress line is
          dragged by. */}
      <div className="pointer-events-none absolute right-16 bottom-8 left-4">
        <div className="flex items-center gap-2.5">
          <PrefetchLink
            href={`/reciter/${track.reciterId}`}
            className="pointer-events-auto flex min-h-12 min-w-0 items-center gap-2.5 active:opacity-80"
          >
            <ReciterAvatar
              name={track.reciterName}
              src={track.reciterPhotoUrl}
              className="h-10 w-10 shrink-0 rounded-full ring-2 ring-white/60"
            />
            <span className="truncate text-[15px] font-semibold">{track.reciterName}</span>
          </PrefetchLink>
          {/* A 32px pill inside a 48px target. */}
          <button
            type="button"
            onClick={() => {
              if (!following) setFollowTap(true);
              onFollow();
            }}
            aria-pressed={following}
            className="pointer-events-auto flex h-12 shrink-0 items-center active:scale-95"
          >
            <span
              className={`flex h-8 items-center gap-1 rounded-full border px-3.5 text-[13px] font-semibold ${
                following ? "border-transparent text-white/70" : "border-white/70 text-white"
              }`}
            >
              {following && <Check size={13} strokeWidth={3} className={followTap ? "tick-in" : undefined} />}
              {following ? "Following" : "Follow"}
            </span>
          </button>
        </div>
        {/* Which passage, where a reel has its caption. */}
        <p className="mt-0.5 flex items-baseline gap-2 text-[14px] text-text/85">
          <span className="truncate">
            {track.surahName ?? track.title} · {range} · {clock(clip.endSeconds - clip.startSeconds)}
          </span>
          <SurahArabic number={track.surahNumber} className="text-[17px] text-text/70" />
        </p>
        {/* Who posted it, opening the original where this passage starts
            (components/credit-line.tsx, the owner's pick Dec 11 2026). A
            feed kept from before it was sent has no credit: the line's
            height alone. */}
        <CreditLine
          source={clip.credit ?? null}
          reciterName={track.reciterName}
          usage="credits:discover"
          className="pointer-events-auto text-[13px] text-text/75"
        />
        <button
          type="button"
          onClick={onContinue}
          className="pointer-events-auto mt-1.5 flex min-h-12 max-w-full items-center gap-2 rounded-full bg-white/15 px-4 text-[13px] font-semibold text-text active:scale-95"
        >
          <Play size={14} fill="currentColor" className="shrink-0" />
          <span className="truncate">Continue full surah</span>
        </button>
      </div>
    </>
  );
}

/**
 * Whether a swipe has ever been made on this phone, for the peek (above):
 * once one has, the feed has nothing more to teach.
 */
const SWIPED_KEY = "layl:discover-swiped";

function swipedOnce(): boolean {
  try {
    return localStorage.getItem(SWIPED_KEY) === "1";
  } catch {
    // Unreadable storage could never remember a swipe: no peek, rather than
    // one on every visit.
    return true;
  }
}

function markSwiped(): void {
  try {
    localStorage.setItem(SWIPED_KEY, "1");
  } catch {
    /* nothing to remember it in */
  }
}
