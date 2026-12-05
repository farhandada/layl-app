"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  AudioLines,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Info,
  Loader2,
  Pause,
  Pencil,
  Play,
  Scissors,
  Trash2,
} from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { usePlayer } from "@/components/player-provider";
import ReciterAvatar from "@/components/reciter-avatar";
import { pictureSrc } from "@/lib/picture-src";
import SurahArabic from "@/components/surah-arabic";
import { parseEditMap, wholeTrack } from "@/lib/edit-map";
import type { AyahTiming, TimingMethod } from "@/lib/ayah-timeline";
import {
  buildRecordingMap,
  keptSeconds,
  moveEdge,
  segmentsFromPieces,
  type Piece,
} from "@/lib/recording-map";
import { formatTime, trackDisplayTitle, type PlayerTrack } from "@/lib/types";

/**
 * Review: what a recording was heard as, what's in it, and what's cut — in
 * one place, each piece playable so a label can be checked by ear rather than
 * taken on trust.
 *
 * Built in Nov 2026 because the user said of uploads, plainly, "I can't trust
 * the output". The trim sheet showed a grey waveform with no labels and
 * "Listening for what isn't the surah…" for minutes (it transcribed the
 * whole recording on every open, on the e2-micro); naming, trimming and
 * splitting were three different screens; and nothing let a piece be heard
 * on its own. This reads the ayah timeline the import already measured (see
 * lib/recording-map.ts), so it opens in a moment, and every judgement it
 * shows has a play button beside it. The hand editor stays one tap away for
 * anything the map can't express.
 */

type MapResponse = {
  mappingSoon?: boolean;
  ayahCount: number | null;
  timeline: {
    method: TimingMethod;
    surahNumber: number;
    coverage: number;
    timings: AyahTiming[];
  } | null;
  label: {
    surahNumber: number | null;
    surahName: string | null;
    needsReview: boolean;
    detectionMethod: string | null;
  };
};

type Loaded = { map: MapResponse; durationSeconds: number; peaks: number[] };

/** Seconds of context either side when hearing a join. */
const JOIN_CONTEXT_SECONDS = 3;

