"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { dbToLinear, gainDbFor } from "@/lib/loudness";
import { localDateKey } from "@/lib/local-date";
import { emitStreakEarned, type StreakEarned } from "@/lib/streak-event";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

export type RepeatMode = "off" | "all" | "one";

/** Persisted across reloads so a long recitation can be resumed. */
const STORAGE_KEY = "recitations:player";
/** Cap what we persist — a "play all" over the whole library would be huge. */
const MAX_PERSISTED_QUEUE = 300;
const SAVE_INTERVAL_MS = 5000;
/**
 * How often listening position is reported to the server. `timeupdate` fires
 * about four times a second, so this must be throttled hard — the position
 * only needs to be good enough to resume from.
 */
const REPORT_INTERVAL_MS = 15_000;
/** Mirrors MAX_ELAPSED_SECONDS in app/api/plays/route.ts. */
const MAX_ELAPSED_SECONDS = 30;

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

type PersistedState = {
  queue: PlayerTrack[];
  index: number;
  position: number;
  repeat: RepeatMode;
  rate: number;
};

type PlayerContextValue = {
  queue: PlayerTrack[];
  index: number;
  current: PlayerTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  repeat: RepeatMode;
  playbackRate: number;
  /** Epoch ms when playback should stop, or null. */
  sleepEndsAt: number | null;
  /** Stop when the current track finishes rather than at a fixed time. */
  sleepAfterTrack: boolean;
  /** `startAtSeconds` resumes partway in — used by "Continue listening". */
  playQueue: (
    tracks: PlayerTrack[],
    startIndex?: number,
    startAtSeconds?: number,
  ) => void;
  playTrack: (track: PlayerTrack, queue?: PlayerTrack[]) => void;
  playAt: (index: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  stop: () => void;
  cycleRepeat: () => void;
  setPlaybackRate: (rate: number) => void;
  /** Minutes from now, or null to cancel. */
  setSleepTimer: (minutes: number | null) => void;
  setSleepAfterTrack: (enabled: boolean) => void;
  /** Drops a track from the queue (e.g. after it's deleted). */
  removeFromQueue: (trackId: string) => void;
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
  const [queue, setQueue] = useState<PlayerTrack[]>([]);
  const [index, setIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [playbackRate, setRate] = useState(1);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepAfterTrack, setSleepAfterTrack] = useState(false);

  // Whether the *next* src load should auto-play. Set only by user gestures,
  // so restoring a session on page load never trips iOS's autoplay blocker.
  const autoPlayRef = useRef(false);
  // Position to apply once the restored track reports its metadata.
  const pendingSeekRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  // Read inside audio event handlers, which don't re-bind when the track changes.
  const currentIdRef = useRef<string | null>(null);
  // The track we've already counted a play for, so re-renders don't double-count.
  const countedStartRef = useRef<string | null>(null);
  // Wall-clock time of the last report, for the elapsedSeconds sent alongside
  // it — every report (play, pause, interval tick, pagehide) resets this, so
  // time spent paused is never counted as listened.
  const lastReportAtRef = useRef<number | null>(null);
  // Read when the gain graph is built, which happens mid-gesture rather than on
  // render, so it can't rely on the closure being current.
  const currentLoudnessRef = useRef<{ lufs: number | null; peak: number | null }>({
    lufs: null,
    peak: null,
  });

  /**
   * Web Audio graph used to level tracks against each other.
   *
   * The element's own `volume` can only attenuate, and levelling by turning
   * everything down to meet the quietest track would make the whole library
   * quiet. Lifting a soft recording needs gain above 1, which only a gain node
   * can do.
   *
   * Built on the first user-initiated play rather than on mount: iOS starts an
   * AudioContext suspended, and an element routed through a suspended context
   * outputs nothing at all. Created once and reused — `createMediaElementSource`
   * throws if called twice for the same element.
   */
  const gainGraphRef = useRef<{
    ctx: AudioContext;
    gain: GainNode;
  } | null>(null);
  // Set when the graph can't be built, so we stop retrying and leave the
  // element on its native path. Silence would be far worse than uneven volume.
  const gainUnavailableRef = useRef(false);

  const ensureGainGraph = useCallback(() => {
    if (gainGraphRef.current || gainUnavailableRef.current) return gainGraphRef.current;

    const audio = audioRef.current;
    if (!audio) return null;

    try {
      const Ctor = window.AudioContext ?? (window as unknown as {
        webkitAudioContext?: typeof AudioContext;
      }).webkitAudioContext;
      if (!Ctor) throw new Error("Web Audio unavailable");

      const ctx = new Ctor();
      const source = ctx.createMediaElementSource(audio);
      const gain = ctx.createGain();
      // Set before anything is connected, so the first track doesn't play a
      // moment at unity gain before the effect below catches up.
      gain.gain.value = dbToLinear(
        gainDbFor(currentLoudnessRef.current.lufs, currentLoudnessRef.current.peak),
      );
      source.connect(gain).connect(ctx.destination);

      gainGraphRef.current = { ctx, gain };
      return gainGraphRef.current;
    } catch (err) {
      // Routing failed, so the element is still on its own output and audible.
      console.warn("volume levelling unavailable; playing at file level", err);
      gainUnavailableRef.current = true;
      return null;
    }
  }, []);

  const current = queue[index] ?? null;

  useEffect(() => {
    currentIdRef.current = current?.id ?? null;
    currentLoudnessRef.current = {
      lufs: current?.loudnessLufs ?? null,
      peak: current?.truePeakDb ?? null,
    };
  }, [current]);

  /**
   * Levels the current track against the rest.
   *
   * Ramped rather than assigned: a step change in gain is an audible click, and
   * this fires as one track hands over to the next. An unmeasured track gets
   * 0 dB, so it plays exactly as it did before any of this existed.
   */
  useEffect(() => {
    const graph = gainGraphRef.current;
    if (!graph) return;

    const target = dbToLinear(gainDbFor(current?.loudnessLufs, current?.truePeakDb));
    const now = graph.ctx.currentTime;
    graph.gain.gain.cancelScheduledValues(now);
    graph.gain.gain.setValueAtTime(graph.gain.gain.value, now);
    graph.gain.gain.linearRampToValueAtTime(target, now + 0.05);
  }, [current]);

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

      const now = Date.now();
      const elapsedSeconds =
        event === "start" || lastReportAtRef.current === null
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
        }),
        keepalive: true,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { streakEarned?: StreakEarned } | null) => {
          // The server raises this on exactly the one report that takes the
          // day past the threshold. A report sent from `pagehide` may never
          // settle, so a streak earned as the app closes goes unannounced —
          // the figure in the header still catches up on the next load.
          if (data?.streakEarned) emitStreakEarned(data.streakEarned);
        })
        .catch(() => {});
    },
    [],
  );

  // ---- restore the previous session ------------------------------------
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;

      const saved = JSON.parse(raw) as Partial<PersistedState>;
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
      if (typeof saved.rate === "number" && saved.rate > 0) setRate(saved.rate);
    } catch {
      // Corrupt or unavailable storage is not worth surfacing.
    }
  }, []);

  // ---- persist -----------------------------------------------------------
  const save = useCallback(() => {
    if (!hydratedRef.current) return;

    try {
      if (queue.length === 0) {
        window.localStorage.removeItem(STORAGE_KEY);
        return;
      }

      const state: PersistedState = {
        queue: queue.slice(0, MAX_PERSISTED_QUEUE),
        index: Math.min(index, MAX_PERSISTED_QUEUE - 1),
        position: audioRef.current?.currentTime ?? 0,
        repeat,
        rate: playbackRate,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Quota errors are survivable — resume is a convenience, not a guarantee.
    }
  }, [queue, index, repeat, playbackRate]);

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
    if (!audio || !current) return;

    const nextSrc = new URL(current.audioUrl, window.location.origin).href;
    if (audio.src !== nextSrc) {
      audio.src = nextSrc;
      audio.load();
      setCurrentTime(pendingSeekRef.current ?? 0);
      setDuration(current.durationSeconds || 0);
    }

    audio.playbackRate = playbackRate;

    if (autoPlayRef.current) {
      audio.play().catch(() => setIsPlaying(false));
    }
    // playbackRate is applied separately; re-running on it would reload the src.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.playbackRate = playbackRate;
  }, [playbackRate]);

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

    setIndex((i) => {
      if (i + 1 < queue.length) {
        autoPlayRef.current = true;
        return i + 1;
      }
      if (repeat === "all" && queue.length > 0) {
        autoPlayRef.current = true;
        return 0;
      }
      autoPlayRef.current = false;
      setIsPlaying(false);
      return i;
    });
  }, [repeat, queue.length]);

  // ---- audio element events --------------------------------------------
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => {
      setCurrentTime(audio.currentTime);

      // Checked here as well as on a timer: background tabs throttle intervals,
      // but timeupdate keeps firing while audio actually plays.
      if (sleepEndsAt !== null && Date.now() >= sleepEndsAt) {
        audio.pause();
        setSleepEndsAt(null);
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
      setIsPlaying(true);
      // Count a play once per track load, not on every resume from pause.
      const id = currentIdRef.current;
      if (id && countedStartRef.current !== id) {
        countedStartRef.current = id;
        report(id, "start");
      }
    };

    const onPause = () => {
      setIsPlaying(false);
      report(currentIdRef.current, "progress", audio.currentTime);
    };

    const onEnded = () => {
      report(currentIdRef.current, "ended");

      if (sleepAfterTrack) {
        setSleepAfterTrack(false);
        setIsPlaying(false);
        return;
      }
      advance();
    };

    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("durationchange", onDuration);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);

    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("durationchange", onDuration);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
    };
  }, [advance, sleepAfterTrack, sleepEndsAt, report]);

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

    const id = setInterval(() => {
      if (Date.now() >= sleepEndsAt) {
        audioRef.current?.pause();
        setSleepEndsAt(null);
      }
    }, 1000);

    return () => clearInterval(id);
  }, [sleepEndsAt]);

  // ---- actions -----------------------------------------------------------
  const playQueue = useCallback(
    (tracks: PlayerTrack[], startIndex = 0, startAtSeconds?: number) => {
      if (tracks.length === 0) return;
      autoPlayRef.current = true;
      pendingSeekRef.current = startAtSeconds ?? null;
      // Let the same track be counted again when explicitly restarted.
      countedStartRef.current = null;
      // Also a user gesture, and the more common way playback starts — the
      // context has to be opened here too or the first track plays silent.
      const graph = ensureGainGraph();
      if (graph?.ctx.state === "suspended") void graph.ctx.resume();
      setQueue(tracks);
      setIndex(Math.min(Math.max(startIndex, 0), tracks.length - 1));
    },
    [ensureGainGraph],
  );

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audio.src) return;

    if (audio.paused) {
      autoPlayRef.current = true;
      // This call is inside a user gesture, which is the only time iOS will
      // let the context start.
      const graph = ensureGainGraph();
      if (graph?.ctx.state === "suspended") void graph.ctx.resume();
      audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  }, [ensureGainGraph]);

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
      setIndex(target);
    },
    [queue.length, index, toggle],
  );

  const next = useCallback(() => {
    setIndex((i) => {
      if (i + 1 < queue.length) {
        autoPlayRef.current = true;
        return i + 1;
      }
      if (repeat === "all" && queue.length > 0) {
        autoPlayRef.current = true;
        return 0;
      }
      return i;
    });
  }, [queue.length, repeat]);

  const prev = useCallback(() => {
    const audio = audioRef.current;
    // Usual player convention: restart the track first, then step back.
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    setIndex((i) => {
      if (i === 0) {
        if (audio) audio.currentTime = 0;
        return i;
      }
      autoPlayRef.current = true;
      return i - 1;
    });
  }, []);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = seconds;
    setCurrentTime(seconds);
  }, []);

  const stop = useCallback(() => {
    audioRef.current?.pause();
    autoPlayRef.current = false;
    pendingSeekRef.current = null;
    setQueue([]);
    setIndex(0);
    setIsPlaying(false);
    setSleepEndsAt(null);
    setSleepAfterTrack(false);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* no-op */
    }
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
  }, []);

  const setPlaybackRate = useCallback((rate: number) => setRate(rate), []);

  const setSleepTimer = useCallback((minutes: number | null) => {
    setSleepAfterTrack(false);
    setSleepEndsAt(minutes === null ? null : Date.now() + minutes * 60_000);
  }, []);

  const setSleepAfterTrackMode = useCallback((enabled: boolean) => {
    setSleepEndsAt(null);
    setSleepAfterTrack(enabled);
  }, []);

  const removeFromQueue = useCallback((trackId: string) => {
    setQueue((q) => {
      const at = q.findIndex((t) => t.id === trackId);
      if (at === -1) return q;

      const nextQueue = q.filter((t) => t.id !== trackId);
      setIndex((i) => {
        if (nextQueue.length === 0) return 0;
        // Keep pointing at the same track when one earlier in the queue goes.
        if (at < i) return i - 1;
        return Math.min(i, nextQueue.length - 1);
      });
      return nextQueue;
    });
  }, []);

  // ---- Media Session: lock screen / control centre -----------------------
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;

    if (!current) {
      navigator.mediaSession.metadata = null;
      return;
    }

    // iOS only renders artwork from absolute URLs.
    const artwork = current.coverUrl
      ? [512, 256, 128].map((size) => ({
          src: new URL(current.coverUrl!, window.location.origin).href,
          sizes: `${size}x${size}`,
          type: "image/jpeg",
        }))
      : [];

    navigator.mediaSession.metadata = new MediaMetadata({
      // Same label as everywhere else, so the lock screen can tell two partial
      // recordings of one surah apart just as the library can.
      title: trackDisplayTitle(current),
      artist: current.reciterName,
      album: current.surahName ?? "Recitations",
      artwork,
    });
  }, [current]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;

    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => toggle()],
      ["pause", () => toggle()],
      ["previoustrack", () => prev()],
      ["nexttrack", () => next()],
      [
        "seekto",
        (details) => {
          if (typeof details.seekTime === "number") seek(details.seekTime);
        },
      ],
      [
        "seekbackward",
        (details) => seek(Math.max(0, currentTime - (details.seekOffset ?? 10))),
      ],
      [
        "seekforward",
        (details) =>
          seek(Math.min(duration, currentTime + (details.seekOffset ?? 10))),
      ],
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
  }, [toggle, prev, next, seek, currentTime, duration]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
  }, [isPlaying]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (!navigator.mediaSession.setPositionState) return;
    if (!Number.isFinite(duration) || duration <= 0) return;

    try {
      navigator.mediaSession.setPositionState({
        duration,
        position: Math.min(currentTime, duration),
        playbackRate,
      });
    } catch {
      /* Safari throws if position briefly exceeds duration. */
    }
  }, [currentTime, duration, playbackRate]);

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      index,
      current,
      isPlaying,
      currentTime,
      duration,
      repeat,
      playbackRate,
      sleepEndsAt,
      sleepAfterTrack,
      playQueue,
      playTrack,
      playAt,
      toggle,
      next,
      prev,
      seek,
      stop,
      cycleRepeat,
      setPlaybackRate,
      setSleepTimer,
      setSleepAfterTrack: setSleepAfterTrackMode,
      removeFromQueue,
    }),
    [
      queue,
      index,
      current,
      isPlaying,
      currentTime,
      duration,
      repeat,
      playbackRate,
      sleepEndsAt,
      sleepAfterTrack,
      playQueue,
      playTrack,
      playAt,
      toggle,
      next,
      prev,
      seek,
      stop,
      cycleRepeat,
      setPlaybackRate,
      setSleepTimer,
      setSleepAfterTrackMode,
      removeFromQueue,
    ],
  );

  return (
    <PlayerContext.Provider value={value}>
      {children}
      {/* Lives at the provider root so playback survives client navigation.

          crossOrigin is required, not cosmetic: routing a cross-origin element
          through Web Audio taints the graph and outputs silence unless the
          fetch was made in CORS mode. Every host serving this library — the
          five mp3quran.net servers and our own /api/files — returns
          `access-control-allow-origin: *`, so the stricter fetch still
          succeeds. A host that didn't would fail to load at all rather than
          play quietly, which is why this is worth stating here. */}
      <audio ref={audioRef} preload="metadata" playsInline crossOrigin="anonymous" />
    </PlayerContext.Provider>
  );
}
