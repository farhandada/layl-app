"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Pause, Play, Scissors, Trash2, X } from "lucide-react";
import DiscardPrompt from "@/components/discard-prompt";
import { AyahField, Field, SurahField } from "@/components/metadata-fields";
import Waveform, { type WaveformHandle } from "@/components/waveform";
import { SURAH_NAMES } from "@/lib/surahs";
import { formatTime, type PlayerTrack } from "@/lib/types";

/**
 * Cuts one recording into a track per surah.
 *
 * Mirrors MIN_SEGMENT_SECONDS in lib/audio-split.ts, which is the real
 * authority — this copy only exists to refuse a bad cut before it costs a
 * round trip. That module can't be imported here: it spawns ffmpeg.
 */
const MIN_SEGMENT_SECONDS = 5;

type Piece = {
  startSeconds: number;
  title: string;
  surahNumber: string;
  ayahStart: string;
  ayahEnd: string;
};

function blankPiece(startSeconds: number): Piece {
  return {
    startSeconds,
    title: "",
    surahNumber: "",
    ayahStart: "",
    ayahEnd: "",
  };
}

/**
 * Splits a recitation that runs through more than one surah.
 *
 * The audio here is a plain element rather than the app's player: this is
 * scrubbing to find a cut, not listening, and hijacking the queue to do it
 * would interrupt whatever is actually playing.
 */