export default function ReviewSheet({
  track,
  onClose,
  onCutByHand,
  onFixLabel,
}: {
  track: PlayerTrack;
  /** `changed` when an edit was saved, so the caller can refresh. */
  onClose: (changed: boolean) => void;
  onCutByHand: () => void;
  onFixLabel: () => void;
}) {
  // Paused, never stopped: stop() empties the queue and the saved resume
  // position, and from Now Playing that unmounted the menu this was opened
  // from, closing it the moment it opened.
  const { isPlaying: appIsPlaying, toggle: toggleAppPlayback } = usePlayer();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [pieces, setPieces] = useState<Piece[] | null>(null);
  const [initial, setInitial] = useState<string>("");
  const [tuning, setTuning] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audio = useListen(track.originalAudioUrl ?? track.audioUrl);

  // Two players at once is noise; the review has its own.
  useEffect(() => {
    if (appIsPlaying) toggleAppPlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escape takes off the top layer only. It used to close the whole review
  // from anywhere, so with "Adjust the cut" open it dropped the edges just
  // moved with no word (found adding a real import, Nov 23 2026). Read
  // through a ref so the listener isn't re-bound on every edge nudge.
  const escapeRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") escapeRef.current();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/tracks/${track.id}/map`).then((r) => (r.ok ? r.json() : Promise.reject())),
      // Peaks of the original carry its length, which is the frame every
      // offset here is in; the track's own duration is the edited one.
      fetch(`/api/tracks/${track.id}/peaks?source=original`).then((r) =>
        r.ok ? r.json() : Promise.reject(),
      ),
    ])
      .then(([map, peaks]: [MapResponse, { peaks: number[]; durationSeconds: number }]) => {
        if (cancelled) return;
        const durationSeconds = peaks.durationSeconds || track.durationSeconds;
        const stored = parseEditMap(track.editMap).segments;
        const built = buildRecordingMap({
          durationSeconds,
          timings: map.timeline?.timings ?? [],
          method: map.timeline?.method ?? null,
          segments: stored.length ? stored : wholeTrack(durationSeconds),
        });
        setLoaded({ map, durationSeconds, peaks: peaks.peaks });
        setPieces(built);
        // What is saved now, to tell an untouched screen from an edited one.
        setInitial(JSON.stringify(segmentsFromPieces(built.map((p) => ({ ...p, cut: p.kind === "cut" })))));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [track.id, track.durationSeconds, track.editMap]);

  const dirty = pieces !== null && JSON.stringify(segmentsFromPieces(pieces)) !== initial;

  // Leaving with cuts or edges changed and not saved asks first: those are
  // listened-to decisions, and a stray swipe or Escape shouldn't cost them.
  function requestClose() {
    audio.stop();
    if (dirty) setLeaving(true);
    else onClose(false);
  }

  useEffect(() => {
    escapeRef.current = () => {
      if (tuning !== null) {
        audio.stop();
        setTuning(null);
      } else if (leaving) {
        setLeaving(false);
      } else {
        requestClose();
      }
    };
  });

  // While the worker is still mapping a fresh import, ask again now and then
  // and fill the screen in when it lands — unless something has already been
  // changed by hand, which a rebuilt map would throw away.
  const waitingForMap = Boolean(loaded?.map.mappingSoon) && !loaded?.map.timeline;
  useEffect(() => {
    if (!waitingForMap || dirty || !loaded) return;
    const id = window.setInterval(() => {
      fetch(`/api/tracks/${track.id}/map`)
        .then((r) => (r.ok ? r.json() : null))
        .then((map: MapResponse | null) => {
          if (!map?.timeline) return;
          const stored = parseEditMap(track.editMap).segments;
          const built = buildRecordingMap({
            durationSeconds: loaded.durationSeconds,
            timings: map.timeline.timings,
            method: map.timeline.method,
            segments: stored.length ? stored : wholeTrack(loaded.durationSeconds),
          });
          setLoaded({ ...loaded, map });
          setPieces(built);
          setInitial(
            JSON.stringify(segmentsFromPieces(built.map((p) => ({ ...p, cut: p.kind === "cut" })))),
          );
        })
        .catch(() => {});
    }, 15_000);
    return () => window.clearInterval(id);
  }, [waitingForMap, dirty, loaded, track.id, track.editMap]);

  async function save() {
    if (!pieces || busy) return;
    if (!dirty) {
      onClose(false);
      return;
    }
    const anyCut = pieces.some((p) => p.cut);
    // Edges moved and then everything kept, on a recitation never edited:
    // nothing to save, and the reset below would be refused ("nothing to
    // undo"), leaving the sheet stuck on an error.
    if (!anyCut && !track.hasEdits) {
      audio.stop();
      onClose(false);
      return;
    }
    setBusy(true);
    setError(null);
    // Nothing cut is the original: reset rather than "apply" an edit that is
    // no edit, which the route refuses.
    const res = await (anyCut
      ? fetch(`/api/tracks/${track.id}/edit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ segments: segmentsFromPieces(pieces) }),
        })
      : fetch(`/api/tracks/${track.id}/edit`, { method: "DELETE" })
    ).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setError(data?.error ?? "Couldn't save that. Check your signal and try again.");
      return;
    }
    audio.stop();
    onClose(true);
  }

  const map = loaded?.map ?? null;
  const duration = loaded?.durationSeconds ?? 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Review ${trackDisplayTitle(track)}`}
      className="sheet-rise fixed inset-0 z-[60] flex flex-col bg-bg pt-safe"
    >
      <header className="flex items-center px-2 py-1">
        <button
          onClick={requestClose}
          aria-label="Close review"
          className="flex h-12 w-12 items-center justify-center rounded-full text-muted transition hover:text-text"
        >
          <ChevronDown size={22} />
        </button>
        <h2 className="flex-1 text-center text-sm font-semibold">Review</h2>
        <span aria-hidden className="h-12 w-12" />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <div className="mt-1 flex items-center gap-3">
          {track.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pictureSrc(track.coverUrl)} alt="" className="h-13 w-13 shrink-0 rounded-lg object-cover" />
          ) : (
            <ReciterAvatar
              name={track.reciterName}
              src={track.reciterPhotoUrl}
              className="h-13 w-13 shrink-0 rounded-lg"
            />
          )}
          <div className="min-w-0">
            <p className="flex items-baseline gap-2 text-lg leading-tight font-extrabold tracking-tight">
              <span className="truncate">{trackDisplayTitle(track)}</span>
              <SurahArabic number={track.surahNumber} className="text-lg font-normal text-muted" />
            </p>
            <p className="truncate text-[13px] text-muted">
              {track.reciterName}
              {duration > 0 ? ` · ${formatTime(duration)} recording` : ""}
            </p>
          </div>
        </div>

        {failed && (
          <p className="mt-6 rounded-xl bg-surface px-4 py-3 text-sm text-muted">
            Couldn&rsquo;t load this recording&rsquo;s map. You can still{" "}
            <button onClick={onCutByHand} className="font-semibold text-text underline">
              cut it by hand
            </button>
            .
          </p>
        )}

        {!failed && (!pieces || !map) && (
          <p className="mt-10 flex items-center justify-center gap-2 text-sm text-muted">
            <Loader2 size={16} className="animate-spin" /> Reading the recording…
          </p>
        )}

        {pieces && map && (
          <>
            <Verdict track={track} map={map} pieces={pieces} />

            <Strip
              pieces={pieces}
              duration={duration}
              playhead={audio.playing ? audio.time : null}
              onPick={(i) => audio.toggle(`piece-${i}`, [[pieces[i].start, pieces[i].end]])}
            />

            <h3 className="mt-6 mb-2 text-base font-extrabold">What&rsquo;s in it</h3>
            <ul className="space-y-2.5">
              {pieces.map((p, i) => (
                <PieceRow
                  key={`${p.start}-${p.kind}`}
                  piece={p}
                  index={i}
                  map={map}
                  playing={audio.playing && audio.id === `piece-${i}`}
                  onPlay={() => audio.toggle(`piece-${i}`, [[p.start, p.end]])}
                  onToggle={(cut) =>
                    setPieces((list) =>
                      list ? list.map((x, j) => (j === i ? { ...x, cut } : x)) : list,
                    )
                  }
                  onAdjust={() => setTuning(i)}
                />
              ))}
            </ul>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  audio.stop();
                  onFixLabel();
                }}
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border text-sm text-muted transition active:bg-surface"
              >
                <Pencil size={16} /> Wrong surah?
              </button>
              <button
                onClick={() => {
                  audio.stop();
                  onCutByHand();
                }}
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border text-sm text-muted transition active:bg-surface"
              >
                <AudioLines size={16} /> Cut by hand
              </button>
            </div>
          </>
        )}
      </div>

      {pieces && (
        <footer className="flex items-center gap-3 border-t border-border bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <p className="min-w-0 flex-1 text-[13px] text-muted">
            {error ? (
              <span className="text-red-400">{error}</span>
            ) : (
              <>
                <b className="text-[15px] text-text tabular-nums">{formatTime(keptSeconds(pieces))}</b>{" "}
                {pieces.some((p) => p.cut) ? "after cuts" : "nothing cut"} · was{" "}
                {formatTime(duration)}
              </>
            )}
          </p>
          <button
            onClick={save}
            disabled={busy}
            className="flex min-h-12 items-center gap-2 rounded-full bg-accent px-7 text-[15px] font-bold text-black transition active:scale-[0.98] disabled:opacity-50"
          >
            {busy && <Loader2 size={16} className="animate-spin" />}
            {busy ? "Saving…" : dirty ? "Save" : "Done"}
          </button>
        </footer>
      )}

      {tuning !== null && pieces && loaded && pieces[tuning] && (
        <TuneSheet
          pieces={pieces}
          index={tuning}
          peaks={loaded.peaks}
          duration={duration}
          audio={audio}
          onChange={setPieces}
          onClose={() => {
            audio.stop();
            setTuning(null);
          }}
        />
      )}

      {leaving && (
        <BottomSheet title="Discard changes?" onClose={() => setLeaving(false)}>
          <SheetRow
            icon={<Trash2 size={18} />}
            label="Discard changes"
            danger
            onClick={() => {
              setLeaving(false);
              onClose(false);
            }}
          />
          <SheetRow label="Keep editing" onClick={() => setLeaving(false)} />
        </BottomSheet>
      )}
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ verdict

