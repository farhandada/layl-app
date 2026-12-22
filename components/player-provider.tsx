"use client";

import { countUsage } from "@/lib/usage-client";
import { NOW_PLAYING_RELEASED, nowPlayingArtwork, nowPlayingHeld } from "@/lib/now-playing";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { levelSteps } from "@/lib/levelled-audio";
import { localDateKey } from "@/lib/local-date";
import { useAccountId, useRole } from "@/components/role-provider";
import { emitStreakEarned, type StreakEarned } from "@/lib/streak-event";
import { juzOpen, juzRest, juzTick } from "@/lib/juz-heard";
import { noteTodaySeconds } from "@/lib/today-listening";
import { shuffledFrom, shuffledLap } from "@/lib/shuffle";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";
import { loopStep, msUntilLoopJump, type AyahLoop } from "@/lib/ayah-loop";
import { sleepStop, type SleepStopStretch } from "@/lib/sleep-stop";
import { gapSkipTarget } from "@/lib/gap-skip";
import {
  BREAK_SKIPPED_EVENT,
  gapTimelineFor,
  hearingBreak,
  skipGapsEnabled,
  type BreakSkipped,
} from "@/lib/gap-skip-state";
import {
  download,
  downloadsKnown,
  downloadsReady,
  isDownloaded,
  playableUrl,
  removeDownload,
} from "@/lib/downloads";
import { emitPlayError, onFavoriteChanged } from "@/lib/streak-event";
import { claimPlaybackSession, noteAudio } from "@/lib/audio-session";
import { directAddress, followForSound } from "@/lib/stuck-resume";
import {
  addToQueue as queueAdd,
  carryQueued,
  clearQueued,
  jumpTo,
  moveWithin,
  pendingQueued,
  removeAt as queueRemoveAt,
  removeTrack,
  settle,
  withoutAdded,
  type QueueEntry,
} from "@/lib/play-queue";

export type RepeatMode = "off" | "all" | "one";

/** Persisted across reloads so a long recitation can be resumed. */
const STORAGE_KEY = "recitations:player";
/** Cap what we persist — a "play all" over the whole library would be huge. */
const MAX_PERSISTED_QUEUE = 300;
const SAVE_INTERVAL_MS = 5000;
/**
 * How often listening position is reported to the server. `currentTime` now
 * updates several times a second (see `FOREGROUND_POLL_MS` below), so this
 * must be throttled hard — the position only needs to be good enough to
 * resume from.
 */
const REPORT_INTERVAL_MS = 15_000;
/** Mirrors MAX_ELAPSED_SECONDS in app/api/plays/route.ts. */
const MAX_ELAPSED_SECONDS = 30;

type PersistedState = {
  /**
   * Whose queue this is. A browser signed in as someone else without signing
   * out — opening a tester's invite link on the owner's phone, or the dev
   * switch — restored the last person's queue and then reported its position
   * as the new person's: a tester got a resume point 121s into a recitation
   * they had never played. Missing on state saved before accounts, which was
   * the owner's.
   */
  account?: string;
  queue: QueueEntry[];
  index: number;
  position: number;
  repeat: RepeatMode;
  shuffle: boolean;
  origin?: PlayOrigin | null;
};

/**
 * Where a recitation was started, when that is not what the queue says. A
 * surah page plays the one recitation and then its reciter's following
 * surahs, so the queue reads as one reciter's and the player said "Playing
 * from reciter" over a play started from Al-Mulk's page (found walking the
 * app as a tester, Nov 2026). Spotify names where you pressed play; this is
 * that, for the recitation it was pressed on only — once the queue moves on
 * to the reciter's next surah, "Playing from reciter" is the true answer.
 */
export type PlayOrigin = { trackId: string; kind: "surah"; name: string };

type PlayerContextValue = {
  queue: QueueEntry[];
  index: number;
  current: PlayerTrack | null;
  isPlaying: boolean;
  /**
   * Asked to play, not yet sounding: loading a recitation or refilling its
   * buffer. The play button draws a ring for it (Doherty, Dec 1 2026): a tap
   * on 5G could sit silent for seconds with nothing on screen saying why.
   */
  buffering: boolean;
  currentTime: number;
  duration: number;
  repeat: RepeatMode;
  shuffle: boolean;
  /** Epoch ms when playback should stop, or null. */
  sleepEndsAt: number | null;
  /**
   * Stop when this recitation in the queue finishes, rather than at a time
   * (the Timer sheet's "Stop after" rows, components/stop-after-sheet.tsx).
   */
  sleepAfterId: string | null;
  /** The minutes the running timer was set for, to show which was picked. */
  sleepMinutes: number | null;
  /** `startAtSeconds` resumes partway in — used by "Continue listening". */
  playQueue: (
    tracks: PlayerTrack[],
    startIndex?: number,
    startAtSeconds?: number,
  ) => void;
  playTrack: (track: PlayerTrack, queue?: PlayerTrack[]) => void;
  /** Where the current play was started; see PlayOrigin. */
  origin: PlayOrigin | null;
  /**
   * Names where a play was started. Call it in the same tap, after the play:
   * every playQueue clears it, so a later play from anywhere else can't
   * inherit the surah.
   */
  setOrigin: (origin: PlayOrigin) => void;
  /** Turns shuffle on and starts the list from a random track. */
  shuffleQueue: (tracks: PlayerTrack[]) => void;
  /**
   * Call synchronously inside a tap that will start playback only after
   * something async (a fetch). See the definition for why.
   */
  primePlayback: () => void;
  playAt: (index: number) => void;
  toggle: () => void;
  /** Stops the sound and nothing else. Never starts it, which a toggle can. */
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  stop: () => void;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
  /** Minutes from now, or null to cancel. */
  setSleepTimer: (minutes: number | null) => void;
  /** Stop after this recitation finishes, or null to cancel. */
  setSleepAfter: (trackId: string | null) => void;
  /** Drops a track from the queue (e.g. after it's deleted). */
  removeFromQueue: (trackId: string) => void;
  /**
   * Queues `tracks` after a queue that is still exactly the one track
   * `trackId`, and does nothing otherwise — for what follows a recitation
   * resumed from Home, which arrives a moment after the tap has already
   * started it, by which time the listener may have played something else.
   */
  continueAfter: (trackId: string, tracks: PlayerTrack[]) => void;
  /**
   * Spotify's "Add to queue": plays after the current recitation and after
   * anything added before it, and survives starting something else. Starts it
   * outright when nothing is loaded. See lib/play-queue.ts.
   */
  addToQueue: (track: PlayerTrack) => void;
  /** Takes out one place in the queue, from the queue screen's swipe. */
  /** `expectedId` refuses the removal if that place now holds something else. */
  removeQueueAt: (position: number, expectedId?: string) => void;
  /** Drag to reorder, within Next in queue or within Next from. */
  moveInQueue: (from: number, to: number) => void;
  /** Empties Next in queue and nothing else. */
  clearAddedToQueue: () => void;
  /** The ayah being repeated, if it belongs to what's playing. */
  ayahLoop: AyahLoop | null;
  /** Starts, moves or (with null) stops repeating an ayah. */
  setAyahLoop: (loop: AyahLoop | null) => void;
  /** Replaces the queue's copies of a track after it was edited. */
  /**
   * Re-reads a track after an edit. Given the address it had before, a saved
   * download of that render is swapped for the new one — see the definition.
   */
  refreshTrack: (trackId: string, previousAudioUrl?: string) => void;
  /**
   * The position this session last reported for a recitation, if any. Newer
   * than a page's server-rendered resumePositionSeconds whenever it exists.
   */
  lastPositionOf: (trackId: string) => number | undefined;
  /**
   * The element's position right now, unthrottled. `currentTime` above is
   * refreshed every FOREGROUND_POLL_MS so the whole tree doesn't re-render
   * each frame; anything that must change on the beat itself (the
   * follow-along highlight) reads this from its own animation frame.
   */
  readTime: () => number;
  /**
   * Seconds played since the last listening report, not yet in the server's
   * total for today; 0 when paused. What the streak and a circle's board add
   * on top of that total to count along live (components/use-live-today.ts).
   */
  unreportedSeconds: () => number;
};

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used inside <PlayerProvider>");
  return ctx;
}

