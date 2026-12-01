"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import DiscardPrompt from "@/components/discard-prompt";
import {
  Check,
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
  Trash2,
  Undo2,
} from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import Waveform, { type WaveLayout, type WaveformHandle } from "@/components/waveform";
import {
  MIN_SEGMENT_SECONDS,
  editedDuration,
  excludeWhere,
  keepRanges,
  parseEditMap,
  splitAt,
  splitPoints,
  toEditedTime,
  toOriginalTime,
  wholeTrack,
  type KeepRange,
  type Segment,
} from "@/lib/edit-map";
import {
  applyCleanup,
  cleanupSeconds,
  piecesRemoved,
  planCleanup,
  type CleanupPiece,
} from "@/lib/track-cleanup";
import { formatTime, type PlayerTrack } from "@/lib/types";

/** Cycled by the speed button — fast for hunting, slow for placing a cut. */
const SPEEDS = [1, 1.5, 2, 0.5] as const;

const NUDGE_SECONDS = 5;
const MIN_PX_PER_SEC = 0;
const MAX_PX_PER_SEC = 60;
const ZOOM_STEP = 1.6;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/**
 * Segments plus the stack that can put them back.
 *
 * Held in a reducer rather than two `useState`s so recording history *is* how a
 * change is made — there's no call site that could edit the segments and forget
 * to push the previous value, and no updater with a side effect in it that
 * React could run twice. `change` returning the same array (a split too close
 * to a boundary, deleting something already deleted) is not an edit and doesn't
 * earn an undo step, so the button never sits there doing nothing.
 */
type EditState = { segments: Segment[]; history: Segment[][] };

type EditAction =
  | { type: "load"; segments: Segment[] }
  | { type: "change"; change: (current: Segment[]) => Segment[] }
  | { type: "undo" };

function editReducer(state: EditState, action: EditAction): EditState {
  switch (action.type) {
    case "load":
      // Opening the sheet is not an edit, so it starts a fresh stack.
      return { segments: action.segments, history: [] };

    case "change": {
      const next = action.change(state.segments);
      if (next === state.segments) return state;
      return { segments: next, history: [...state.history, state.segments] };
    }

    case "undo": {
      const previous = state.history.at(-1);
      if (!previous) return state;
      return { segments: previous, history: state.history.slice(0, -1) };
    }
  }
}

