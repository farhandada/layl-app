"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toEditedTime, toOriginalTime, type KeepRange } from "@/lib/edit-map";

/** What a parent can drive from outside — the timestamps are theirs, not ours. */
export type WaveformHandle = {
  seek: (seconds: number) => void;
  play: () => void;
  pause: () => void;
  isPlaying: () => boolean;
  setRate: (rate: number) => void;
  /** Current position without waiting for the next timeupdate. */
  now: () => number;
  /** Scrolls a moment into view when zoomed in. No-op when fitted. */
  reveal: (seconds: number) => void;
};

export type WaveLayout = {
  /** The recording's full length, whatever is currently drawn. */
  durationSeconds: number;
  /** What the strip actually shows — less than the above once pieces are cut. */
  shownDurationSeconds: number;
  /** Full drawn width in px — the zoomed width, not the visible box. */
  width: number;
  /**
   * Both of these speak **original** seconds, whether or not the strip is
   * collapsed. Callers hold offsets into the original — that's what `editMap`
   * stores and what the audio element plays — so the collapse is handled in
   * here rather than at every call site.
   */
  toX: (seconds: number) => number;
  toTime: (x: number) => number;
};

type Props = {
  trackId: string;
  handleRef?: React.RefObject<WaveformHandle | null>;
  src: string;
  peaksSource?: "current" | "original";
  height?: number;
  /**
   * Pixels per second. "fit" sizes the whole recording to the visible box;
   * a number zooms in and lets the strip scroll.
   */
  pxPerSec?: number | "fit";
  /**
   * Kept stretches of the original, in original seconds. Supplying these
   * collapses the strip: discarded audio isn't drawn and takes no width, so
   * what you see is what the edit will produce. Omit for the whole recording.
   */
  timeline?: KeepRange[];
  /** Drawn over the waveform, inside the same scrolled content. */
  overlay?: (layout: WaveLayout) => React.ReactNode;
  /** A second strip showing the whole track and where the viewport sits. */
  minimap?: (layout: WaveLayout & { viewport: { start: number; end: number } }) => React.ReactNode;
  onReady?: (durationSeconds: number) => void;
  onTimeUpdate?: (seconds: number) => void;
  /** Fires when a pinch changes the zoom, in px per second. */
  onPinchZoom?: (pxPerSec: number) => void;
};

/**
 * Waveform view backed by peaks computed on the server.
 *
 * Drawn to a canvas here rather than by a library. The editor needs to zoom, so
 * the strip has to scroll horizontally with cut markers and segment shading
 * staying exactly on top of it — and a library that scrolls inside its own
 * shadow root puts that alignment out of reach. Owning the canvas means the
 * scroll container, the zoom level and the overlay all measure from the same
 * number.
 *
 * Peaks still come from the server: this app is installed on a phone, and
 * decoding a 37-minute recitation in the browser is several hundred MB.
 */
