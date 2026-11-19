"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Pause, Play } from "lucide-react";
import { usePlayer } from "@/components/player-provider";
import SurahArabic from "@/components/surah-arabic";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";

type Ayah = { ayah: number; text: string; startSeconds: number; endSeconds: number };
type Timeline = { method: string; ayat: Ayah[] };

/** How much comes before the ayah when it plays. */
const RUN_IN_SECONDS = 2;

/**
 * How much earlier than its served start the light may be put, to find by
 * ear where it stops sounding late. Nov 2026: on Maher's Al-Kahf 2-10 the
 * owner heard "half the first letter" go by before the light, while the
 * audio put every start within 20ms of the voice and the served start 0.12s
 * before it — so what's left is the phone (Bluetooth, the display) or the
 * soft front of a letter, and a sweep says how much, where a guess would
 * not. A verdict records the moment that was actually lit.
 */
const EARLY_STEPS = [0, 0.1, 0.2, 0.3];

const VERDICTS = [
  { key: "right", label: "Right" },
  { key: "early", label: "Lit early" },
  { key: "late", label: "Lit late" },
  { key: "cut", label: "Cut off" },
  { key: "wrong", label: "Wrong ayah" },
] as const;

/**
 * Plays one ayah at a time, from where the timeline says it starts to where
 * it says it ends — exactly what Follow along lights — so a verdict is about
 * the timing and nothing else. Its own element rather than the player's: a
 * clip shouldn't replace what's queued or move its resume point.
 */
