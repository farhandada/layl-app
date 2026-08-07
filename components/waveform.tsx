"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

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
  durationSeconds: number;
  /** Full drawn width in px — the zoomed width, not the visible box. */
  width: number;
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

  const contentWidth =
    pxPerSec === "fit" ? boxWidth : Math.max(boxWidth, duration * pxPerSec);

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

    ctx.fillStyle = "#52525b";
    for (let x = 0; x < contentWidth; x += step) {
      // Each bar covers a slice of the peak array; take its loudest so a zoomed
      // out view still shows transients rather than averaging them away.
      const from = Math.floor((x / contentWidth) * peaks.length);
      const to = Math.max(from + 1, Math.floor(((x + step) / contentWidth) * peaks.length));

      let peak = 0;
      for (let i = from; i < to && i < peaks.length; i++) {
        if (peaks[i] > peak) peak = peaks[i];
      }

      const h = Math.max(2, (peak / loudest) * height * 0.9);
      ctx.fillRect(x, mid - h / 2, barWidth, h);
    }
  }, [contentWidth, height, loading]);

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
  const geometryRef = useRef({ contentWidth: 0, duration: 0, fitted: true });
  useEffect(() => {
    geometryRef.current = {
      contentWidth,
      duration,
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
        const { contentWidth: w, duration: d, fitted } = geometryRef.current;
        if (!el || fitted || d <= 0) return;

        const x = (seconds / d) * w;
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
        pxPerSec: contentWidth / (duration || 1),
      };
    },
    [contentWidth, duration, onPinchZoom],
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
    width: contentWidth,
    toX: (s) => (duration > 0 ? (s / duration) * contentWidth : 0),
    toTime: (x) => (contentWidth > 0 ? (x / contentWidth) * duration : 0),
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