export default function Waveform({
  trackId,
  handleRef,
  src,
  peaksSource = "current",
  height = 120,
  pxPerSec = "fit",
  timeline,
  overlay,
  minimap,
  onReady,
  onTimeUpdate,
  onPinchZoom,
}: Props) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const peaksRef = useRef<number[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [boxWidth, setBoxWidth] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const handlers = useRef({ onReady, onTimeUpdate, onPinchZoom });
  useEffect(() => {
    handlers.current = { onReady, onTimeUpdate, onPinchZoom };
  });

  /**
   * The strip's own length. Equal to the recording unless a timeline collapses
   * it, in which case every measurement below — width, zoom, scroll, the canvas
   * — is in these seconds rather than the original's.
   */
  const ranges = useMemo<KeepRange[]>(
    () => timeline ?? (duration > 0 ? [{ start: 0, end: duration }] : []),
    [timeline, duration],
  );
  const shownDuration = useMemo(
    () => ranges.reduce((total, r) => total + (r.end - r.start), 0),
    [ranges],
  );

  const contentWidth =
    pxPerSec === "fit" ? boxWidth : Math.max(boxWidth, shownDuration * pxPerSec);

  // ---------------------------------------------------------------- peaks

  useEffect(() => {
    let cancelled = false;

    fetch(`/api/tracks/${trackId}/peaks?source=${peaksSource}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (!d.peaks) throw new Error(d.error ?? "Couldn't load the waveform.");
        peaksRef.current = d.peaks;
        setDuration(d.durationSeconds);
        setLoading(false);
        handlers.current.onReady?.(d.durationSeconds);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Couldn't load the waveform.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [trackId, peaksSource]);

  // ------------------------------------------------------------- measuring

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const measure = () => setBoxWidth(el.clientWidth);
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);

  // ------------------------------------------------------------- drawing

  useEffect(() => {
    const canvas = canvasRef.current;
    const peaks = peaksRef.current;
    if (!canvas || peaks.length === 0 || contentWidth <= 0) return;

    // Backing store at device resolution, so bars stay crisp when zoomed.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(contentWidth * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${contentWidth}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, contentWidth, height);

    // Recitation sits well below full scale — one file here peaks at 0.15 — so
    // everything is scaled against the loudest point or it draws as a flat line.
    const loudest = peaks.reduce((m, p) => (p > m ? p : m), 0) || 1;

    const barWidth = 2;
    const gap = 1;
    const step = barWidth + gap;
    const mid = height / 2;

    if (shownDuration <= 0 || duration <= 0) return;

    // Walk each bar in strip space and ask the mapping which moment of the
    // original it belongs to. Going this way rather than laying the ranges out
    // one after another means the bars stay on the same grid across a cut, so
    // collapsing a piece can't leave a seam or a half-width bar at the join.
    ctx.fillStyle = "#52525b";
    for (let x = 0; x < contentWidth; x += step) {
      const fromSec = toOriginalTime(ranges, (x / contentWidth) * shownDuration);
      const toSec = toOriginalTime(ranges, ((x + step) / contentWidth) * shownDuration);

      const from = Math.floor((fromSec / duration) * peaks.length);
      const to = Math.max(from + 1, Math.floor((toSec / duration) * peaks.length));

      // Each bar covers a slice of the peak array; take its loudest so a zoomed
      // out view still shows transients rather than averaging them away.
      let peak = 0;
      for (let i = from; i < to && i < peaks.length; i++) {
        if (peaks[i] > peak) peak = peaks[i];
      }

      const h = Math.max(2, (peak / loudest) * height * 0.9);
      ctx.fillRect(x, mid - h / 2, barWidth, h);
    }
  }, [contentWidth, height, loading, ranges, shownDuration, duration]);

  // ------------------------------------------------------------- playback

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => handlers.current.onTimeUpdate?.(audio.currentTime);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("seeked", onTime);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("seeked", onTime);
    };
  }, [loading]);

  // Read by `reveal`, which runs long after render and needs current numbers.
  const geometryRef = useRef<{
    contentWidth: number;
    shownDuration: number;
    ranges: KeepRange[];
    fitted: boolean;
  }>({ contentWidth: 0, shownDuration: 0, ranges: [], fitted: true });
  useEffect(() => {
    geometryRef.current = {
      contentWidth,
      shownDuration,
      ranges,
      fitted: pxPerSec === "fit",
    };
  });

  useEffect(() => {
    if (!handleRef) return;

    handleRef.current = {
      seek: (seconds) => {
        const audio = audioRef.current;
        if (!audio) return;
        audio.currentTime = Math.max(0, Math.min(seconds, duration || seconds));
        handlers.current.onTimeUpdate?.(audio.currentTime);
      },
      play: () => void audioRef.current?.play().catch(() => {}),
      pause: () => audioRef.current?.pause(),
      isPlaying: () => !!audioRef.current && !audioRef.current.paused,
      setRate: (rate) => {
        if (audioRef.current) audioRef.current.playbackRate = rate;
      },
      now: () => audioRef.current?.currentTime ?? 0,
      reveal: (seconds) => {
        const el = scrollRef.current;
        const { contentWidth: w, shownDuration: d, ranges: rs, fitted } = geometryRef.current;
        if (!el || fitted || d <= 0) return;

        const x = (toEditedTime(rs, seconds) / d) * w;
        // Only scroll once it's near an edge, so the strip doesn't creep
        // sideways on every timeupdate while playing.
        if (x < el.scrollLeft + 48 || x > el.scrollLeft + el.clientWidth - 48) {
          el.scrollLeft = Math.max(0, x - el.clientWidth / 2);
        }
      },
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, duration]);

  // ----------------------------------------------------------------- pinch

  const pinchRef = useRef<{ distance: number; pxPerSec: number } | null>(null);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length !== 2 || !onPinchZoom) return;
      const [a, b] = [e.touches[0], e.touches[1]];
      pinchRef.current = {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        // Against the strip's own length, so a pinch means the same thing
        // whether or not pieces have been cut out of it.
        pxPerSec: contentWidth / (shownDuration || 1),
      };
    },
    [contentWidth, shownDuration, onPinchZoom],
  );

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const pinch = pinchRef.current;
    if (!pinch || e.touches.length !== 2) return;

    const [a, b] = [e.touches[0], e.touches[1]];
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (pinch.distance <= 0) return;

    handlers.current.onPinchZoom?.(pinch.pxPerSec * (distance / pinch.distance));
  }, []);

  const onTouchEnd = useCallback(() => {
    pinchRef.current = null;
  }, []);

  const layout: WaveLayout = {
    durationSeconds: duration,
    shownDurationSeconds: shownDuration,
    width: contentWidth,
    toX: (s) =>
      shownDuration > 0 ? (toEditedTime(ranges, s) / shownDuration) * contentWidth : 0,
    toTime: (x) =>
      contentWidth > 0
        ? toOriginalTime(ranges, (x / contentWidth) * shownDuration)
        : 0,
  };

  const viewport = {
    start: layout.toTime(scrollLeft),
    end: layout.toTime(scrollLeft + boxWidth),
  };

  return (
    <div>
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />

      <div className="overflow-hidden rounded-xl bg-surface-2">
        {loading && (
          <div
            style={{ height }}
            className="flex items-center justify-center gap-2 text-sm text-muted"
          >
            <Loader2 size={15} className="animate-spin" />
            Reading the waveform…
          </div>
        )}
        {error && (
          <p
            style={{ height }}
            className="flex items-center justify-center px-4 text-center text-sm text-red-400"
          >
            {error}
          </p>
        )}

        <div
          ref={scrollRef}
          onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          className={`relative overflow-x-auto overflow-y-hidden ${
            loading || error ? "hidden" : ""
          }`}
          style={{ height }}
        >
          {/* Everything interactive lives in here, so it scrolls and zooms with
              the canvas rather than drifting away from it. */}
          <div className="relative" style={{ width: contentWidth, height }}>
            <canvas ref={canvasRef} className="block" />
            {contentWidth > 0 && duration > 0 && overlay?.(layout)}
          </div>
        </div>
      </div>

      {minimap && !loading && !error && duration > 0 && (
        <div className="mt-2">{minimap({ ...layout, viewport })}</div>
      )}
    </div>
  );
}