function Verdict({ track, map, pieces }: { track: PlayerTrack; map: MapResponse; pieces: Piece[] }) {
  const { timeline, label, ayahCount } = map;
  const name = label.surahName ?? track.surahName;
  const lines: { tone: "ok" | "warn" | "info"; text: React.ReactNode }[] = [];

  if (label.needsReview || !label.surahNumber) {
    lines.push({
      tone: "warn",
      text: label.surahNumber ? (
        <>Not sure it&rsquo;s <b>{name}</b> — play a piece to check</>
      ) : (
        <>Couldn&rsquo;t name the surah — listen, then tap <b>Wrong surah?</b></>
      ),
    });
  } else if (timeline && timeline.surahNumber === label.surahNumber && timeline.coverage >= 0.6) {
    lines.push({ tone: "ok", text: <>Heard as <b>{name}</b> — the words match</> });
  } else {
    lines.push({ tone: "info", text: <>Filed as <b>{name}</b></> });
  }

  if (timeline) {
    const heard = new Set(timeline.timings.map((t) => t.ayah).filter((a) => a > 0));
    const from = track.ayahStart ?? 1;
    const to = track.ayahEnd ?? ayahCount ?? Math.max(...heard);
    const expected = Math.max(0, to - from + 1);
    let found = 0;
    for (let a = from; a <= to; a++) if (heard.has(a)) found++;
    lines.push(
      found === expected
        ? { tone: "ok", text: <><b>{expected === 1 ? "The ayah" : `All ${expected} ayat`}</b> found, in order</> }
        : { tone: "warn", text: <><b>{found} of {expected}</b> ayat found — the rest weren&rsquo;t heard</> },
    );
  } else if (map.mappingSoon) {
    lines.push({
      tone: "info",
      text: <>Still working out where each ayah is — this fills in by itself in a few minutes.</>,
    });
  } else {
    lines.push({
      tone: "info",
      text: <>Not mapped, so only the whole recording is shown. Use <b>Cut by hand</b> to cut.</>,
    });
  }

  const cuts = pieces.filter((p) => p.cut).length;
  const unsure = pieces.filter((p) => p.kind === "other" && !p.cut).length;
  if (cuts > 0) {
    lines.push({
      tone: "warn",
      text: <><b>{cuts === 1 ? "1 piece" : `${cuts} pieces`}</b> cut — play to check</>,
    });
  }
  if (unsure > 0) {
    lines.push({
      tone: "info",
      text: <><b>{unsure === 1 ? "1 piece" : `${unsure} pieces`}</b> with no ayah heard, kept for now</>,
    });
  }

  return (
    <ul className="mt-4 space-y-1.5 rounded-2xl border border-border bg-surface px-4 py-3">
      {lines.map((l, i) => (
        <li
          key={i}
          className={`flex items-start gap-2.5 text-sm leading-snug ${
            l.tone === "warn" ? "text-amber-400" : l.tone === "info" ? "text-muted" : "text-text"
          }`}
        >
          {l.tone === "ok" ? (
            <CircleCheck size={17} className="mt-px shrink-0 text-accent" />
          ) : l.tone === "warn" ? (
            <AlertTriangle size={17} className="mt-px shrink-0" />
          ) : (
            <Info size={17} className="mt-px shrink-0" />
          )}
          <span>{l.text}</span>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ strip

function Strip({
  pieces,
  duration,
  playhead,
  onPick,
}: {
  pieces: Piece[];
  duration: number;
  playhead: number | null;
  onPick: (index: number) => void;
}) {
  if (duration <= 0) return null;
  return (
    <div className="mt-5">
      <div className="relative flex h-11 overflow-hidden rounded-xl">
        {pieces.map((p, i) => (
          <button
            key={i}
            onClick={() => onPick(i)}
            aria-label={`Play ${pieceTitle(p)}`}
            style={{ flexGrow: p.end - p.start, flexBasis: 0 }}
            className={`min-w-[3px] overflow-hidden text-[11px] font-bold whitespace-nowrap ${
              p.cut
                ? "bg-[repeating-linear-gradient(135deg,#f59e0b_0_6px,#b45309_6px_12px)] text-amber-950"
                : p.kind === "surah"
                  ? "bg-accent text-black"
                  : "bg-surface-2 text-muted"
            } ${i > 0 ? "border-l-2 border-bg" : ""}`}
          >
            {p.kind === "surah" && p.ayahFrom ? ayatLabel(p) : ""}
          </button>
        ))}
        {playhead !== null && (
          <span
            aria-hidden
            className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-[3px] rounded-full bg-white shadow"
            style={{ left: `${(playhead / duration) * 100}%` }}
          />
        )}
      </div>
      <div className="mt-1 flex justify-between px-0.5 text-[10px] text-muted tabular-nums">
        <span>0:00</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ rows

function ayatLabel(p: Piece) {
  if (!p.ayahFrom) return "";
  return p.ayahFrom === p.ayahTo ? `${p.ayahFrom}` : `${p.ayahFrom}–${p.ayahTo}`;
}

function pieceTitle(p: Piece): string {
  if (p.kind === "surah") {
    if (!p.ayahFrom) return "The recording";
    return p.ayahFrom === p.ayahTo ? `Ayah ${p.ayahFrom}` : `Ayat ${p.ayahFrom}–${p.ayahTo}`;
  }
  if (p.ayahFrom) return `Holds ayah ${ayatLabel(p)}`;
  return "No ayah heard here";
}

function PieceRow({
  piece,
  index,
  map,
  playing,
  onPlay,
  onToggle,
  onAdjust,
}: {
  piece: Piece;
  index: number;
  map: MapResponse;
  playing: boolean;
  onPlay: () => void;
  onToggle: (cut: boolean) => void;
  onAdjust: () => void;
}) {
  const measured = map.timeline?.method === "forced" || map.timeline?.method === "published";
  const seconds = piece.end - piece.start;
  const note =
    piece.kind === "surah"
      ? piece.ayahFrom
        ? measured
          ? "Matched word for word"
          : "Matched, timing approximate"
        : "Play it to check"
      : piece.ayahFrom
        ? "Recitation in here — make sure it should go"
        : measured
          ? "Not part of the surah"
          : "Nothing matched here — listen to check";
  const warn = piece.kind !== "surah" && piece.ayahFrom !== null;

  return (
    <li
      className={`rounded-2xl border p-3 ${
        piece.cut ? "border-amber-700 bg-amber-950/30" : "border-border bg-surface"
      }`}
    >
      <div className="flex items-center gap-3">
        <button
          onClick={onPlay}
          aria-label={playing ? "Pause" : `Play ${pieceTitle(piece)}`}
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
            piece.cut ? "bg-amber-900/50 text-amber-300" : "bg-surface-2 text-text"
          }`}
        >
          {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-tight font-semibold">{pieceTitle(piece)}</p>
          <p className="text-xs text-muted tabular-nums">
            {formatTime(piece.start)} – {formatTime(piece.end)}
            {piece.kind !== "surah" ? ` · ${Math.round(seconds)}s` : ""}
          </p>
          <p
            className={`mt-0.5 text-[11px] font-semibold ${
              warn ? "text-amber-400" : piece.cut ? "text-amber-400" : piece.kind === "surah" ? "text-accent" : "text-muted"
            }`}
          >
            {note}
          </p>
        </div>
        <div role="radiogroup" aria-label="Keep or cut" className="flex shrink-0 rounded-full bg-bg p-1">
          {(["Keep", "Cut"] as const).map((label) => {
            const on = label === "Cut" ? piece.cut : !piece.cut;
            return (
              <button
                key={label}
                role="radio"
                aria-checked={on}
                onClick={() => onToggle(label === "Cut")}
                className={`min-h-10 rounded-full px-3 text-xs font-semibold transition ${
                  on ? (label === "Cut" ? "bg-amber-500 text-amber-950" : "bg-accent text-black") : "text-muted"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {/* Only a cut has edges worth moving: the first and last piece of a
          recording have only one, and a kept piece is moved by the cut
          beside it. */}
      {piece.cut && (
        <button
          onClick={onAdjust}
          className="mt-2 flex min-h-11 w-full items-center justify-between rounded-xl bg-bg/60 px-3 text-[13px] text-amber-300"
          aria-label={`Adjust cut ${index + 1}`}
        >
          <span className="flex items-center gap-2">
            <Scissors size={15} /> Adjust where it cuts · hear the join
          </span>
          <ChevronRight size={16} />
        </button>
      )}
    </li>
  );
}

// ------------------------------------------------------------------ tune

function TuneSheet({
  pieces,
  index,
  peaks,
  duration,
  audio,
  onChange,
  onClose,
}: {
  pieces: Piece[];
  index: number;
  peaks: number[];
  duration: number;
  audio: Listen;
  onChange: (next: Piece[]) => void;
  onClose: () => void;
}) {
  const piece = pieces[index];
  const before = pieces[index - 1];
  const after = pieces[index + 1];
  // The nearest ayah either side, past any other non-surah piece: the cut is
  // placed between recitation, and that is what a person checks it against.
  const ayahBefore =
    pieces.slice(0, index).reverse().find((p) => p.kind === "surah" && p.ayahTo)?.ayahTo ?? null;
  const ayahAfter = pieces.slice(index + 1).find((p) => p.kind === "surah" && p.ayahFrom)?.ayahFrom ?? null;
  const windowStart = Math.max(0, piece.start - 10);
  const windowEnd = Math.min(duration, piece.end + 10);

  const nudge = (edge: "start" | "end", by: number) => {
    if (edge === "start" && before) onChange(moveEdge(pieces, index - 1, piece.start + by));
    if (edge === "end" && after) onChange(moveEdge(pieces, index, piece.end + by));
  };

  const joinRanges: [number, number][] = [
    ...(before ? [[Math.max(0, piece.start - JOIN_CONTEXT_SECONDS), piece.start] as [number, number]] : []),
    ...(after ? [[piece.end, Math.min(duration, piece.end + JOIN_CONTEXT_SECONDS)] as [number, number]] : []),
  ];
  const hearingJoin = audio.playing && audio.id === "join";

  return (
    <div className="fixed inset-0 z-[70] flex items-end" onClick={onClose} role="presentation">
      {/* Its own layer, fading in under the panel as it rises, like every
          other sheet (bottom-sheet.tsx): this dialog arrived in one frame. */}
      <div aria-hidden className="sheet-dim-in absolute inset-0 bg-black/60" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Adjust the cut"
        onClick={(e) => e.stopPropagation()}
        className="sheet-rise relative w-full rounded-t-3xl bg-surface px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <button onClick={onClose} aria-label="Close" className="flex w-full justify-center pt-1 pb-3">
          <span className="h-1.5 w-10 rounded-full bg-border" />
        </button>
        <h3 className="text-lg font-extrabold">Adjust the cut</h3>
        <p className="mt-0.5 text-[13px] text-muted">
          {[
            ayahBefore ? `After ayah ${ayahBefore}` : before ? "After the opening" : "From the very start",
            ayahAfter ? `before ayah ${ayahAfter}` : after ? "before the end" : "to the very end",
          ].join(", ")}{" "}
          · {Math.round(piece.end - piece.start)}s removed
        </p>

        <MiniWave
          peaks={peaks}
          duration={duration}
          from={windowStart}
          to={windowEnd}
          cutStart={piece.start}
          cutEnd={piece.end}
          playhead={audio.playing ? audio.time : null}
        />
        <div className="mt-1 flex justify-between text-[11px] text-muted tabular-nums">
          <span>{formatTime(windowStart)}</span>
          <span>{formatTime(windowEnd)}</span>
        </div>

        {before && (
          <Edge
            title="Cut starts"
            hint={ayahBefore ? `after ayah ${ayahBefore}` : ""}
            value={piece.start}
            onNudge={(by) => nudge("start", by)}
          />
        )}
        {after && (
          <Edge
            title="Cut ends"
            hint={ayahAfter ? `before ayah ${ayahAfter}` : ""}
            value={piece.end}
            onNudge={(by) => nudge("end", by)}
          />
        )}

        <button
          onClick={() => audio.toggle("join", joinRanges)}
          className="mt-4 flex min-h-14 w-full items-center justify-center gap-2.5 rounded-full bg-amber-500 text-base font-bold text-amber-950 transition active:scale-[0.98]"
        >
          {hearingJoin ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          {hearingJoin ? "Stop" : "Hear the join"}
        </button>
        <p className="mt-2 text-center text-xs text-muted">
          {before && after
            ? "3 seconds either side of the cut."
            : before
              ? "The last 3 seconds before the cut."
              : "The first 3 seconds after the cut."}
        </p>
        <button
          onClick={() => audio.toggle("cut", [[piece.start, piece.end]])}
          className="mt-3 min-h-12 w-full rounded-full border border-border text-sm font-semibold"
        >
          {audio.playing && audio.id === "cut" ? "Stop" : "Hear what's cut"}
        </button>
      </div>
    </div>
  );
}

function Edge({
  title,
  hint,
  value,
  onNudge,
}: {
  title: string;
  hint: string;
  value: number;
  onNudge: (by: number) => void;
}) {
  const btn =
    "flex min-h-12 flex-1 items-center justify-center rounded-xl bg-surface-2 text-sm font-semibold tabular-nums transition active:scale-95";
  return (
    <div className="mt-3 rounded-2xl bg-bg p-3">
      <div className="flex items-baseline justify-between">
        <b className="text-sm">{title}</b>
        <span className="text-xs text-muted">{hint}</span>
      </div>
      <div className="mt-2 flex gap-1.5">
        <button onClick={() => onNudge(-1)} className={btn} aria-label={`${title} 1 second earlier`}>−1s</button>
        <button onClick={() => onNudge(-0.25)} className={btn} aria-label={`${title} a quarter second earlier`}>−¼</button>
        <span className="flex min-h-12 flex-[1.4] items-center justify-center rounded-xl border border-border text-base font-semibold tabular-nums">
          {formatTenths(value)}
        </span>
        <button onClick={() => onNudge(0.25)} className={btn} aria-label={`${title} a quarter second later`}>+¼</button>
        <button onClick={() => onNudge(1)} className={btn} aria-label={`${title} 1 second later`}>+1s</button>
      </div>
    </div>
  );
}

/** "6:18.1" — a cut is placed to tenths, so it's shown to tenths. */
function formatTenths(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

/** The stretch around a cut, from the same server-computed peaks the editor uses. */
function MiniWave({
  peaks,
  duration,
  from,
  to,
  cutStart,
  cutEnd,
  playhead,
}: {
  peaks: number[];
  duration: number;
  from: number;
  to: number;
  cutStart: number;
  cutEnd: number;
  playhead: number | null;
}) {
  const bars = useMemo(() => {
    const n = 64;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const t0 = from + ((to - from) * i) / n;
      const t1 = from + ((to - from) * (i + 1)) / n;
      const a = Math.floor((t0 / duration) * peaks.length);
      const b = Math.max(a + 1, Math.ceil((t1 / duration) * peaks.length));
      let max = 0;
      for (let j = a; j < b && j < peaks.length; j++) max = Math.max(max, peaks[j]);
      out.push(max);
    }
    return out;
  }, [peaks, duration, from, to]);
  const pct = (t: number) => `${((t - from) / (to - from)) * 100}%`;
  return (
    <div className="relative mt-4 flex h-20 items-center gap-[2px] overflow-hidden rounded-xl bg-bg px-1.5">
      {bars.map((h, i) => (
        <span key={i} className="flex-1 rounded-full bg-muted/60" style={{ height: `${Math.max(6, h * 100)}%` }} />
      ))}
      <span
        aria-hidden
        className="absolute inset-y-0 border-x-[3px] border-amber-500 bg-[repeating-linear-gradient(135deg,rgba(245,158,11,.28)_0_6px,rgba(180,83,9,.28)_6px_12px)]"
        style={{ left: pct(cutStart), width: `calc(${pct(cutEnd)} - ${pct(cutStart)})` }}
      />
      {playhead !== null && playhead >= from && playhead <= to && (
        <span aria-hidden className="absolute inset-y-0 w-[2px] bg-white" style={{ left: pct(playhead) }} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ audio

type Listen = ReturnType<typeof useListen>;

/**
 * The review's own player: plays one or more ranges of the original back to
 * back and stops at the end of the last. Separate from the app's player so
 * checking a piece never disturbs the queue or the resume position.
 */
function useListen(src: string) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<{ id: string | null; playing: boolean; time: number }>({
    id: null,
    playing: false,
    time: 0,
  });
  const plan = useRef<{ ranges: [number, number][]; at: number } | null>(null);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    const el = new Audio(src);
    // Loaded while the list is read, so the first play button pressed has
    // something to play and seek in. Metadata only left iOS fetching from
    // scratch on the tap.
    el.preload = "auto";
    ref.current = el;
    return () => {
      el.pause();
      if (raf.current) cancelAnimationFrame(raf.current);
      ref.current = null;
    };
  }, [src]);

  function tick() {
    const el = ref.current;
    const p = plan.current;
    if (!el || !p) return;
    const [, end] = p.ranges[p.at];
    if (el.currentTime >= end) {
      if (p.at + 1 < p.ranges.length) {
        p.at += 1;
        el.currentTime = p.ranges[p.at][0];
      } else {
        stop();
        return;
      }
    }
    setState((s) => ({ ...s, time: el.currentTime }));
    raf.current = requestAnimationFrame(tick);
  }

  function stop() {
    ref.current?.pause();
    plan.current = null;
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = null;
    setState((s) => ({ ...s, id: null, playing: false }));
  }

  function toggle(id: string, ranges: [number, number][]) {
    const el = ref.current;
    if (!el || ranges.length === 0) return;
    if (state.playing && state.id === id) {
      stop();
      return;
    }
    if (raf.current) cancelAnimationFrame(raf.current);
    plan.current = { ranges, at: 0 };
    // Shown as playing from the tap, not from when iOS gets round to it: on
    // the iPhone the play() promise sat pending while the recording loaded,
    // so the button never changed and the tap looked dead.
    setState({ id, playing: true, time: ranges[0][0] });
    const start = ranges[0][0];
    const seek = () => {
      el.currentTime = start;
    };
    // iOS ignores a seek before it knows the file's length, and would then
    // play from 0:00 — so jump once the metadata is in.
    if (el.readyState >= 1) seek();
    else el.addEventListener("loadedmetadata", seek, { once: true });
    // Called inside the tap, which is what iOS wants before it will play.
    el.play().then(
      () => {
        if (el.readyState >= 1 && Math.abs(el.currentTime - start) > 1 && plan.current?.at === 0) seek();
        raf.current = requestAnimationFrame(tick);
      },
      () => {
        plan.current = null;
        setState({ id: null, playing: false, time: 0 });
      },
    );
  }

  return { ...state, toggle, stop };
}