export default function TimingReview({
  tracks,
  toCheck,
}: {
  tracks: PlayerTrack[];
  /** Ayat a machine check flagged for a person to hear, by recitation. */
  toCheck: { track: PlayerTrack; ayat: number[] }[];
}) {
  const [open, setOpen] = useState<{ track: PlayerTrack; only: number[] | null } | null>(null);
  const [early, setEarly] = useState(0);

  if (open) {
    return (
      <TrackTimings
        key={open.track.id}
        track={open.track}
        only={open.only}
        onBack={() => setOpen(null)}
        early={early}
        setEarly={setEarly}
      />
    );
  }

  return (
    <div className="space-y-8">
      {toCheck.length > 0 && (
        <section>
          <h2 className="mb-2 px-1 text-sm font-medium tracking-wide text-muted uppercase">To check</h2>
          <ul className="divide-y divide-border">
            {toCheck.map(({ track: t, ayat }) => (
              <li key={t.id}>
                <button
                  onClick={() => setOpen({ track: t, only: ayat })}
                  className="flex min-h-14 w-full items-center gap-3 px-1 py-3 text-left transition active:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2 text-sm">
                      <span className="truncate">{trackDisplayTitle(t)}</span>
                      <SurahArabic number={t.surahNumber} className="text-base text-muted" />
                    </span>
                    <span className="block truncate text-xs text-muted">{t.reciterName}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-amber-400 px-2.5 py-1 text-xs font-semibold text-black tabular-nums">
                    {ayat.length}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        {toCheck.length > 0 && (
          <h2 className="mb-2 px-1 text-sm font-medium tracking-wide text-muted uppercase">Most played</h2>
        )}
        <TrackPicker tracks={tracks} onPick={(t) => setOpen({ track: t, only: null })} />
      </section>
    </div>
  );
}

function TrackPicker({ tracks, onPick }: { tracks: PlayerTrack[]; onPick: (t: PlayerTrack) => void }) {
  return (
    <ul className="divide-y divide-border">
      {tracks.map((t) => (
        <li key={t.id}>
          <button
            onClick={() => onPick(t)}
            className="flex min-h-14 w-full items-center gap-3 px-1 py-3 text-left transition active:bg-surface-2"
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2 text-sm">
                <span className="truncate">{trackDisplayTitle(t)}</span>
                <SurahArabic number={t.surahNumber} className="text-base text-muted" />
              </span>
              <span className="block truncate text-xs text-muted">{t.reciterName}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function TrackTimings({
  track,
  only,
  onBack,
  early,
  setEarly,
}: {
  track: PlayerTrack;
  /** Just these ayat — the flagged ones — or every ayah when null. */
  only: number[] | null;
  onBack: () => void;
  /** Held by the parent so a step chosen on one recitation holds on the next. */
  early: number;
  setEarly: (step: number) => void;
}) {
  const player = usePlayer();
  const audioRef = useRef<HTMLAudioElement>(null);
  const stopAtRef = useRef<number | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null | "none">(null);
  const [verdicts, setVerdicts] = useState<Record<number, string>>({});
  const [playing, setPlaying] = useState<number | null>(null);
  // The ayah lit right now: what Follow along would be highlighting.
  const [lit, setLit] = useState<number | null>(null);
  const rafRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/tracks/${track.id}/ayat`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/admin/timing-feedback?track=${track.id}`).then((r) => r.json()),
    ])
      .then(([t, f]) => {
        if (cancelled) return;
        setTimeline(t?.ayat?.length ? t : "none");
        setVerdicts(f?.verdicts ?? {});
      })
      .catch(() => !cancelled && setTimeline("none"));
    return () => {
      cancelled = true;
    };
  }, [track.id]);

  /**
   * From two seconds before the ayah, lighting it at its stored start. Not
   * from the start itself: on AirPods the first moment after a play is lost
   * while the link wakes, so "the first thing I hear" judged the Bluetooth,
   * not the timing (Al-Isra 10, Nov 2026). With a run-in, the judgement is
   * the one Follow along asks for — does the light come on with the "wa".
   * Polled every frame, not on timeupdate, whose quarter-second steps are
   * coarser than what's being judged.
   */
  function play(a: Ayah) {
    const lightAt = a.startSeconds - early;
    const audio = audioRef.current;
    if (!audio) return;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    if (playing === a.ayah) {
      audio.pause();
      setPlaying(null);
      setLit(null);
      return;
    }
    if (player.isPlaying) player.toggle();
    stopAtRef.current = a.endSeconds;
    audio.currentTime = Math.max(0, a.startSeconds - RUN_IN_SECONDS);
    void audio.play().catch(() => setPlaying(null));
    setPlaying(a.ayah);
    setLit(null);
    const tick = () => {
      const t = audio.currentTime;
      if (audio.paused) {
        setLit(null);
        rafRef.current = null;
        return;
      }
      setLit(t >= lightAt ? a.ayah : null);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function judge(a: Ayah, verdict: string) {
    setVerdicts((v) => ({ ...v, [a.ayah]: verdict }));
    void fetch("/api/admin/timing-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trackId: track.id,
        ayah: a.ayah,
        verdict,
        startSeconds: a.startSeconds - early,
        endSeconds: a.endSeconds,
        method: timeline && timeline !== "none" ? timeline.method : "unknown",
      }),
    });
  }

  const all = timeline && timeline !== "none" ? timeline.ayat : [];
  const ayat = only ? all.filter((a) => only.includes(a.ayah)) : all;
  const judged = ayat.filter((a) => verdicts[a.ayah] && verdicts[a.ayah] !== "check").length;

  return (
    <div>
      <audio
        ref={audioRef}
        src={track.audioUrl}
        preload="auto"
        onTimeUpdate={(e) => {
          const stop = stopAtRef.current;
          if (stop !== null && e.currentTarget.currentTime >= stop) {
            e.currentTarget.pause();
            stopAtRef.current = null;
            setPlaying(null);
          }
        }}
        onPause={() => setPlaying(null)}
      />
      <button onClick={onBack} className="mb-3 min-h-12 text-sm text-muted">
        ← All recitations
      </button>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-base font-semibold">
          {trackDisplayTitle(track)} · {track.reciterName}
        </p>
        {ayat.length > 0 && (
          <span className="shrink-0 text-xs text-muted tabular-nums">
            {judged}/{ayat.length}
          </span>
        )}
      </div>

      {timeline === null && <Loader2 className="mx-auto animate-spin text-muted" />}
      {timeline === "none" && <p className="text-sm text-muted">No timeline</p>}

      {ayat.length > 0 && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className="text-sm text-muted">Light early</span>
          <div className="flex gap-1.5">
            {EARLY_STEPS.map((step) => (
              <button
                key={step}
                onClick={() => setEarly(step)}
                aria-pressed={early === step}
                className={`min-h-11 min-w-12 rounded-full px-2 text-xs font-semibold tabular-nums transition active:scale-95 ${
                  early === step ? "bg-accent text-black" : "bg-surface-2 text-text"
                }`}
              >
                {step === 0 ? "0" : `${step}s`}
              </button>
            ))}
          </div>
        </div>
      )}

      <ul className="space-y-3">
        {ayat.map((a) => (
          <li key={a.ayah} className="rounded-xl bg-surface p-3">
            <div className="flex items-start gap-3">
              <button
                onClick={() => play(a)}
                aria-label={playing === a.ayah ? "Stop" : `Play ayah ${a.ayah}`}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text"
              >
                {playing === a.ayah ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted tabular-nums">
                  {a.ayah === 0 ? "Basmala" : `Ayah ${a.ayah}`} · {fmt(a.startSeconds)}–{fmt(a.endSeconds)}
                  {verdicts[a.ayah] === "right" && <Check size={13} className="ml-1 inline text-accent" />}
                </p>
                <p
                  lang="ar"
                  dir="rtl"
                  className={`font-arabic mt-1 text-lg leading-loose ${
                    // On at once: any fade-in is lateness the ear will blame
                    // on the timing.
                    lit === a.ayah ? "text-accent" : playing === a.ayah ? "text-muted" : ""
                  }`}
                >
                  {a.text}
                </p>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1.5">
              {VERDICTS.map((v) => (
                <button
                  key={v.key}
                  onClick={() => judge(a, v.key)}
                  aria-pressed={verdicts[a.ayah] === v.key}
                  className={`min-h-11 rounded-full px-1 text-[11px] font-semibold transition active:scale-95 ${
                    verdicts[a.ayah] === v.key
                      ? v.key === "right"
                        ? "bg-accent text-black"
                        : "bg-amber-400 text-black"
                      : "bg-surface-2 text-text"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function fmt(s: number): string {
  const m = Math.floor(s / 60);
  const sec = (s - m * 60).toFixed(1).padStart(4, "0");
  return `${m}:${sec}`;
}
