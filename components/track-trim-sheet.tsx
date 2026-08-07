"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronFirst,
  ChevronLast,
  Loader2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
} from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import Waveform, { type WaveLayout, type WaveformHandle } from "@/components/waveform";
import {
  MIN_SEGMENT_SECONDS,
  editedDuration,
  keepRanges,
  parseEditMap,
  splitAt,
  splitPoints,
  wholeTrack,
  type Segment,
} from "@/lib/edit-map";
import { formatTime, type PlayerTrack } from "@/lib/types";

/** Cycled by the speed button — fast for hunting, slow for placing a cut. */
const SPEEDS = [1, 1.5, 2, 0.5] as const;

const NUDGE_SECONDS = 5;
const MIN_PX_PER_SEC = 0;
const MAX_PX_PER_SEC = 60;
const ZOOM_STEP = 1.6;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/**
 * Splits a recitation into segments and drops the ones you don't want.
 *
 * Everything is one idea: cut the audio wherever you like, then tap a piece to
 * discard it. Removing an intro and removing a cough in the middle are the same
 * gesture, so there's nothing extra to learn for either.
 *
 * Offsets describe the **original** audio and are stored in `Track.editMap`.
 * Each save re-renders from the untouched source, so edits never compound and
 * any of them can be changed or undone later.
 */