export default function PlayerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const role = useRole();
  const accountId = useAccountId();
  // Read by `report`, which is memoised once; the account is fixed for the
  // life of the page anyway (see the restore below).
  const accountIdRef = useRef(accountId);
  const roleRef = useRef(role);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);
  const [index, setIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [shuffle, setShuffle] = useState(false);
  const [origin, setOriginState] = useState<PlayOrigin | null>(null);
  /**
   * The order the queue was built in, kept only while shuffle is on so it can
   * be put back. Null while shuffle is off — and also right after a reload,
   * since only the shuffle *flag* is persisted, not a second copy of the queue.
   * Switching shuffle off then just leaves the shuffled order standing.
   */
  const [unshuffled, setUnshuffled] = useState<QueueEntry[] | null>(null);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  // Mirrored for applyLoop, which the frame loop and timers hold on to.
  const sleepEndsAtRef = useRef<number | null>(null);
  useEffect(() => {
    sleepEndsAtRef.current = sleepEndsAt;
  }, [sleepEndsAt]);
  const [sleepAfterId, setSleepAfterId] = useState<string | null>(null);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  // Where what's playing may stop, fetched only while a sleep timer is set
  // (lib/sleep-stop.ts). A ref: the audio listeners read it, nothing renders
  // from it.
  const sleepStopsRef = useRef<{ trackId: string; stops: SleepStopStretch[] } | null>(null);
  const sleepStopTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Repeat-ayah, mirrored in a ref so the audio listeners read it without
  // being re-registered on every change of count. See lib/ayah-loop.ts.
  const [ayahLoopState, setAyahLoopState] = useState<AyahLoop | null>(null);
  const ayahLoopRef = useRef<AyahLoop | null>(null);
  const setAyahLoop = useCallback((loop: AyahLoop | null) => {
    ayahLoopRef.current = loop;
    setAyahLoopState(loop);
  }, []);

  // Whether the *next* src load should auto-play. Set only by user gestures,
  // so restoring a session on page load never trips iOS's autoplay blocker.
  const autoPlayRef = useRef(false);
  // Position to apply once the restored track reports its metadata.
  const pendingSeekRef = useRef<number | null>(null);
  /** Stands down the follow on the last lock-screen Play (lib/stuck-resume.ts). */
  const lockPlayStopRef = useRef<(() => void) | null>(null);
  const hydratedRef = useRef(false);
  // Read inside audio event handlers, which don't re-bind when the track changes.
  const currentIdRef = useRef<string | null>(null);

  // The repeat's one check (lib/ayah-loop.ts), run from timeupdate, from a
  // timer set for the jump, and every frame while the screen is on — any of
  // them may land it, and whichever does first moves the count, since it
  // reads the position back from the element.
  /** The break a repeat last said it skipped, by where it lands. */
  const toldBreakRef = useRef<number | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const applyLoop = useCallback(() => {
    const audio = audioRef.current;
    const loop = ayahLoopRef.current;
    if (!audio || !loop || loop.trackId !== currentIdRef.current) return;
    // The sleep timer's time is up: the pass under way is the last
    // (lib/ayah-loop.ts says why the repeat stops itself).
    const ends = sleepEndsAtRef.current;
    const step = loopStep(loop, audio.currentTime, ends !== null && Date.now() >= ends);
    if (step.action === "stop") {
      audio.pause();
      ayahLoopRef.current = null;
      setAyahLoopState(null);
      sleepEndsAtRef.current = null;
      setSleepEndsAt(null);
    } else if (step.action === "rewind") {
      audio.currentTime = loop.start;
      setCurrentTime(loop.start);
      ayahLoopRef.current = step.loop;
      setAyahLoopState(step.loop);
    } else if (step.action === "done") {
      ayahLoopRef.current = null;
      setAyahLoopState(null);
    }
  }, []);
  // Every frame while a repeat plays and the screen is on: 16ms against the
  // 60ms margin. Frames stop with the phone locked, which is what the timer
  // set from timeupdate is for.
  const looping = ayahLoopState !== null && isPlaying;
  useEffect(() => {
    if (!looping) return;
    let raf = 0;
    const tick = () => {
      applyLoop();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(loopTimerRef.current);
    };
  }, [looping, applyLoop]);
  /** The recitation the element was last loaded with — see the load effect. */
  const loadedTrackRef = useRef<string | null>(null);
  // The track we've already counted a play for, so re-renders don't double-count.
  const countedStartRef = useRef<string | null>(null);
  /** The element has played since this page loaded: iOS lets it play freely. */
  const unlockedRef = useRef(false);
  /** A primePlayback is in flight; its play and pause events aren't real. */
  const primingRef = useRef(false);
  // Wall-clock time of the last report, for the elapsedSeconds sent alongside
  // it — every report (play, pause, interval tick, pagehide) resets this, so
  // time spent paused is never counted as listened.
  const lastReportAtRef = useRef<number | null>(null);
  /**
   * Paused, with that pause already reported. Resuming sent no report, so the
   * clock above kept the pause's time and the next report counted the whole
   * pause as listening (up to its 30s cap); a pagehide while paused did the
   * same. Each pause added up to 15s to the day's goal.
   */
  const pausedSinceReportRef = useRef(false);
  /**
   * Seconds sent in a report whose answer hasn't come back. They left the
   * unreported span when it was sent and reach today's total only with the
   * answer, so without this the streak line stepped back a minute for the
   * round trip whenever a report crossed one ("27 min" → "28" → "27" → "28").
   */
  const inFlightSecondsRef = useRef(0);
  /** Load errors since something last played — see onError. */
  const failedInARowRef = useRef(0);
  /** Where this session last heard each recitation — see lastPositionOf. */
  const positionsRef = useRef(new Map<string, number>());
  const current = queue[index] ?? null;

  // Several removals can come in one go (deleting a reciter removes each of
  // their tracks), so each must see the queue the last one left, not the one
  // from this render — otherwise only the last removal counted.
  const latestQueueRef = useRef({ queue, index });
  // Updated after each render rather than during it.
  useEffect(() => {
    latestQueueRef.current = { queue, index };
  }, [queue, index]);

  useEffect(() => {
    currentIdRef.current = current?.id ?? null;
  }, [current]);

  /**
   * Levelling is in the bytes now (lib/levelled-audio.ts), not the element:
   * iOS ignores `HTMLMediaElement.volume`, so setting it levelled nothing on
   * the phone and would only double the gain everywhere else.
   */

  /**
   * Fire-and-forget listening telemetry. Failures are swallowed: recommendation
   * data is never worth interrupting playback for. `keepalive` lets a report
   * issued as the page closes still reach the server.
   *
   * Also feeds the streak/weekly stats on the home page: elapsedSeconds is
   * real time since the previous report, not audio position, so seeking
   * within a track doesn't affect it and a "start" resets the clock without
   * counting anything yet.
   */
  const report = useCallback(
    (
      trackId: string | null,
      event: "start" | "progress" | "ended",
      positionSeconds?: number,
    ) => {
      if (!trackId) return;

      if (event === "progress" && positionSeconds !== undefined) {
        positionsRef.current.set(trackId, Math.round(positionSeconds));
      } else if (event === "ended") {
        positionsRef.current.set(trackId, 0);
      }

      const now = Date.now();
      const elapsedSeconds =
        event === "start" || lastReportAtRef.current === null || pausedSinceReportRef.current
          ? undefined
          : Math.min(
              Math.max((now - lastReportAtRef.current) / 1000, 0),
              MAX_ELAPSED_SECONDS,
            );
      lastReportAtRef.current = now;

      // Seeded tracks are stored with duration 0; send what the browser read
      // off the file so the server can fill it in.
      const measured = audioRef.current?.duration;
      const durationSeconds =
        typeof measured === "number" && Number.isFinite(measured) && measured > 0
          ? measured
          : undefined;

      const inFlight = elapsedSeconds ?? 0;
      inFlightSecondsRef.current += inFlight;
      const landed = () => {
        inFlightSecondsRef.current = Math.max(0, inFlightSecondsRef.current - inFlight);
      };
      fetch("/api/plays", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackId,
          event,
          positionSeconds,
          durationSeconds,
          elapsedSeconds,
          localDate: localDateKey(),
          // Which account this page was opened as, so a report sent after
          // the sign-in changed under it isn't credited to the new one
          // (app/api/plays).
          accountId: accountIdRef.current,
        }),
        keepalive: true,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { streakEarned?: StreakEarned; todaySeconds?: number; date?: string; juz?: { surah: number; last: number; juz: number[] } } | null) => {
          if (data && event === "start") juzOpen(accountIdRef.current, trackId, data.juz);
          // The server raises this on exactly the one report that takes the
          // day past the threshold. A report sent from `pagehide` may never
          // settle, so a streak earned as the app closes goes unannounced —
          // the figure in the header still catches up on the next load.
          if (data?.streakEarned) emitStreakEarned(data.streakEarned);
          // Before the new total is announced, so the two are never counted
          // together.
          landed();
          noteTodaySeconds(data?.date, data?.todaySeconds);
        })
        .catch(landed);
    },
    [],
  );

  // ---- the phone's audio session ----------------------------------------
  // Playback, so another app's sound pauses a recitation (lib/audio-session.ts).
  useEffect(() => claimPlaybackSession(), []);

  // ---- restore the previous session ------------------------------------
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;

      const saved = JSON.parse(raw) as Partial<PersistedState>;
      if ((saved.account ?? "owner") !== accountId) {
        window.localStorage.removeItem(STORAGE_KEY);
        return;
      }
      if (!Array.isArray(saved.queue) || saved.queue.length === 0) return;

      autoPlayRef.current = false;
      pendingSeekRef.current = typeof saved.position === "number" ? saved.position : 0;

      setQueue(saved.queue);
      setIndex(
        typeof saved.index === "number"
          ? Math.min(Math.max(saved.index, 0), saved.queue.length - 1)
          : 0,
      );
      if (saved.repeat === "all" || saved.repeat === "one" || saved.repeat === "off") {
        setRepeat(saved.repeat);
      }
      if (typeof saved.shuffle === "boolean") setShuffle(saved.shuffle);
      if (saved.origin?.kind === "surah" && typeof saved.origin.trackId === "string") {
        setOriginState(saved.origin);
      }

      // Correct the snapshot behind the first paint: a title (or reciter,
      // photo, ayah range...) edited after this queue was saved would
      // otherwise sit there stale forever, since restore only ever reads
      // localStorage. Same bargain as lib/recent-searches.ts — paint what we
      // held, catch up after. A track missing from the response (deleted or
      // unpublished since) is left as its stale entry rather than dropped, so
      // the index saved above still points at the right position.
      const ids = saved.queue.map((t) => t.id);
      fetch(`/api/tracks/refresh?ids=${ids.map(encodeURIComponent).join(",")}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { tracks?: PlayerTrack[] } | null) => {
          if (!data?.tracks?.length) return;
          const fresh = new Map(data.tracks.map((t) => [t.id, t]));
          // The fresh copy carries the track, not its place: whether it was
          // added with Add to queue is the queue's, and replacing the entry
          // whole dropped it — a recitation queued before a reload came back
          // under Next from instead of Next in queue.
          setQueue((q) =>
            q.map((t) => {
              const f = fresh.get(t.id);
              return f
                ? { ...f, ...(t.queued ? { queued: true } : {}), ...(t.added ? { added: true } : {}) }
                : t;
            }),
          );
          // A tester keeps nothing the server didn't hand back for them — a
          // draft (the queue this phone kept for someone else) or anything
          // since deleted. The owner keeps stale entries so the saved index
          // stays right; a tester's index is moved with each removal.
          if (roleRef.current === "listener") {
            let r = latestQueueRef.current;
            for (const id of ids) if (!fresh.has(id)) r = removeTrack(r.queue, r.index, id);
            if (r.queue !== latestQueueRef.current.queue) {
              latestQueueRef.current = r;
              setQueue(r.queue);
              setIndex(r.index);
            }
          }
        })
        .catch(() => {
          // Offline, or the fetch lost a race with navigation. The stale
          // snapshot stands — it was good enough to resume from a moment ago.
        });
    } catch {
      // Corrupt or unavailable storage is not worth surfacing.
    }
    // Runs once (hydratedRef); accountId is fixed for the life of the page.
  }, [accountId]);

  // ---- persist -----------------------------------------------------------
  const save = useCallback(() => {
    if (!hydratedRef.current) return;

    try {
      if (queue.length === 0) {
        window.localStorage.removeItem(STORAGE_KEY);
        return;
      }

      const windowStart = Math.max(
        0,
        Math.min(index - 50, queue.length - MAX_PERSISTED_QUEUE),
      );
      const state: PersistedState = {
        account: accountId,
        // A window around what's playing, not the first 300: past the 300th
        // recitation of a library shuffle, a cold open restored the 300th
        // with the playing one's position.
        queue: queue.slice(windowStart, windowStart + MAX_PERSISTED_QUEUE),
        index: index - windowStart,
        // Until the restored position has been applied (on loadedmetadata),
        // the element reads 0 — saving that wiped the resume point on every
        // open that didn't press play.
        position: pendingSeekRef.current ?? audioRef.current?.currentTime ?? 0,
        repeat,
        shuffle,
        origin,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Quota errors are survivable — resume is a convenience, not a guarantee.
    }
  }, [queue, index, repeat, shuffle, origin, accountId]);

  // Save on meaningful changes, on a timer while playing, and before unload.
  useEffect(() => {
    save();
  }, [save, isPlaying]);

  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(save, SAVE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [isPlaying, save]);

  useEffect(() => {
    const handler = () => save();
    window.addEventListener("pagehide", handler);
    return () => window.removeEventListener("pagehide", handler);
  }, [save]);

  // ---- load the current track ------------------------------------------
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    // The queue emptying under us is not the same as nothing having been played
    // yet. Deleting the last track from the now-playing menu takes both the
    // sheet and the bar off screen — each unmounts on `!current` — while the
    // element carries on with what it had already buffered, so the recitation
    // kept going with nothing left on screen to stop it. Pausing is enough:
    // `isPlaying` follows from the element's own pause event below.
    if (!current) {
      audio.pause();
      return;
    }

    // Keyed on the recitation, not the address: the address changes when a
    // download finishes (playableUrl), and reloading then would restart the
    // recitation that is playing. The saved copy is picked up next time.
    const track = current;
    // A repeat belongs to the recitation it was set on. Kept, it re-armed
    // when that recitation came round again — Next, then Previous, and the
    // ayah repeated forever without being asked this time. The state is
    // cleared from a callback: a setState in this effect's body is the
    // lint error the codebase holds to.
    if (ayahLoopRef.current && ayahLoopRef.current.trackId !== track.id) {
      ayahLoopRef.current = null;
      void Promise.resolve().then(() => setAyahLoopState(null));
    }
    const load = () => {
      if (loadedTrackRef.current !== track.audioUrl) {
        loadedTrackRef.current = track.audioUrl;
        audio.src = new URL(playableUrl(track.audioUrl, levelSteps(track)), window.location.origin).href;
        audio.load();
        setCurrentTime(pendingSeekRef.current ?? 0);
        setDuration(track.durationSeconds || 0);
      }
      if (autoPlayRef.current) {
        audio.play().catch(() => setIsPlaying(false));
      }
    };
    // Only the very first load waits, for the list of saved recitations
    // (a few milliseconds), so a cold open offline finds the saved copy.
    if (downloadsKnown()) load();
    else
      void downloadsReady().then(() => {
        if (currentIdRef.current === track.id) load();
      });
  }, [current]);

  /**
   * Plays what is loaded, asking for it again first if it had failed. An
   * element whose file couldn't be fetched refuses every play() after, so
   * once the signal was back Play still did nothing until the app was
   * reopened (Dec 22 2026). The address is read afresh: it may have been
   * downloaded since.
   */
  const playLoaded = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const track = latestQueueRef.current.queue[latestQueueRef.current.index];
    if (audio.error && track) {
      loadedTrackRef.current = track.audioUrl;
      audio.src = new URL(playableUrl(track.audioUrl, levelSteps(track)), window.location.origin).href;
      audio.load();
    }
    audio.play().catch(() => setIsPlaying(false));
  }, []);

  /**
   * Starts a recitation on the element in the calling task, ahead of the
   * render that will make it current (see onEnded for why: a locked iPhone
   * may freeze the page before that render). The load effect then finds it
   * already loaded and leaves it be. Not before the list of downloads is
   * known, since the address depends on it.
   */
  const startNow = useCallback((track: PlayerTrack | undefined) => {
    const audio = audioRef.current;
    if (!audio || !track || !downloadsKnown() || loadedTrackRef.current === track.audioUrl) return;
    loadedTrackRef.current = track.audioUrl;
    pendingSeekRef.current = null;
    // The element's own events name the recitation from this ref, and its
    // `play` comes before the render that would move it on: still the last
    // one's, it read as already counted, so a recitation reached by itself
    // was never counted, nor could it tick a juz (Dec 22 2026,
    // `pnpm test:player-queue`).
    currentIdRef.current = track.id;
    audio.src = new URL(playableUrl(track.audioUrl, levelSteps(track)), window.location.origin).href;
    audio.load();
    setCurrentTime(0);
    setDuration(track.durationSeconds || 0);
    audio.play().catch(() => setIsPlaying(false));
  }, []);

  /**
   * The sleep timer, once its time is up: stops in the measured quiet after
   * the section under way, never mid-ayah (lib/sleep-stop.ts). Run every second and on each
   * timeupdate; a timer set for the exact moment when it is near, since
   * Safari's timeupdate (a quarter second, slower locked) is too coarse to
   * land in a half-second pause on its own.
   */
  const checkSleep = useCallback(() => {
    /** True when it stopped playback. */
    const run = (): boolean => {
      const audio = audioRef.current;
      if (!audio || sleepEndsAt === null || Date.now() < sleepEndsAt) return false;
      clearTimeout(sleepStopTimerRef.current);
      // Paused by hand while it waited, or by this a moment ago (a pause
      // fires its own timeupdate before the state catches up): the timer
      // ends. True, so that timeupdate doesn't go on to Skip breaks and
      // move a stopped recitation past the pause it stopped in — it did,
      // to the next ayah's start, until the phone check caught it.
      if (audio.paused) {
        setSleepEndsAt(null);
        return true;
      }
      const id = currentIdRef.current;
      // A repeat ends itself, at the jump (applyLoop): a passage can hold a
      // section's end inside it, and stopping there left it half said.
      if (ayahLoopRef.current && ayahLoopRef.current.trackId === id) return false;
      const known = sleepStopsRef.current;
      const stop = sleepStop(known && known.trackId === id ? known.stops : null, audio.currentTime);
      // Nothing it can stop on safely before then: the element's own
      // `ended` stops it.
      if (stop.kind === "end") return false;
      if (stop.kind === "at") {
        const ms = ((stop.seconds - audio.currentTime) / (audio.playbackRate || 1)) * 1000;
        if (ms > 0) {
          if (ms < 1500) sleepStopTimerRef.current = setTimeout(run, ms);
          return false;
        }
      }
      audio.pause();
      setSleepEndsAt(null);
      return true;
    };
    return run();
  }, [sleepEndsAt]);

  // ---- advance / repeat --------------------------------------------------
  const advance = useCallback(() => {
    const audio = audioRef.current;

    if (repeat === "one") {
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch(() => setIsPlaying(false));
      }
      return;
    }

    if (index + 1 < queue.length) {
      // A place still waiting to be applied was this recitation's: one that
      // couldn't load left it for the next, which began partway in.
      pendingSeekRef.current = null;
      autoPlayRef.current = true;
      setQueue((q) => settle(q, index + 1));
      setIndex(index + 1);
      return;
    }

    if (repeat === "all" && queue.length > 0) {
      autoPlayRef.current = true;
      // A fresh permutation each lap, so repeat-all under shuffle doesn't
      // settle into replaying one running order forever — and without what
      // was added to the queue, which was asked for once.
      const again = withoutAdded(queue);
      const base = again.length > 0 ? again : queue;
      // One recitation round again: the queue and index don't change, so
      // nothing would reload it — it just stopped. Start it over by hand.
      if (base.length === 1 && index === 0 && base[0].id === queue[0]?.id) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          audio.play().catch(() => setIsPlaying(false));
        }
        return;
      }
      const lap = shuffle ? shuffledLap(base, queue[index]) : base;
      pendingSeekRef.current = null;
      // Here, not in the render to come, for the locked phone (see onEnded).
      startNow(lap[0]);
      setQueue(lap);
      setIndex(0);
      return;
    }

    autoPlayRef.current = false;
    setIsPlaying(false);
  }, [repeat, queue, index, shuffle, startNow]);

  // ---- audio element events --------------------------------------------
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    // What of a taken juz is being heard (lib/juz-heard.ts). A jump of any
    // kind, by a finger, Skip breaks or a repeat, starts a new stretch.
    const juzNow = () => {
      if (!audio.paused && !audio.seeking && !primingRef.current) juzTick(currentIdRef.current, audio.currentTime);
    };
    const onSeeking = () => juzRest(currentIdRef.current);

    const onTime = () => {
      setCurrentTime(audio.currentTime);
      juzNow();

      applyLoop();
      // Safari's timeupdate comes about every quarter second, too coarse for
      // the repeat's margin: when the jump is near, set a timer for the exact
      // moment. The frame loop below covers it while the screen is on; this
      // is what can still land it with the phone locked.
      const loop = ayahLoopRef.current;
      clearTimeout(loopTimerRef.current);
      if (loop && loop.trackId === currentIdRef.current && !audio.paused) {
        const ms = msUntilLoopJump(loop, audio.currentTime, audio.playbackRate);
        if (ms < 400) loopTimerRef.current = setTimeout(applyLoop, ms);
      }

      // The sleep timer, checked here as well as on a timer: background tabs
      // throttle intervals, but timeupdate keeps firing while audio actually
      // plays. Before Skip breaks, so a timer that has run out stops in the
      // pause after an ayah rather than being jumped past it.
      if (checkSleep()) return;

      // Skip breaks (lib/gap-skip.ts): over a rakah break, by the measured
      // ayah timeline. Here, in timeupdate, for the reason the sleep
      // timer below is — it keeps firing with the phone locked. In a repeat
      // only a break inside its passage is skipped: ayat either side of a
      // rakah break played the whole of it on every pass.
      // Nor is a break someone tapped to hear.
      if (
        skipGapsEnabled() &&
        !hearingBreak(currentIdRef.current, audio.currentTime)
      ) {
        const gaps = gapTimelineFor(currentIdRef.current);
        const from = audio.currentTime;
        const to = gaps ? gapSkipTarget(gaps.ayat, gaps.breaks, from) : null;
        const held = ayahLoopRef.current;
        if (to !== null && (!held || (from >= held.start && to < held.end))) {
          // A silence that runs to the end of the file: land just short of
          // the end and let the element's own `ended` move the queue on, as
          // it always does. Sought to the end itself, nothing says it ended.
          const at =
            Number.isFinite(audio.duration) && to >= audio.duration - 0.1
              ? Math.max(from, audio.duration - 0.1)
              : to;
          audio.currentTime = at;
          setCurrentTime(at);
          // Said the first time round, not on every pass of a repeat.
          if (!held || toldBreakRef.current !== to) {
            window.dispatchEvent(
              new CustomEvent<BreakSkipped>(BREAK_SKIPPED_EVENT, { detail: { seconds: at - from } }),
            );
          }
          toldBreakRef.current = held ? to : null;
        }
      }

    };

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration)) setDuration(audio.duration);

      // Apply a restored position now that seeking is possible.
      const pending = pendingSeekRef.current;
      if (pending !== null) {
        pendingSeekRef.current = null;
        if (pending > 0 && pending < audio.duration) {
          audio.currentTime = pending;
          setCurrentTime(pending);
        }
      }
    };

    const onDuration = () => {
      if (Number.isFinite(audio.duration)) setDuration(audio.duration);
    };

    const onPlay = () => {
      if (primingRef.current) return;
      unlockedRef.current = true;
      failedInARowRef.current = 0;
      // Listening starts again now, not at the pause.
      pausedSinceReportRef.current = false;
      lastReportAtRef.current = Date.now();
      setIsPlaying(true);
      juzNow();
      // HAVE_FUTURE_DATA (3) or more: it will sound now, no ring.
      setBuffering(audio.readyState < 3);
      // Count a play once per track load, not on every resume from pause.
      const id = currentIdRef.current;
      if (id && countedStartRef.current !== id) {
        countedStartRef.current = id;
        report(id, "start");
      }
    };

    const onPause = () => {
      // The priming's own pause ends the priming. Clearing it only when the
      // play() promise settled was too late with media already buffered: the
      // spec settles that promise first, and this pause then ran as a real one.
      if (primingRef.current) {
        primingRef.current = false;
        return;
      }
      setIsPlaying(false);
      setBuffering(false);
      // Its last moments: this is also the pause a recitation ends with.
      if (!audio.seeking) juzTick(currentIdRef.current, audio.currentTime);
      juzRest(currentIdRef.current);
      report(currentIdRef.current, "progress", audio.currentTime);
      pausedSinceReportRef.current = true;
    };

    const onEnded = () => {
      // To the very end: with the phone locked the last event can be a second
      // short of it, which is most of a short ayah.
      juzTick(currentIdRef.current, Number.isFinite(audio.duration) ? audio.duration : audio.currentTime);
      juzRest(currentIdRef.current);
      report(currentIdRef.current, "ended");

      // "Stop after" this one: it has just finished, so nothing starts.
      if (sleepAfterId !== null && currentIdRef.current === sleepAfterId) {
        setSleepAfterId(null);
        setIsPlaying(false);
        return;
      }
      // A timer that ran out while the recitation finished its last ayat
      // (sleepStop's "end"): this is where it stops, not the next one.
      if (sleepEndsAt !== null && Date.now() >= sleepEndsAt) {
        clearTimeout(sleepStopTimerRef.current);
        setSleepEndsAt(null);
        setIsPlaying(false);
        return;
      }
      // The next recitation is started here, inside the element's own
      // `ended`, not by the render that advance() asks for. With the phone
      // locked, iOS keeps a page running only while it is making sound: the
      // moment this recitation ends the page may be frozen, and a render
      // scheduled for later (then the load effect after it) never ran — the
      // owner, Nov 27 2026: "I make my phone sleep and it's not going to the
      // next one". The Simulator does not freeze it, so there it always
      // moved on (three in a row, locked). Setting the source and calling
      // play() in this same task keeps the audio going without a gap for
      // iOS to stop at; the load effect then finds it already loaded.
      if (repeat !== "one" && index + 1 < queue.length) startNow(queue[index + 1]);
      advance();
    };

    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("seeking", onSeeking);
    audio.addEventListener("seeked", juzNow);
    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("durationchange", onDuration);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    // A recitation that can't load (deleted, offline without a download,
    // the host down) used to fail in silence. Say so, and move on.
    const onError = () => {
      if (!audio.src || audio.src === window.location.href) return;
      countUsage("error:audio");
      setIsPlaying(false);
      // Not loaded after all: coming back to it must fetch it again.
      loadedTrackRef.current = null;
      // Where it had got to, for playLoaded; advance() below drops it.
      if (audio.currentTime > 0) pendingSeekRef.current = audio.currentTime;
      // No signal is not a broken recording. Moving on used to run through
      // the whole queue (or round it forever under Repeat all) on a train,
      // one toast per track, and lose the listener's place. Stay put.
      const offline =
        (typeof navigator !== "undefined" && navigator.onLine === false) ||
        audio.error?.code === MediaError.MEDIA_ERR_NETWORK;
      if (offline) {
        emitPlayError(currentIdRef.current, "offline");
        return;
      }
      // A run of failures is the host, not the recording: stop after two.
      failedInARowRef.current += 1;
      if (failedInARowRef.current > 2 || repeat === "one") {
        emitPlayError(currentIdRef.current, "stopped");
        return;
      }
      emitPlayError(currentIdRef.current, "skipped");
      advance();
    };
    audio.addEventListener("error", onError);
    // Sounding, or waiting to: what the ring follows. "waiting" only counts
    // while it plays; "playing" is the first frame heard.
    const onWaiting = () => {
      if (!audio.paused && !primingRef.current) setBuffering(true);
    };
    const onSounding = () => setBuffering(false);
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("playing", onSounding);
    audio.addEventListener("error", onSounding);
    audio.addEventListener("ended", onSounding);

    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("seeking", onSeeking);
      audio.removeEventListener("seeked", juzNow);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("durationchange", onDuration);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("playing", onSounding);
      audio.removeEventListener("error", onSounding);
      audio.removeEventListener("ended", onSounding);
      audio.removeEventListener("error", onError);
    };
  }, [advance, sleepAfterId, sleepEndsAt, checkSleep, report, repeat, applyLoop, queue, index, startNow]);

  /**
   * How often `currentTime` is refreshed while playing and the tab is in the
   * foreground. Chosen far below what the eye needs for a highlight that moves
   * every second or two, but far above what `timeupdate` actually delivers on
   * iOS: once `setPositionState` below is in use, WebKit throttles it to
   * roughly once a second, in step with the lock-screen scrubber. That's fine
   * for the scrub bar but reads as lag on a short surah like Al-Qari'ah, whose
   * ayat are themselves only a second or two — and the wrong ayah lighting up
   * on tap in `FollowAlong` traced back to the same stale `currentTime`, not to
   * the tap handler.
   */
  const FOREGROUND_POLL_MS = 150;

  // Smooths `currentTime` while the tab can actually run rAF. `timeupdate`
  // above stays wired up too — it's what keeps position (and the sleep timer
  // check) moving when the tab is backgrounded and rAF is paused.
  useEffect(() => {
    if (!isPlaying) return;
    const audio = audioRef.current;
    if (!audio) return;

    let raf: number;
    let last = 0;
    const tick = (now: number) => {
      if (now - last >= FOREGROUND_POLL_MS) {
        last = now;
        setCurrentTime(audio.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  // Periodic position reporting while playing, plus one final report on unload.
  useEffect(() => {
    if (!isPlaying) return;

    const id = setInterval(() => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        report(currentIdRef.current, "progress", audio.currentTime);
      }
    }, REPORT_INTERVAL_MS);

    return () => clearInterval(id);
  }, [isPlaying, report]);

  useEffect(() => {
    const onHide = () => {
      const audio = audioRef.current;
      if (audio && audio.currentTime > 0) {
        report(currentIdRef.current, "progress", audio.currentTime);
      }
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [report]);

  // ---- sleep timer -------------------------------------------------------
  useEffect(() => {
    if (sleepEndsAt === null) return;
    const id = setInterval(checkSleep, 1000);
    return () => {
      clearInterval(id);
      clearTimeout(sleepStopTimerRef.current);
    };
  }, [sleepEndsAt, checkSleep]);

  // The measured stops of whatever is playing while a timer is set. Fetched
  // when the timer is set (the app on screen) and again as the queue moves
  // on; without them the recitation plays to its end.
  const sleepOn = sleepEndsAt !== null;
  const sleepTrackId = current?.id ?? null;
  const sleepTrackAudio = current?.audioUrl ?? null;
  useEffect(() => {
    sleepStopsRef.current = null;
    if (!sleepOn || !sleepTrackId) return;
    let cancelled = false;
    fetch(`/api/tracks/${sleepTrackId}/ayat`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { sleepStops?: SleepStopStretch[] } | null) => {
        if (cancelled) return;
        sleepStopsRef.current = { trackId: sleepTrackId, stops: data?.sleepStops ?? [] };
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sleepOn, sleepTrackId, sleepTrackAudio]);

  /**
   * Starts the element for a track that is already loaded.
   *
   * The actions below work by pointing `index` at a track and letting the load
   * effect above play it. Asking for the track that is *already* current
   * changes neither `current` nor `index`, so that effect never re-runs and
   * the tap does nothing at all — which is what "Play all" did on the list you
   * were paused on. Playing from here also keeps the call inside the tap
   * handler, which is what iOS wants of a first play.
   */
  const resumeCurrent = useCallback((seekTo: number | null) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.readyState < HTMLMediaElement.HAVE_METADATA) {
      // Not loaded yet (a cold open on iOS): leave the position for
      // loadedmetadata to apply. Comparing against a NaN duration dropped it,
      // so Play all on the restored recitation started from 0:00.
      if (seekTo !== null && seekTo > 0) pendingSeekRef.current = seekTo;
    } else if (seekTo !== null && seekTo > 0 && seekTo < audio.duration) {
      audio.currentTime = seekTo;
      setCurrentTime(seekTo);
      if (audio.error) pendingSeekRef.current = seekTo;
    }
    playLoaded();
  }, [playLoaded]);

  // ---- actions -----------------------------------------------------------
  const playQueue = useCallback(
    (tracks: PlayerTrack[], startIndex = 0, startAtSeconds?: number) => {
      if (tracks.length === 0) return;
      autoPlayRef.current = true;
      pendingSeekRef.current = startAtSeconds ?? null;
      // Let the same track be counted again when explicitly restarted.
      countedStartRef.current = null;
      setOriginState(null);
      // A "Stop after" pick that isn't in the new queue would never come.
      setSleepAfterId((id) => (id && tracks.some((t) => t.id === id) ? id : null));
      const at = Math.min(Math.max(startIndex, 0), tracks.length - 1);

      // Nothing below reaches the element when the track asked for is the one
      // already loaded, so start it here. See resumeCurrent.
      if (current?.id === tracks[at].id) {
        pendingSeekRef.current = null;
        resumeCurrent(startAtSeconds ?? null);
      }

      // What was waiting in Next in queue plays straight after the new start:
      // starting something replaces where you are, not what you lined up.
      const pending = pendingQueued(queue, index);

      // With shuffle on, tapping a track still plays *that* track — only what
      // follows it is shuffled. Anything else would ignore the tap.
      if (shuffle && tracks.length > 1) {
        setUnshuffled(tracks);
        setQueue(carryQueued(shuffledFrom(tracks, at), 0, pending));
        setIndex(0);
        return;
      }

      setUnshuffled(null);
      setQueue(carryQueued(tracks, at, pending));
      setIndex(at);
    },
    [shuffle, current?.id, resumeCurrent, queue, index],
  );

  /**
   * Lets this element play later, from inside the tap that will want it to.
   *
   * iOS only starts audio from a user gesture, and it carries the gesture
   * across async work for a few seconds at most: measured in the Simulator
   * with the shuffle request held back, 2.5s still played and 8s didn't —
   * the queue changed and sat paused. Shuffle library fetches before it can
   * play, and a cold open on the e2-micro (plus a Neon wake-up) is that slow.
   * WebKit lifts the restriction on an element for good once play() is called
   * on it during a gesture, whether or not anything plays, so a play() that is
   * paused straight away is enough — and its events are swallowed so it
   * neither counts as a play nor flickers the button.
   */
  const primePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || unlockedRef.current || !audio.paused) return;
    primingRef.current = true;
    const attempt = audio.play();
    audio.pause();
    // Settles after the pause event has been dispatched (the spec rejects the
    // pending promise in the same task that fires it), so both events above
    // see the flag. A play() with no source rejects too, the same way.
    void Promise.resolve(attempt)
      .catch(() => {})
      .then(() => {
        primingRef.current = false;
      });
  }, []);

  const shuffleQueue = useCallback(
    (tracks: PlayerTrack[]) => {
      if (tracks.length === 0) return;
      autoPlayRef.current = true;
      pendingSeekRef.current = null;
      countedStartRef.current = null;
      // shuffledFrom pins this one to the front, so it is what will be playing
      // — and if it's the track already loaded, the same nothing happens.
      const at = Math.floor(Math.random() * tracks.length);
      if (current?.id === tracks[at].id) resumeCurrent(null);
      setShuffle(true);
      setUnshuffled(tracks);
      setQueue(carryQueued(shuffledFrom(tracks, at), 0, pendingQueued(queue, index)));
      setIndex(0);
    },
    [current?.id, resumeCurrent, queue, index],
  );

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audio.src || !currentIdRef.current) return;

    // Failed partway, the element doesn't say it is paused.
    if (audio.paused || audio.error) {
      autoPlayRef.current = true;
      playLoaded();
    } else {
      audio.pause();
    }
  }, [playLoaded]);

  // For a caller that means "stop", whatever it believes is playing. Discover
  // handing the sound back to its feed used toggle on what React last said,
  // and a toggle on an element already paused starts it.
  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const playTrack = useCallback(
    (track: PlayerTrack, nextQueue?: PlayerTrack[]) => {
      if (current?.id === track.id) {
        toggle();
        return;
      }
      const list = nextQueue ?? [track];
      playQueue(list, Math.max(list.findIndex((t) => t.id === track.id), 0));
    },
    [current?.id, playQueue, toggle],
  );

  const playAt = useCallback(
    (target: number) => {
      if (target < 0 || target >= queue.length) return;
      if (target === index) {
        toggle();
        return;
      }
      autoPlayRef.current = true;
      pendingSeekRef.current = null;
      // Jumping forward keeps what was added to the queue — see jumpTo.
      const r = jumpTo(queue, index, target);
      setQueue(r.queue);
      setIndex(r.index);
    },
    [queue, index, toggle],
  );

  const next = useCallback(() => {
    if (index + 1 < queue.length) {
      // From the lock screen too, so started in the press itself (startNow).
      startNow(queue[index + 1]);
      autoPlayRef.current = true;
      setQueue((q) => settle(q, index + 1));
      setIndex(index + 1);
      return;
    }
    if (repeat === "all" && queue.length > 0) {
      autoPlayRef.current = true;
      // Round again without what was added to the queue: those were asked for
      // once, as Spotify plays them once.
      const again = withoutAdded(queue);
      const base = again.length > 0 ? again : queue;
      // One recitation round again: the queue and index don't change, so
      // nothing would reload it — it just stopped. Start it over by hand.
      if (base.length === 1 && index === 0 && base[0].id === queue[0]?.id) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          audio.play().catch(() => setIsPlaying(false));
        }
        return;
      }
      const lap = shuffle ? shuffledLap(base, queue[index]) : base;
      pendingSeekRef.current = null;
      startNow(lap[0]);
      setQueue(lap);
      setIndex(0);
    }
  }, [queue, index, repeat, shuffle, startNow]);

  const prev = useCallback(() => {
    const audio = audioRef.current;
    // Usual player convention: restart the track first, then step back.
    // Nothing loaded yet (a cold open on iOS), the place is still waiting to
    // be applied: left there, it was applied to whichever came next, and the
    // earlier surah began at the later one's 12:00.
    const at = pendingSeekRef.current ?? audio?.currentTime ?? 0;
    pendingSeekRef.current = null;
    if (audio && at > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    // From the latest queue, as removeQueueAt does: a lock-screen Previous
    // can land between a change and the render that carries it.
    const { queue: q, index: i } = latestQueueRef.current;
    if (i === 0) {
      if (audio) audio.currentTime = 0;
      return;
    }
    autoPlayRef.current = true;
    // Through jumpTo, so what was added to the queue stays next.
    const r = jumpTo(q, i, i - 1);
    latestQueueRef.current = r;
    setQueue(r.queue);
    setIndex(r.index);
  }, []);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    // Before metadata (a cold open on iOS loads none until a play), a restored
    // position is still waiting in pendingSeekRef and would be applied over
    // this one when metadata arrives: tapping ayah 3 at 0:30 on a recitation
    // left at 12:00 played from 12:00. The latest seek is the one that wins.
    if (audio.readyState < HTMLMediaElement.HAVE_METADATA) {
      pendingSeekRef.current = seconds;
    } else {
      pendingSeekRef.current = null;
      audio.currentTime = seconds;
    }
    setCurrentTime(seconds);
    // Seeking somewhere else is leaving the repeat: it used to snap straight
    // back to the ayah, so a scrub or a lock-screen skip did nothing.
    const loop = ayahLoopRef.current;
    if (loop && (seconds < loop.start - 1 || seconds > loop.end)) {
      ayahLoopRef.current = null;
      setAyahLoopState(null);
    }
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    audio?.pause();
    // Unloaded, not just paused. Left loaded, a play from the lock screen,
    // Control Center or headphones started the closed recitation again with
    // nothing on screen to stop it; and tapping its resume card reused the
    // loaded file, so no metadata event fired and the position asked for
    // never applied — then went on to the next surah at that offset.
    if (audio) {
      audio.removeAttribute("src");
      audio.load();
    }
    loadedTrackRef.current = null;
    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      navigator.mediaSession.playbackState = "none";
    }
    ayahLoopRef.current = null;
    setAyahLoopState(null);
    autoPlayRef.current = false;
    pendingSeekRef.current = null;
    setQueue([]);
    setIndex(0);
    // Shuffle itself survives — it's a preference, not part of this queue.
    setUnshuffled(null);
    setIsPlaying(false);
    setSleepEndsAt(null);
    setSleepMinutes(null);
    setSleepAfterId(null);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* no-op */
    }
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
  }, []);

  /**
   * Reorders the queue in place around whatever is playing, so the track you
   * are listening to survives the toggle either way and only what comes after
   * it changes.
   */
  const toggleShuffle = useCallback(() => {
    const playing = queue[index] ?? null;
    // Next in queue is never shuffled, only what comes after it: lifted out
    // here and put back after the current one either way.
    const pending = pendingQueued(queue, index);
    const rest = [...queue.slice(0, index + 1), ...queue.slice(index + 1 + pending.length)];

    if (shuffle) {
      setShuffle(false);
      if (unshuffled) {
        const at = playing ? unshuffled.findIndex((t) => t.id === playing.id) : -1;
        if (at !== -1 && !playing?.queued) {
          setQueue(carryQueued(unshuffled, at, pending));
          setIndex(at);
        } else {
          // What's playing came from Add to queue, so it isn't in the list's
          // own order. Keep it playing and carry on from the last list entry
          // that played; jumping to the list's start (as before) swapped the
          // audio out from under the listener.
          const lastFromList = [...queue.slice(0, index)].reverse().find((t) => !t.queued);
          const from = lastFromList ? unshuffled.findIndex((t) => t.id === lastFromList.id) : -1;
          setQueue([...queue.slice(0, index + 1), ...pending, ...unshuffled.slice(from + 1)]);
        }
        setUnshuffled(null);
      }
      return;
    }

    setShuffle(true);
    if (playing && rest.length > 1) {
      setUnshuffled(rest);
      setQueue(carryQueued(shuffledFrom(rest, index), 0, pending));
      setIndex(0);
    }
  }, [queue, index, shuffle, unshuffled]);

  const setSleepTimer = useCallback((minutes: number | null) => {
    setSleepAfterId(null);
    setSleepMinutes(minutes);
    setSleepEndsAt(minutes === null ? null : Date.now() + minutes * 60_000);
  }, []);

  const setSleepAfter = useCallback((trackId: string | null) => {
    setSleepEndsAt(null);
    setSleepMinutes(null);
    setSleepAfterId(trackId);
  }, []);

  const removeFromQueue = useCallback((trackId: string) => {
    // Kept in step so switching shuffle off can't resurrect a deleted track.
    setUnshuffled((u) => (u ? u.filter((t) => t.id !== trackId) : u));
    const { queue: q, index: i } = latestQueueRef.current;
    const r = removeTrack(q, i, trackId);
    if (r.queue === q) return;
    latestQueueRef.current = r;
    setQueue(r.queue);
    setIndex(r.index);
  }, []);

  /**
   * Replaces the queue's copies of a track with what the server now has —
   * after Edit details, a trim or a Review save — instead of removing it,
   * which threw the playing recitation out of the player. If it's the one
   * playing and its audio was re-rendered, it reloads paused at the start:
   * the old file is gone, and a position in it means nothing in the new one.
   */
  const refreshTrack = useCallback((trackId: string, previousAudioUrl?: string) => {
    // Drafts too (owner only, server-side): a draft edited from "Waiting for
    // you" while queued is still the one playing.
    fetch(`/api/tracks/refresh?drafts=1&ids=${encodeURIComponent(trackId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tracks?: PlayerTrack[] } | null) => {
        const fresh = data?.tracks?.find((t) => t.id === trackId);
        if (!fresh) return;
        // Downloads are keyed by address, and every save points the track at
        // a new render: the saved copy stopped counting as this recitation —
        // gone offline without a word, still taking space. It was asked to be
        // kept on the phone, so the new render takes its place.
        if (previousAudioUrl && fresh.audioUrl !== previousAudioUrl && isDownloaded(previousAudioUrl)) {
          // New copy first, then the old one goes: deleting first lost the
          // offline copy outright whenever the new download failed.
          void download(fresh.audioUrl, fresh)
            .then(() => removeDownload(previousAudioUrl))
            .catch(() => {});
        }
        const { queue: q, index: i } = latestQueueRef.current;
        if (q[i]?.id === trackId && q[i].audioUrl !== fresh.audioUrl) {
          autoPlayRef.current = false;
          pendingSeekRef.current = null;
          // Loading the new render stops the element without a pause event,
          // so the button and lock screen went on saying it was playing.
          setIsPlaying(false);
        }
        // A re-cut moves every ayah after the cut, so a repeat set before it
        // would loop an arbitrary stretch.
        const loop = ayahLoopRef.current;
        if (loop?.trackId === trackId && q.find((t) => t.id === trackId)?.audioUrl !== fresh.audioUrl) {
          ayahLoopRef.current = null;
          setAyahLoopState(null);
        }
        setQueue((cur) =>
          cur.map((t) =>
            t.id === trackId
              ? { ...fresh, ...(t.queued ? { queued: true } : {}), ...(t.added ? { added: true } : {}) }
              : t,
          ),
        );
        // The shuffle-off order too: turning shuffle off rebuilt the queue from
        // it and put the pre-edit copy back — its old title, and an audio file
        // the edit may already have deleted.
        setUnshuffled((u) => (u ? u.map((t) => (t.id === trackId ? fresh : t)) : u));
      })
      .catch(() => {});
  }, []);

  const readTime = useCallback(() => audioRef.current?.currentTime ?? 0, []);

  // The same span the next report's elapsedSeconds will carry, plus what
  // reports still in flight carry (inFlightSecondsRef).
  const unreportedSeconds = useCallback(() => {
    const sent = inFlightSecondsRef.current;
    const audio = audioRef.current;
    const at = lastReportAtRef.current;
    if (!audio || audio.paused || at === null || pausedSinceReportRef.current) return sent;
    return sent + Math.min(Math.max((Date.now() - at) / 1000, 0), MAX_ELAPSED_SECONDS);
  }, []);

  const lastPositionOf = useCallback(
    (trackId: string) => positionsRef.current.get(trackId),
    [],
  );

  const continueAfter = useCallback((trackId: string, tracks: PlayerTrack[]) => {
    if (tracks.length === 0) return;
    // Still exactly that recitation, plus anything waiting in Next in queue
    // (a resume carries pending adds after itself, which made the length
    // check fail and the reciter's following surahs never arrive). They go
    // after the adds.
    setQueue((q) => (q[0]?.id === trackId && q.slice(1).every((t) => t.queued) ? [...q, ...tracks] : q));
  }, []);

  const addToQueue = useCallback(
    (track: PlayerTrack) => {
      if (queue.length === 0) {
        playQueue([track]);
        return;
      }
      const next = queueAdd(queue, index, track);
      setQueue(next);
      // The queue had run out and stopped: what was just added is what plays
      // now, as it would have if it had been there in time. Without this it
      // sat after the finished track until Next was pressed.
      if (audioRef.current?.ended && index + 1 < next.length) {
        autoPlayRef.current = true;
        // Settled like any move onto an add, or it stayed flagged and drew
        // under Next in queue again after Previous.
        setQueue(settle(next, index + 1));
        setIndex(index + 1);
      }
    },
    [queue, index, playQueue],
  );

  const removeQueueAt = useCallback(
    (position: number, expectedId?: string) => {
      // From the latest queue, not this render's: a swipe commits 180ms after
      // it is let go, and a recitation ending in between had its change
      // written back over — the previous one reloaded and replayed.
      const { queue, index } = latestQueueRef.current;
      const removed = queue[position];
      if (expectedId && removed?.id !== expectedId) return;
      const r = queueRemoveAt(queue, index, position);
      if (r.queue === queue) return;
      latestQueueRef.current = r;
      setQueue(r.queue);
      setIndex(r.index);
      // The shuffle-off order holds no queued entries, so only a place from
      // Next from needs taking out of it — and only the one copy.
      if (removed && !removed.queued) {
        setUnshuffled((u) => {
          if (!u) return u;
          const at = u.findIndex((t) => t.id === removed.id);
          return at === -1 ? u : u.filter((_, i) => i !== at);
        });
      }
    },
    [],
  );

  const moveInQueue = useCallback(
    // One snapshot of queue and index, both from this render: the positions
    // a drag carries were read off this render too, and mixing them with a
    // queue that had moved on (a track ending mid-drag) moved the wrong rows.
    (from: number, to: number) => setQueue(moveWithin(queue, index, from, to)),
    [queue, index],
  );

  const clearAddedToQueue = useCallback(
    () => setQueue(clearQueued(queue, index)),
    [queue, index],
  );

  // Hearts set anywhere update the queue's own copies, so the player's heart
  // is right after the sheet closes and reopens (it read the stale copy).
  useEffect(
    () =>
      onFavoriteChanged(({ trackId, favorite }) => {
        setQueue((q) =>
          q.some((t) => t.id === trackId && Boolean(t.isFavorite) !== favorite)
            ? q.map((t) => (t.id === trackId ? { ...t, isFavorite: favorite } : t))
            : q,
        );
        setUnshuffled((u) =>
          u?.some((t) => t.id === trackId && Boolean(t.isFavorite) !== favorite)
            ? u.map((t) => (t.id === trackId ? { ...t, isFavorite: favorite } : t))
            : u,
        );
      }),
    [],
  );

  // ---- Media Session: lock screen / control centre -----------------------
  // Discover holds the tile while its passage is what sounds (lib/now-
  // playing.ts). Each effect below stands aside then, and runs again when
  // it lets go.
  const [released, setReleased] = useState(0);
  useEffect(() => {
    const again = () => setReleased((n) => n + 1);
    window.addEventListener(NOW_PLAYING_RELEASED, again);
    return () => window.removeEventListener(NOW_PLAYING_RELEASED, again);
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (nowPlayingHeld()) return;

    if (!current) {
      navigator.mediaSession.metadata = null;
      return;
    }

    const artwork = nowPlayingArtwork(current.artworkUrl);

    navigator.mediaSession.metadata = new MediaMetadata({
      // Same label as everywhere else, so the lock screen can tell two partial
      // recordings of one surah apart just as the library can.
      title: trackDisplayTitle(current),
      artist: current.reciterName,
      album: current.surahName ?? "Layl",
      artwork,
    });
  }, [current, released]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (nowPlayingHeld()) return;

    // seekbackward/seekforward explicitly null, not just omitted: Safari
    // implements a default +/-10s fallback for any action with no registered
    // handler, so leaving them out still put skip buttons on the lock screen
    // instead of previous/next-track — the wrong pairing for a track-based
    // player (see next/prev above, which already step the queue, Spotify
    // style). Only an explicit null tells it the action is genuinely
    // unsupported. seekto stays enabled — it only drives the scrub bar and
    // doesn't affect which buttons iOS shows.
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      // Each does what it says, not a toggle: a car or headphones sending
      // "play" on connect paused a recitation that was already playing.
      [
        "play",
        () => {
          const audio = audioRef.current;
          noteAudio("lock screen play", audio ? `paused ${audio.paused}, ready ${audio.readyState}` : "no element");
          if (!audio || !audio.src || !currentIdRef.current || (!audio.paused && !audio.error)) return;
          autoPlayRef.current = true;
          lockPlayStopRef.current?.();
          const from = audio.currentTime;
          // Hidden, a levelled stream resumes from its own address, not
          // through the service worker (lib/stuck-resume.ts: on the owner's
          // phone the worker's stream stalled in the background).
          const direct = document.hidden ? directAddress(audio.src) : null;
          if (direct) {
            noteAudio("resumed direct", `at ${from.toFixed(1)}s, unlevelled`);
            pendingSeekRef.current = from;
            audio.src = direct;
            audio.load();
          }
          playLoaded();
          lockPlayStopRef.current = followForSound(audio, from, noteAudio);
        },
      ],
      [
        "pause",
        () => {
          noteAudio("lock screen pause");
          audioRef.current?.pause();
        },
      ],
      ["previoustrack", () => prev()],
      ["nexttrack", () => next()],
      [
        "seekto",
        (details) => {
          if (typeof details.seekTime === "number") seek(details.seekTime);
        },
      ],
      ["seekbackward", null],
      ["seekforward", null],
    ];

    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Not every browser implements every action.
      }
    }

    return () => {
      for (const [action] of handlers) {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {
          /* no-op */
        }
      }
    };
  }, [toggle, prev, next, seek, released, playLoaded]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (nowPlayingHeld()) return;
    navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
  }, [isPlaying, released]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (!navigator.mediaSession.setPositionState) return;
    if (!Number.isFinite(duration) || duration <= 0) return;
    if (nowPlayingHeld()) return;

    try {
      navigator.mediaSession.setPositionState({
        duration,
        position: Math.min(currentTime, duration),
        // Always 1 — there's no user-adjustable rate on the main player, only
        // in the trim editor's own isolated audio element.
        playbackRate: 1,
      });
    } catch {
      /* Safari throws if position briefly exceeds duration. */
    }
  }, [currentTime, duration, released]);

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      index,
      current,
      isPlaying,
      buffering: isPlaying && buffering,
      currentTime,
      duration,
      repeat,
      shuffle,
      sleepEndsAt,
      sleepAfterId,
      sleepMinutes: sleepEndsAt === null ? null : sleepMinutes,
      playQueue,
      playTrack,
      origin: origin && origin.trackId === current?.id ? origin : null,
      setOrigin: setOriginState,
      shuffleQueue,
      primePlayback,
      playAt,
      toggle,
      pause,
      next,
      prev,
      seek,
      stop,
      cycleRepeat,
      toggleShuffle,
      setSleepTimer,
      setSleepAfter,
      removeFromQueue,
      continueAfter,
      addToQueue,
      removeQueueAt,
      moveInQueue,
      clearAddedToQueue,
      ayahLoop: ayahLoopState && ayahLoopState.trackId === current?.id ? ayahLoopState : null,
      setAyahLoop,
      refreshTrack,
      lastPositionOf,
      readTime,
      unreportedSeconds,
    }),
    [
      queue,
      index,
      current,
      isPlaying,
      buffering,
      currentTime,
      duration,
      repeat,
      shuffle,
      sleepEndsAt,
      sleepAfterId,
      sleepMinutes,
      playQueue,
      playTrack,
      origin,
      shuffleQueue,
      primePlayback,
      playAt,
      toggle,
      pause,
      next,
      prev,
      seek,
      stop,
      cycleRepeat,
      toggleShuffle,
      setSleepTimer,
      setSleepAfter,
      removeFromQueue,
      continueAfter,
      addToQueue,
      removeQueueAt,
      moveInQueue,
      clearAddedToQueue,
      ayahLoopState,
      setAyahLoop,
      refreshTrack,
      lastPositionOf,
      readTime,
      unreportedSeconds,
    ],
  );

  return (
    <PlayerContext.Provider value={value}>
      {children}
      {/* Lives at the provider root so playback survives client navigation.

          No crossOrigin: it was here because Web Audio outputs silence for a
          cross-origin element unless the fetch was made in CORS mode. Nothing
          reads the samples any more, so requiring CORS would only mean a host
          without `access-control-allow-origin` fails to play at all. Left off,
          such a host still works. */}
      <audio ref={audioRef} preload="metadata" playsInline />
    </PlayerContext.Provider>
  );
}