/**
 * Splits a recitation into segments and drops the ones you don't want.
 *
 * Select then delete, the way a video editor works: tap a piece to select it,
 * then hit delete to take it out. Removing an intro and removing a cough in the
 * middle are the same pair of actions, so there's nothing extra to learn for
 * either. Selecting is view-only — nothing changes until delete is pressed.
 *
 * Deleting is one-way from the timeline — a deleted piece is inert and can't be
 * tapped back to life. Undo is the way back, and it covers splits and the
 * lead-in suggestion too. See `excludeWhere` for the single definition of
 * exclusion, and `editReducer` for why history can't miss a step.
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
  // Paused, never stopped: stop() empties the queue and the saved resume
  // position, and from Now Playing that unmounted the menu this was opened
  // from, closing it the moment it opened.
  const { isPlaying: appIsPlaying, toggle: toggleAppPlayback } = usePlayer();

  const [duration, setDuration] = useState(0);
  const [{ segments, history }, dispatch] = useReducer(editReducer, {
    segments: [],
    history: [],
  });
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rateIndex, setRateIndex] = useState(0);
  const [pxPerSec, setPxPerSec] = useState<number | "fit">("fit");

  /**
   * The selected piece, identified by its start offset rather than its index.
   * Splitting renumbers the list, so an index would quietly point at a
   * different piece afterwards; a start offset is unique and stays put.
   */
  const [selectedStart, setSelectedStart] = useState<number | null>(null);

  /**
   * Double-tap bookkeeping: when the last tap landed and which piece it hit.
   *
   * Lives here rather than in the overlay because the overlay only renders once
   * the waveform has a measured width, so it unmounts and remounts as the
   * layout settles just after opening. Held there, a double tap made straight
   * away lost its first tap and registered as two selections instead of a
   * split. The parent doesn't remount, so the gesture survives.
   */
  const tapRef = useRef({ at: 0, index: -1 });

  /**
   * What the audio says isn't the surah, and which of it is ticked.
   *
   * Held apart from `segments` on purpose: nothing here touches the edit until
   * "Remove" is pressed, so opening the list and closing it again is free.
   * Chosen pieces are tracked by index into `plan`, which never changes once
   * detection has answered.
   */
  const [plan, setPlan] = useState<CleanupPiece[] | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [showCleanup, setShowCleanup] = useState(false);
  /**
   * Whether detection is still running, or gave up.
   *
   * Not cosmetic. Recognising the words means transcribing the whole
   * recording, which is half a minute on a long one — and while that was
   * silent, "no chip yet" and "no chip ever" looked identical, on the phone
   * and in testing. See the cache in the sections route for what that hid.
   */
  const [detecting, setDetecting] = useState(true);
  const [detectFailed, setDetectFailed] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Two players at once is just noise, so whatever the app was playing stops
   * the moment this opens. The editor has its own audio element.
   */
  useEffect(() => {
    if (appIsPlaying) toggleAppPlayback();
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
    dispatch({
      type: "load",
      segments: stored.segments.length > 0 ? stored.segments : wholeTrack(seconds),
    });
  }

  // ------------------------------------------------------------- detection

  /**
   * Asks the audio what in this recording isn't the surah.
   *
   * Two sources, because they answer different halves and neither can do the
   * other's job: the sections endpoint recognises the *words* (which is the
   * only way to tell Al-Fatihah from the surah — both are recitation, so no
   * amount of silence detection separates them), and the silence scan finds
   * the rukuh and sujood, where nothing is said at all.
   *
   * `minSeconds=2` deliberately asks for more gaps than are worth listing: the
   * planner only offers the long ones as rows of their own, but uses a short
   * pause sitting on a cut's boundary to grow that cut over it, so removing a
   * Fatihah doesn't leave the silence that followed it behind.
   *
   * Neither failing is worth an error — the editor works by hand regardless,
   * and this is a suggestion.
   */
  useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetch(`/api/tracks/${track.id}/sections`).then((r) => r.json()),
      fetch(`/api/tracks/${track.id}/silences?minSeconds=2`)
        .then((r) => r.json())
        .catch(() => ({ gaps: [] })),
    ])
      .then(([detected, quiet]) => {
        if (cancelled) return;

        const pieces = planCleanup({
          sections: detected.sections ?? [],
          fatihahRanges: detected.fatihahRanges ?? [],
          gaps: quiet.gaps ?? [],
          // The endpoint measures the original, which is the timeline every
          // offset in this sheet is in. Falling back to the waveform's reading
          // would be a different number the moment the track has been edited.
          durationSeconds: detected.durationSeconds || quiet.durationSeconds || 0,
          surahNumber: detected.surahNumber ?? track.surahNumber,
        });

        setPlan(pieces);
        setChosen(
          new Set(pieces.flatMap((p, i) => (p.removeByDefault ? [i] : []))),
        );
        setDetecting(false);
      })
      .catch(() => {
        if (cancelled) return;
        setDetecting(false);
        setDetectFailed(true);
      });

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
  const keptRanges = useMemo(
    () => (duration > 0 ? keepRanges(map, duration) : []),
    [map, duration],
  );
  const kept = duration > 0 ? editedDuration(map, duration) : 0;
  // Changed since the sheet opened — not "has a cut", which was true from the
  // first moment on any recitation already edited (the import's own trim or
  // Fatihah cut included), so Done re-rendered the file and reset the player
  // to 0:00 with nothing touched.
  const changed = history.length > 0;
  const anyCut = segments.some((s) => !s.keep);
  const [askDiscard, setAskDiscard] = useState(false);
  const chosenPieces = useMemo(
    () => (plan ?? []).filter((_, i) => chosen.has(i)),
    [plan, chosen],
  );
  // Read off the segments rather than latched when the button was pressed, so
  // undo brings the offer back with the audio.
  const cleanedUp = piecesRemoved(segments, chosenPieces);

  function splitHere() {
    const at = waveRef.current?.now() ?? position;
    if (splitAt(segments, at) === segments) {
      setError(`Too close to an existing cut — needs ${MIN_SEGMENT_SECONDS}s either side.`);
      return;
    }
    setError(null);
    dispatch({ type: "change", change: (current) => splitAt(current, at) });
  }

  /** Takes the selected piece out of the recitation. */
  function deleteSelected() {
    if (selectedStart === null) return;
    dispatch({
      type: "change",
      change: (current) =>
        excludeWhere(current, (s) => Math.abs(s.start - selectedStart) < 1e-6),
    });
    setSelectedStart(null);
  }

  /**
   * Takes out everything ticked in the cleanup list, in one go.
   *
   * Runs through the same `splitAt`/`excludeWhere` as the delete button, so a
   * cleanup and a hand-made deletion leave exactly the same thing in `editMap`
   * — and because it's a single dispatch, one undo takes the whole thing back
   * rather than needing one press per piece.
   */
  function removeChosen(pieces: CleanupPiece[]) {
    if (pieces.length === 0) return;

    dispatch({ type: "change", change: (current) => applyCleanup(current, pieces) });
    setSelectedStart(null);
    setShowCleanup(false);
    seek(pieces[0].start);
  }

  function undo() {
    dispatch({ type: "undo" });
    // The piece that comes back may not be the one that was selected, and a
    // selection pointing at a start offset that no longer exists would leave
    // the delete button armed over nothing.
    setSelectedStart(null);
    setError(null);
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
    // The end of the file is in no segment, so nothing below stopped it and
    // the button stayed on Pause; it took two taps to hear it again.
    if (duration > 0 && t >= duration - 0.05) {
      setPlaying(false);
      return;
    }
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
    if (!changed || (!anyCut && !track.hasEdits)) {
      onClose(false);
      return;
    }
    // Every cut taken back out: that is the original, which the route
    // refuses as a no-op edit — so restore it, which is what was asked.
    if (!anyCut) {
      await reset();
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
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6"
      // An outside tap with cuts made asks first — see DiscardPrompt.
      onClick={() => (changed && !busy ? setAskDiscard(true) : onClose(false))}
      role="presentation"
    >
      {/* Its own layer, fading in under the panel as it rises, like every
          other sheet (bottom-sheet.tsx): this dialog arrived in one frame. */}
      <div aria-hidden className="sheet-dim-in absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${track.title}`}
        className="sheet-rise relative w-full max-w-3xl rounded-t-2xl border border-border bg-surface pb-safe sm:rounded-2xl"
      >
        {askDiscard && (
          <DiscardPrompt flush onKeep={() => setAskDiscard(false)} onDiscard={() => onClose(false)} />
        )}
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
            // Collapses the strip onto what will actually be produced: a
            // deleted piece takes no width, and the rest closes over it.
            timeline={keptRanges}
            overlay={(layout) => (
              <SegmentOverlay
                layout={layout}
                segments={segments}
                position={position}
                selectedStart={selectedStart}
                onSelect={setSelectedStart}
                tapRef={tapRef}
                onScrub={seek}
                onSplitAtPoint={(t) => {
                  // The reducer reads the segments as they are when it runs,
                  // not as they were at render — the double-tap path depends
                  // on that.
                  dispatch({ type: "change", change: (current) => splitAt(current, t) });
                  // The selected piece has just become two; leaving the
                  // selection on the first half would put the delete button
                  // over something the user didn't aim at.
                  setSelectedStart(null);
                }}
                onFitted={setFittedPxPerSec}
              />
            )}
            minimap={
              zoomed
                ? ({ shownDurationSeconds, viewport }) => (
                    <Minimap
                      shownDurationSeconds={shownDurationSeconds}
                      keptRanges={keptRanges}
                      viewport={viewport}
                      position={position}
                      onScrub={seek}
                    />
                  )
                : undefined
            }
          />

          {/* Says so while it's thinking, rather than leaving a gap that reads
              the same as having found nothing. */}
          {detecting && (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-muted">
              <Loader2 size={12} className="animate-spin" />
              Listening for what isn&apos;t the surah…
            </p>
          )}

          {detectFailed && (
            <p className="mt-3 text-center text-xs text-muted">
              Couldn&apos;t check what isn&apos;t the surah. Editing by hand
              still works.
            </p>
          )}

          {/* Suggestion only appears when there's something to act on. */}
          {plan && plan.length > 0 && !cleanedUp && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() => setShowCleanup(true)}
                className="flex min-h-10 items-center gap-1.5 rounded-full bg-accent/15 px-3 text-xs text-accent transition hover:bg-accent/25"
              >
                <Sparkles size={12} />
                {chosenPieces.length > 0
                  ? `Keep only the recitation — takes out ${
                      chosenPieces.length
                    } ${chosenPieces.length === 1 ? "piece" : "pieces"}, ${formatTime(
                      cleanupSeconds(chosenPieces),
                    )}`
                  : `${plan.length} ${plan.length === 1 ? "piece" : "pieces"} to review`}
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

          {/* Wraps: Delete joins this row only when something is selected, and
              five full-size targets don't fit a 375px phone on one line. */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={splitHere}
              className="flex min-h-12 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-black transition hover:brightness-110"
            >
              <Scissors size={16} />
              Split
            </button>

            {/* The only way back from a delete, so it stays put as long as
                there's anything to undo — not tied to the selection. */}
            {history.length > 0 && (
              <IconButton label="Undo" onClick={undo}>
                <Undo2 size={17} />
              </IconButton>
            )}

            {/* Only appears with something selected, so there's no armed
                delete sitting on the toolbar waiting to be hit by accident. */}
            {selectedStart !== null && (
              <button
                type="button"
                onClick={deleteSelected}
                aria-label="Delete selected piece"
                className="flex min-h-12 items-center gap-2 rounded-xl bg-red-500/15 px-5 text-sm font-semibold text-red-400 transition hover:bg-red-500/25"
              >
                <Trash2 size={16} />
                Delete
              </button>
            )}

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

          {selectedStart !== null && (
            <p className="mt-3 text-center text-xs text-muted">
              Delete removes that piece. Undo puts it back.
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

      {showCleanup && plan && (
        <CleanupSheet
          pieces={plan}
          chosen={chosen}
          onToggle={(index) =>
            setChosen((current) => {
              const next = new Set(current);
              if (!next.delete(index)) next.add(index);
              return next;
            })
          }
          onPreview={(at) => {
            seek(at);
            setShowCleanup(false);
          }}
          onRemove={() => removeChosen(chosenPieces)}
          onClose={() => setShowCleanup(false)}
        />
      )}
    </div>
  );
}

/** What each kind of piece is, in the words someone reviewing it would use. */
const PIECE_HINTS: Record<CleanupPiece["kind"], string> = {
  fatihah: "Recited to open a rakah",
  "long-fatihah": "Too long to be only Al-Fatihah — listen before removing",
  "other-surah": "A different surah — splitting may suit this better",
  unidentified: "Matched nothing in the Qur'an — takbir, dua or talking",
  gap: "Nothing being recited",
};

/**
 * The review list: everything the audio says isn't the surah, with a tick.
 *
 * A list rather than a single "clean it up" button because the two kinds of
 * mistake here are not equal. Leaving a Fatihah in is an annoyance; deleting a
 * stretch of real recitation that merely transcribed badly is unrecoverable
 * without starting from the original again. So the pieces that are
 * demonstrably not the surah arrive ticked, the ones that are only probably
 * not arrive unticked, and both are one tap from the other.
 */
function CleanupSheet({
  pieces,
  chosen,
  onToggle,
  onPreview,
  onRemove,
  onClose,
}: {
  pieces: CleanupPiece[];
  chosen: Set<number>;
  onToggle: (index: number) => void;
  onPreview: (seconds: number) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const picked = pieces.filter((_, i) => chosen.has(i));

  return (
    <BottomSheet title="What isn't the surah" onClose={onClose}>
      <p className="px-5 pb-3 text-xs text-muted">
        Read off the recitation itself. Ticked pieces come out; what&apos;s left
        joins up, so a surah picked back up in the next rakah plays straight
        through. Nothing is saved until you press Done.
      </p>

      <ul>
        {pieces.map((piece, i) => {
          const ticked = chosen.has(i);
          return (
            <li key={`${piece.start}-${piece.end}`} className="flex items-center">
              <button
                type="button"
                role="checkbox"
                aria-checked={ticked}
                onClick={() => onToggle(i)}
                className="flex min-h-14 flex-1 items-center gap-3 px-5 text-left transition hover:bg-surface-2/60"
              >
                <span
                  aria-hidden
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
                    ticked
                      ? "border-accent bg-accent text-black"
                      : "border-border bg-transparent"
                  }`}
                >
                  {ticked && <Check size={13} strokeWidth={3} />}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-text">
                    {piece.label}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {PIECE_HINTS[piece.kind]}
                  </span>
                </span>

                <span className="shrink-0 text-right font-mono text-xs tabular-nums text-muted">
                  <span className="block">{formatTime(piece.start)}</span>
                  <span className="block opacity-70">
                    {formatTime(piece.end - piece.start)} long
                  </span>
                </span>
              </button>

              {/* Listening to it is the only way to be sure, and it's the
                  question the list is asking. Closes the sheet onto the
                  waveform at that moment rather than playing underneath it. */}
              <button
                type="button"
                onClick={() => onPreview(piece.start)}
                aria-label={`Go to ${piece.label} at ${formatTime(piece.start)}`}
                className="mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-text"
              >
                <Play size={15} />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="flex gap-2 px-5 pt-3 pb-2">
        <button
          type="button"
          onClick={onRemove}
          disabled={picked.length === 0}
          className="min-h-12 flex-1 rounded-xl bg-accent px-4 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
        >
          {picked.length === 0
            ? "Nothing ticked"
            : `Take out ${picked.length} ${picked.length === 1 ? "piece" : "pieces"} · ${formatTime(
                cleanupSeconds(picked),
              )}`}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="min-h-12 rounded-xl px-4 text-sm text-muted transition hover:text-text"
        >
          Cancel
        </button>
      </div>
    </BottomSheet>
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
  selectedStart,
  onSelect,
  tapRef,
  onScrub,
  onSplitAtPoint,
  onFitted,
}: {
  layout: WaveLayout;
  segments: Segment[];
  position: number;
  selectedStart: number | null;
  onSelect: (start: number | null) => void;
  /** Owned by the parent so it outlives this component's remounts. */
  tapRef: React.RefObject<{ at: number; index: number }>;
  onScrub: (seconds: number) => void;
  onSplitAtPoint: (seconds: number) => void;
  onFitted: (pxPerSec: number) => void;
}) {
  const { toX, toTime, shownDurationSeconds, width } = layout;

  // The parent needs "the whole strip fits the box" as a zoom baseline, which
  // is what's shown rather than the recording — they differ once pieces go.
  useEffect(() => {
    if (shownDurationSeconds > 0) onFitted(width / shownDurationSeconds);
  }, [width, shownDurationSeconds, onFitted]);

  return (
    <div className="absolute inset-0">
      {segments.map((segment, i) => {
        // A deleted piece has no width on a collapsed strip, so there is
        // nothing to draw and nothing to aim at. Undo is what brings it back.
        if (!segment.keep) return null;

        const selected =
          selectedStart !== null && Math.abs(segment.start - selectedStart) < 1e-6;

        return (
          <button
            key={`${segment.start}-${i}`}
            type="button"
            aria-label={`${selected ? "Selected: " : ""}${formatTime(segment.start)} to ${formatTime(segment.end)}`}
            aria-pressed={selected}
            onClick={(e) => {
              const now = Date.now();
              const rect = e.currentTarget.parentElement!.getBoundingClientRect();
              const t = toTime(e.clientX - rect.left);

              // Double tap splits where you tapped. Selecting on the first tap
              // is view-only — it never touches `segments` — so unlike the old
              // toggle there is nothing for the second tap to take back, and
              // the split can't land on a piece the first tap already changed.
              // The split goes through the reducer, which reads the segments as
              // they are when it runs, and the second tap still has to be the
              // same piece, so two quick taps on neighbouring pieces remain two
              // separate selections rather than a split.
              const tap = tapRef.current;
              if (now - tap.at < 300 && tap.index === i) {
                onSplitAtPoint(t);
                tap.at = 0;
                tap.index = -1;
                return;
              }
              tap.at = now;
              tap.index = i;
              onSelect(selected ? null : segment.start);
            }}
            style={{ left: toX(segment.start), width: Math.max(2, toX(segment.end) - toX(segment.start)) }}
            className={`absolute inset-y-0 border-r border-accent/60 transition last:border-r-0 ${
              selected ? "bg-accent/15 ring-2 ring-inset ring-accent" : "bg-transparent"
            }`}
          />
        );
      })}

      {/* Cut markers sit above the segments so they stay visible either way.
          Only kept pieces get one, and not the first: on a collapsed strip a
          deleted piece's boundaries land on the same x as its neighbour's, so
          drawing every boundary would stack markers on top of each other. What
          is left is exactly the seams you can hear. */}
      {segments
        .filter((s) => s.keep)
        .slice(1)
        .map((segment, i) => (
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

/**
 * The whole strip at a glance, with the visible window marked.
 *
 * Works in the same collapsed space as the waveform above it — the viewport box
 * is placed from offsets the waveform reported, so if this measured the
 * original instead, the box would sit somewhere the strip isn't.
 */
function Minimap({
  shownDurationSeconds,
  keptRanges,
  viewport,
  position,
  onScrub,
}: {
  shownDurationSeconds: number;
  keptRanges: KeepRange[];
  viewport: { start: number; end: number };
  position: number;
  onScrub: (seconds: number) => void;
}) {
  /** Original seconds in, fraction across the collapsed strip out. */
  const at = (s: number) =>
    shownDurationSeconds > 0 ? toEditedTime(keptRanges, s) / shownDurationSeconds : 0;
  const pct = (fraction: number) => `${fraction * 100}%`;

  return (
    <div
      role="presentation"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onScrub(
          toOriginalTime(
            keptRanges,
            ((e.clientX - rect.left) / rect.width) * shownDurationSeconds,
          ),
        );
      }}
      className="relative h-8 cursor-pointer overflow-hidden rounded-lg bg-surface-2"
    >
      {/* Everything on a collapsed strip is kept audio, so this is one band. */}
      <div className="absolute inset-0 bg-accent/30" />

      <div
        style={{
          left: pct(at(viewport.start)),
          width: pct(Math.max(0, at(viewport.end) - at(viewport.start))),
        }}
        className="pointer-events-none absolute inset-y-0 rounded border-2 border-text/80"
      />
      <div
        style={{ left: pct(at(position)) }}
        className="pointer-events-none absolute inset-y-0 w-px bg-text"
      />
    </div>
  );
}