export default function TrackTrimSheet({
  track,
  onClose,
}: {
  track: PlayerTrack;
  onClose: (changed: boolean) => void;
}) {
  const waveRef = useRef<WaveformHandle | null>(null);
  const { isPlaying: appIsPlaying, stop: stopAppPlayback } = usePlayer();

  const [duration, setDuration] = useState(0);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rateIndex, setRateIndex] = useState(0);
  const [pxPerSec, setPxPerSec] = useState<number | "fit">("fit");

  const [leadIn, setLeadIn] = useState<{ endsAt: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Two players at once is just noise, so whatever the app was playing stops
   * the moment this opens. The editor has its own audio element.
   */
  useEffect(() => {
    if (appIsPlaying) stopAppPlayback();
    // Deliberately mount-only: stopping again later would fight the user if
    // they resumed the main player behind the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(false);
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  /** Loads whatever is already stored, so reopening shows the existing edits. */
  function onReady(seconds: number) {
    setDuration(seconds);

    const stored = parseEditMap(track.editMap);
    setSegments(
      stored.segments.length > 0 ? stored.segments : wholeTrack(seconds),
    );
  }

  // ------------------------------------------------------------- detection

  useEffect(() => {
    if (!track.surahNumber) return;
    let cancelled = false;

    fetch(`/api/tracks/${track.id}/sections`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const sections: { surahNumber: number; surahName: string; startSeconds: number }[] =
          d.sections ?? [];
        if (sections.length < 2) return;

        const target = sections.find((s) => s.surahNumber === track.surahNumber);
        if (!target || target.startSeconds <= 1) return;

        setLeadIn({ endsAt: target.startSeconds, name: sections[0].surahName });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [track.id, track.surahNumber]);

  // ----------------------------------------------------------------- edits

  const cuts = useMemo(() => splitPoints(segments), [segments]);
  const map = useMemo(
    () => ({ version: 2 as const, segments, sourceDurationSeconds: duration }),
    [segments, duration],
  );
  const kept = duration > 0 ? editedDuration(map, duration) : 0;
  const dirty = segments.some((s) => !s.keep);

  function splitHere() {
    const at = waveRef.current?.now() ?? position;
    const next = splitAt(segments, at);
    if (next === segments) {
      setError(`Too close to an existing cut — needs ${MIN_SEGMENT_SECONDS}s either side.`);
      return;
    }
    setError(null);
    setSegments(next);
  }

  function toggleSegment(index: number) {
    setSegments((current) =>
      current.map((s, i) => (i === index ? { ...s, keep: !s.keep } : s)),
    );
  }

  /** Discards everything before `at`, splitting first if needed. */
  function discardBefore(at: number) {
    const withSplit = splitAt(segments, at);
    setSegments(withSplit.map((s) => (s.end <= at + 1e-6 ? { ...s, keep: false } : s)));
    seek(at);
  }

  // -------------------------------------------------------------- playback

  function seek(seconds: number) {
    const t = clamp(seconds, 0, duration);
    waveRef.current?.seek(t);
    waveRef.current?.reveal(t);
    setPosition(t);
  }

  /**
   * Keeps preview inside the kept audio.
   *
   * Playing straight through would include the parts being removed, which makes
   * it impossible to judge whether a cut lands well — so playback hops over any
   * discarded stretch, and the preview is exactly what Done will produce.
   */
  function onTimeUpdate(t: number) {
    setPosition(t);
    if (!playing) return;
    waveRef.current?.reveal(t);

    const inside = segments.find((s) => t >= s.start && t < s.end);
    if (inside && !inside.keep) {
      const next = segments.find((s) => s.start >= inside.end && s.keep);
      if (next) {
        waveRef.current?.seek(next.start);
      } else {
        waveRef.current?.pause();
        setPlaying(false);
      }
    }
  }

  function togglePlay() {
    const wave = waveRef.current;
    if (!wave) return;

    if (playing) {
      wave.pause();
      setPlaying(false);
      return;
    }

    // Starting inside a discarded stretch would immediately skip. Move to the
    // next kept moment *after* here rather than back to the beginning — pressing
    // play two thirds of the way in shouldn't restart the recitation.
    const ranges = keepRanges(map, duration);
    const current = wave.now();
    if (!ranges.some((r) => current >= r.start && current < r.end)) {
      const next = ranges.find((r) => r.start >= current) ?? ranges[0];
      if (next) wave.seek(next.start);
    }

    wave.setRate(SPEEDS[rateIndex]);
    wave.play();
    setPlaying(true);
  }

  function cycleSpeed() {
    const next = (rateIndex + 1) % SPEEDS.length;
    setRateIndex(next);
    waveRef.current?.setRate(SPEEDS[next]);
  }

  function jumpToCut(direction: -1 | 1) {
    const stops = [0, ...cuts, duration];
    const here = waveRef.current?.now() ?? position;
    const target =
      direction < 0
        ? [...stops].reverse().find((s) => s < here - 0.35)
        : stops.find((s) => s > here + 0.35);
    if (target !== undefined) seek(target);
  }

  function zoomBy(factor: number) {
    setPxPerSec((current) => {
      const base = current === "fit" ? fittedPxPerSec : current;
      const next = clamp(base * factor, MIN_PX_PER_SEC, MAX_PX_PER_SEC);
      return next <= fittedPxPerSec ? "fit" : next;
    });
  }

  const [fittedPxPerSec, setFittedPxPerSec] = useState(1);

  // ------------------------------------------------------------------ save

  async function save() {
    if (busy) return;
    if (!dirty) {
      onClose(false);
      return;
    }

    setBusy(true);
    setError(null);

    const res = await fetch(`/api/tracks/${track.id}/edit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ segments }),
    }).catch(() => null);

    setBusy(false);
    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Couldn't save those edits.");
      return;
    }
    onClose(true);
  }

  async function reset() {
    if (busy) return;
    setBusy(true);
    setError(null);

    const res = await fetch(`/api/tracks/${track.id}/edit`, { method: "DELETE" }).catch(
      () => null,
    );

    setBusy(false);
    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Couldn't restore the original.");
      return;
    }
    onClose(true);
  }

  const zoomed = pxPerSec !== "fit";

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-6"
      onClick={() => onClose(false)}
      role="presentation"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${track.title}`}
        className="w-full max-w-3xl rounded-t-2xl border border-border bg-surface pb-safe sm:rounded-2xl"
      >
        <div className="flex items-center justify-between px-4 py-3">
          <button
            type="button"
            onClick={() => onClose(false)}
            className="min-h-11 px-1 text-base text-muted transition hover:text-text"
          >
            Cancel
          </button>
          <span className="truncate px-3 text-sm font-medium text-muted">
            {track.title}
          </span>
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="flex min-h-11 items-center gap-1.5 px-1 text-base font-semibold text-accent transition hover:brightness-110 disabled:opacity-40"
          >
            {busy && <Loader2 size={15} className="animate-spin" />}
            Done
          </button>
        </div>

        <div className="px-4 pb-5">
          <Waveform
            trackId={track.id}
            handleRef={waveRef}
            // Both the waveform and playback come from the original, so the
            // playhead means the same thing in each.
            src={track.originalAudioUrl ?? track.audioUrl}
            peaksSource="original"
            height={140}
            pxPerSec={pxPerSec}
            onReady={(d) => {
              onReady(d);
              // Remembered so zoom steps can be relative to "whole track".
              setFittedPxPerSec((w) => (w === 1 && d > 0 ? 1 : w));
            }}
            onTimeUpdate={onTimeUpdate}
            onPinchZoom={(next) =>
              setPxPerSec(
                next <= fittedPxPerSec ? "fit" : clamp(next, MIN_PX_PER_SEC, MAX_PX_PER_SEC),
              )
            }
            overlay={(layout) => (
              <SegmentOverlay
                layout={layout}
                segments={segments}
                position={position}
                onToggle={toggleSegment}
                onScrub={seek}
                onSplitAtPoint={(t) => {
                  // Functional: this lands in the same batch as the toggle a
                  // double tap reverts, so it has to see that revert rather
                  // than the segments captured at render.
                  setSegments((current) => splitAt(current, t));
                }}
                onFitted={setFittedPxPerSec}
              />
            )}
            minimap={
              zoomed
                ? ({ durationSeconds, viewport }) => (
                    <Minimap
                      durationSeconds={durationSeconds}
                      segments={segments}
                      viewport={viewport}
                      position={position}
                      onScrub={seek}
                    />
                  )
                : undefined
            }
          />

          {/* Suggestion only appears when there's something to act on. */}
          {leadIn && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() => {
                  discardBefore(leadIn.endsAt);
                  setLeadIn(null);
                }}
                className="flex min-h-10 items-center gap-1.5 rounded-full bg-accent/15 px-3 text-xs text-accent transition hover:bg-accent/25"
              >
                <Sparkles size={12} />
                Cut {leadIn.name} before {formatTime(leadIn.endsAt)}
              </button>
            </div>
          )}

          <p className="mt-3 text-center text-sm text-muted">
            <span className="font-medium text-text">{formatTime(kept)}</span> kept
            {duration > 0 && (
              <span className="ml-1 opacity-70">of {formatTime(duration)}</span>
            )}
            {cuts.length > 0 && (
              <span className="ml-1 opacity-70">
                · {cuts.length} {cuts.length === 1 ? "cut" : "cuts"}
              </span>
            )}
          </p>

          {/* Transport. Big centre button, everything else within thumb reach. */}
          <div className="mt-3 flex items-center justify-center gap-2">
            <IconButton label="Jump to previous cut" onClick={() => jumpToCut(-1)}>
              <ChevronFirst size={19} />
            </IconButton>
            <IconButton label="Back 5 seconds" onClick={() => seek(position - NUDGE_SECONDS)}>
              <span className="text-xs font-semibold">−5s</span>
            </IconButton>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Pause preview" : "Play what will be kept"}
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-accent text-black shadow-lg transition hover:brightness-110 active:scale-95"
            >
              {playing ? <Pause size={26} /> : <Play size={26} className="ml-0.5" />}
            </button>

            <IconButton label="Forward 5 seconds" onClick={() => seek(position + NUDGE_SECONDS)}>
              <span className="text-xs font-semibold">+5s</span>
            </IconButton>
            <IconButton label="Jump to next cut" onClick={() => jumpToCut(1)}>
              <ChevronLast size={19} />
            </IconButton>
          </div>

          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={splitHere}
              className="flex min-h-12 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-black transition hover:brightness-110"
            >
              <Scissors size={16} />
              Split
            </button>

            <IconButton label="Speed" onClick={cycleSpeed}>
              <span className="text-xs font-semibold tabular-nums">
                {SPEEDS[rateIndex]}×
              </span>
            </IconButton>
            <IconButton label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
              <Minus size={17} />
            </IconButton>
            <IconButton label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
              <Plus size={17} />
            </IconButton>
          </div>

          {segments.some((s) => !s.keep) && (
            <p className="mt-3 text-center text-xs text-muted">
              Tap a greyed-out piece to bring it back.
            </p>
          )}

          {error && (
            <p role="status" className="mt-3 rounded-xl bg-red-500/10 px-4 py-3 text-center text-sm text-red-400">
              {error}
            </p>
          )}

          {track.hasEdits && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={reset}
                disabled={busy}
                className="flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm text-muted transition hover:text-text disabled:opacity-40"
              >
                <RotateCcw size={14} />
                Reset to original
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A 44px-tall control, the size a thumb hits reliably. */
function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex h-11 min-w-11 items-center justify-center rounded-xl bg-surface-2 px-2 text-muted transition hover:bg-surface-2/70 hover:text-text"
    >
      {children}
    </button>
  );
}

/** Segments, cut markers and the playhead, drawn over the waveform. */
function SegmentOverlay({
  layout,
  segments,
  position,
  onToggle,
  onScrub,
  onSplitAtPoint,
  onFitted,
}: {
  layout: WaveLayout;
  segments: Segment[];
  position: number;
  onToggle: (index: number) => void;
  onScrub: (seconds: number) => void;
  onSplitAtPoint: (seconds: number) => void;
  onFitted: (pxPerSec: number) => void;
}) {
  const { toX, toTime, durationSeconds, width } = layout;
  const lastTap = useRef(0);
  // Which piece that tap landed on. Two quick taps on *different* pieces are
  // two separate toggles, not a double tap — easy to do when pieces are narrow.
  const lastTapIndex = useRef(-1);

  // The parent needs "whole track fits the box" as a zoom baseline.
  useEffect(() => {
    if (durationSeconds > 0) onFitted(width / durationSeconds);
  }, [width, durationSeconds, onFitted]);

  return (
    <div className="absolute inset-0">
      {segments.map((segment, i) => (
        <button
          key={`${segment.start}-${i}`}
          type="button"
          aria-label={`${segment.keep ? "Discard" : "Keep"} ${formatTime(segment.start)} to ${formatTime(segment.end)}`}
          onClick={(e) => {
            const now = Date.now();
            const rect = e.currentTarget.parentElement!.getBoundingClientRect();
            const t = toTime(e.clientX - rect.left);

            // Double tap splits where you tapped; a single tap toggles the
            // piece, which is the far more common action — so the toggle
            // fires straight away and the second tap takes it back, rather
            // than every toggle waiting out the double-tap window. Both
            // updates are functional, so the revert and the split compose in
            // one batch. Toggling first and splitting second is what makes a
            // double tap leave the piece as it was; doing only the split
            // discards the whole segment, because tap one already flipped it.
            if (now - lastTap.current < 300 && lastTapIndex.current === i) {
              onToggle(i);
              onSplitAtPoint(t);
              lastTap.current = 0;
              lastTapIndex.current = -1;
              return;
            }
            lastTap.current = now;
            lastTapIndex.current = i;
            onToggle(i);
          }}
          style={{ left: toX(segment.start), width: Math.max(2, toX(segment.end) - toX(segment.start)) }}
          className={`absolute inset-y-0 border-r border-accent/60 transition last:border-r-0 ${
            segment.keep ? "bg-transparent" : "bg-bg/75"
          }`}
        />
      ))}

      {/* Cut markers sit above the segments so they stay visible either way. */}
      {segments.slice(1).map((segment, i) => (
        <div
          key={`cut-${i}`}
          style={{ left: toX(segment.start) }}
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-accent"
        />
      ))}

      <div
        style={{ left: toX(position) }}
        className="pointer-events-none absolute inset-y-0 w-0.5 bg-text"
      />

      {/* Scrub layer beneath the segment buttons, for the gaps between them. */}
      <div
        className="absolute inset-0 -z-10"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          onScrub(toTime(e.clientX - rect.left));
        }}
      />
    </div>
  );
}

/** The whole track at a glance, with the visible window marked. */
function Minimap({
  durationSeconds,
  segments,
  viewport,
  position,
  onScrub,
}: {
  durationSeconds: number;
  segments: Segment[];
  viewport: { start: number; end: number };
  position: number;
  onScrub: (seconds: number) => void;
}) {
  const pct = (s: number) => `${(s / durationSeconds) * 100}%`;

  return (
    <div
      role="presentation"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onScrub(((e.clientX - rect.left) / rect.width) * durationSeconds);
      }}
      className="relative h-8 cursor-pointer overflow-hidden rounded-lg bg-surface-2"
    >
      {segments.map((segment, i) => (
        <div
          key={i}
          style={{ left: pct(segment.start), width: pct(segment.end - segment.start) }}
          className={`absolute inset-y-0 ${segment.keep ? "bg-accent/30" : "bg-transparent"}`}
        />
      ))}

      <div
        style={{ left: pct(viewport.start), width: pct(Math.max(0, viewport.end - viewport.start)) }}
        className="pointer-events-none absolute inset-y-0 rounded border-2 border-text/80"
      />
      <div
        style={{ left: pct(position) }}
        className="pointer-events-none absolute inset-y-0 w-px bg-text"
      />
    </div>
  );
}