export default function TrackSplitDialog({
  track,
  onClose,
}: {
  track: PlayerTrack;
  onClose: (split: boolean) => void;
}) {
  const waveRef = useRef<WaveformHandle | null>(null);

  const [duration, setDuration] = useState(track.durationSeconds || 0);
  const [position, setPosition] = useState(0);
  const [pieces, setPieces] = useState<Piece[]>([
    {
      startSeconds: 0,
      title: track.title,
      surahNumber: track.surahNumber ? String(track.surahNumber) : "",
      ayahStart: track.ayahStart ? String(track.ayahStart) : "",
      ayahEnd: track.ayahEnd ? String(track.ayahEnd) : "",
    },
  ]);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askDiscard, setAskDiscard] = useState(false);

  // A cut placed, or the one piece's labels touched. Scrubbing alone isn't a
  // change worth asking about.
  const dirty =
    pieces.length > 1 ||
    pieces[0].title !== track.title ||
    pieces[0].surahNumber !== (track.surahNumber ? String(track.surahNumber) : "") ||
    pieces[0].ayahStart !== (track.ayahStart ? String(track.ayahStart) : "") ||
    pieces[0].ayahEnd !== (track.ayahEnd ? String(track.ayahEnd) : "");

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

  /** End of piece i — the next piece's start, or the end of the recording. */
  function endOf(i: number): number {
    return pieces[i + 1]?.startSeconds ?? duration;
  }

  function seek(seconds: number) {
    const clamped = Math.max(0, Math.min(seconds, duration));
    waveRef.current?.seek(clamped);
    setPosition(clamped);
  }

  /**
   * Splits whichever piece the playhead is inside. The earlier half keeps its
   * labels — it's the same recitation it was a moment ago — and the new half
   * starts blank.
   */
  function cutHere() {
    setError(null);
    const at = Number(position.toFixed(3));

    const index = pieces.findLastIndex((p) => p.startSeconds <= at);
    if (index < 0) return;

    const start = pieces[index].startSeconds;
    const end = endOf(index);

    if (at - start < MIN_SEGMENT_SECONDS || end - at < MIN_SEGMENT_SECONDS) {
      setError(
        `A cut has to leave at least ${MIN_SEGMENT_SECONDS}s on each side. Move the playhead further in.`,
      );
      return;
    }

    setPieces((current) => {
      const next = [...current];
      next.splice(index + 1, 0, blankPiece(at));
      return next;
    });
  }

  function removeCut(index: number) {
    // Index 0 isn't a cut, it's the start of the recording.
    if (index === 0) return;
    setError(null);
    setPieces((current) => current.filter((_, i) => i !== index));
  }

  function update(index: number, patch: Partial<Piece>) {
    setPieces((current) =>
      current.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    );
  }

  /** Picking a surah names the piece, which is what the title is for. */
  function chooseSurah(index: number, value: string) {
    const name = value ? SURAH_NAMES[Number(value) - 1] : "";
    update(index, {
      surahNumber: value,
      ...(name ? { title: name } : {}),
    });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || pieces.length < 2) return;

    setBusy(true);
    setError(null);

    const res = await fetch(`/api/tracks/${track.id}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        segments: pieces.map((p) => ({
          startSeconds: p.startSeconds,
          title: p.title.trim() || "Untitled",
          surahNumber: p.surahNumber ? Number(p.surahNumber) : null,
          ayahStart: p.ayahStart ? Number(p.ayahStart) : null,
          ayahEnd: p.ayahEnd ? Number(p.ayahEnd) : null,
        })),
      }),
    }).catch(() => null);

    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Could not split this recitation.");
      setBusy(false);
      return;
    }

    setBusy(false);
    onClose(true);
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6"
      // An outside tap with cuts placed asks first — see DiscardPrompt.
      onClick={() => (dirty && !busy ? setAskDiscard(true) : onClose(false))}
      role="presentation"
    >
      {/* Its own layer, fading in under the panel as it rises, like every
          other sheet (bottom-sheet.tsx): this dialog arrived in one frame. */}
      <div aria-hidden className="sheet-dim-in absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Split ${track.title}`}
        className="sheet-rise relative max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 pb-safe sm:rounded-2xl"
      >
        {askDiscard && (
          <DiscardPrompt onKeep={() => setAskDiscard(false)} onDiscard={() => onClose(false)} />
        )}
        <div className="mb-1 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Split into separate tracks</h2>
          <button
            onClick={() => onClose(false)}
            aria-label="Close"
            className="rounded-full p-1.5 text-muted transition hover:text-text"
          >
            <X size={18} />
          </button>
        </div>
        <p className="mb-4 text-xs text-muted">
          Cut where each surah ends. Each piece becomes a track.
        </p>

        {/* Seeing the pause you're cutting at beats guessing from a timestamp. */}
        <Waveform
          trackId={track.id}
          handleRef={waveRef}
          src={track.audioUrl}
          onReady={setDuration}
          onTimeUpdate={setPosition}
          overlay={({ durationSeconds, width }) => (
            <div
              className="absolute inset-0 cursor-pointer"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                seek(((e.clientX - rect.left) / width) * durationSeconds);
              }}
            >
              {pieces.slice(1).map((p, i) => (
                <div
                  key={i}
                  style={{ left: (p.startSeconds / durationSeconds) * width }}
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent"
                />
              ))}
            </div>
          )}
        />

        <div className="mt-2 flex items-center justify-between gap-3">
          {/* The waveform no longer carries its own transport — the editor has
              a richer one — so this dialog supplies the bit it needs. */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const wave = waveRef.current;
                if (!wave) return;
                if (wave.isPlaying()) {
                  wave.pause();
                  setPlaying(false);
                } else {
                  wave.play();
                  setPlaying(true);
                }
              }}
              aria-label={playing ? "Pause" : "Play"}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 transition hover:bg-surface-2/70"
            >
              {playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
            </button>
            <span className="font-mono text-xs text-muted tabular-nums">
              {formatTime(position)} / {formatTime(duration)}
            </span>
          </div>

          <button
            type="button"
            onClick={cutHere}
            className="flex items-center gap-1.5 rounded-lg bg-surface-2 px-3 py-1.5 text-sm transition hover:bg-surface-2/70"
          >
            <Scissors size={14} />
            Cut at playhead
          </button>
        </div>

        <form onSubmit={onSubmit} className="mt-4 space-y-3">
          {pieces.map((piece, i) => (
            <div key={i} className="rounded-xl border border-border p-3">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => seek(piece.startSeconds)}
                  className="font-mono text-xs text-muted tabular-nums transition hover:text-text"
                >
                  {i + 1}. {formatTime(piece.startSeconds)} –{" "}
                  {formatTime(endOf(i))}
                </button>
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => removeCut(i)}
                    aria-label={`Remove cut at ${formatTime(piece.startSeconds)}`}
                    className="rounded-full p-1 text-muted transition hover:text-red-400"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <Field label="Title">
                  <input
                    value={piece.title}
                    onChange={(e) => update(i, { title: e.target.value })}
                    className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm focus:border-accent focus:outline-none"
                  />
                </Field>
                <SurahField
                  value={piece.surahNumber}
                  onChange={(v) => chooseSurah(i, v)}
                />
                <AyahField
                  surah={piece.surahNumber}
                  start={piece.ayahStart}
                  end={piece.ayahEnd}
                  onStart={(v) => update(i, { ayahStart: v })}
                  onEnd={(v) => update(i, { ayahEnd: v })}
                />
              </div>
            </div>
          ))}

          {pieces.length > 1 && (
            <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
              This replaces “{track.title}” with {pieces.length} tracks. Cuts are
              nudged onto the nearest pause so nothing gets clipped mid-word, and
              playlists and favourites follow the first piece.
            </p>
          )}

          {error && (
            <p
              role="status"
              className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-400"
            >
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={busy || pieces.length < 2}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {busy
                ? "Splitting…"
                : pieces.length < 2
                  ? "Add a cut to split"
                  : `Split into ${pieces.length} tracks`}
            </button>
            <button
              type="button"
              onClick={() => onClose(false)}
              className="rounded-xl px-4 py-3 text-sm text-muted transition hover:text-text"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
