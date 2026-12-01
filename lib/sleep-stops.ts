/**
 * Where the sleep timer may stop in a recording: the quiet after each
 * section's last ayah, measured in the audio once and stored on the timeline
 * (`sleepStops`, beside `sleepStopsCheck`), the way Skip breaks' verdicts
 * are. The phone then stops inside the next stored stretch once its time is
 * up (lib/sleep-stop.ts), and plays to the end where there is none.
 *
 * Why measured, Nov 30 2026. The owner asked that the minutes options finish
 * "at an ayah that's permissible to finish at"; that is a section end
 * (lib/quran-sections.ts). Where in the audio a section ends can't be read
 * off the timings. Most are published (mp3quran), and a published timeline
 * is contiguous: each ayah "ends" where the next starts, so the pause sits
 * somewhere inside the ayah before. Measured on 72 section boundaries (nine
 * published recordings of Al-Ahzab) by the share of boundaries where the
 * audio is quiet, 15 dB under the recording's speech, at a fixed offset from
 * the next ayah's published start:
 *
 *     0.25s before 18%   at it 42%   0.2s after 62%   0.4s after 57%
 *     0.6s after 43%
 *
 * No offset is quiet even two times in three: a fixed one would stop in a
 * reciter's voice about four times in ten. So each boundary's quiet is found
 * where it actually is, and a boundary with none is not a stop.
 *
 * Server only: it decodes (lib/audio-onset.ts). Run at home and in the
 * worker, never in a request (like alignment). `pnpm sleep:stops` over a
 * library; `pnpm test:sleep-stops` for the rule.
 */
import { ENVELOPE_RATE, loudnessEnvelope } from "@/lib/audio-onset";
import { sectionEnds } from "@/lib/quran-sections";

/** Bumped when what counts as a stop changes; older stamps are measured again. */
export const SLEEP_STOPS_VERSION = 1;

/** A stretch of quiet after a section's last ayah. Original offsets. */
export type SleepStopPoint = { fromSeconds: number; toSeconds: number };

type Timing = { ayah: number; startSeconds: number; endSeconds: number };

/**
 * How far under the speech counts as quiet: the bar the measurement above
 * used. A reciter's held vowel or a soft consonant is within a few dB of the
 * speech level; a breath between ayat is 15-25 dB under it.
 */
export const QUIET_DB = 15;

/**
 * The shortest quiet that is a pause. Murattal reciters pause 0.5-1.5s
 * between ayat; the silent closure of a stop consonant inside a word is
 * 50-100ms. A quarter second is well clear of the second.
 */
export const MIN_QUIET_SECONDS = 0.25;

/**
 * How far either side of the boundary a pause must reach. The published
 * starts above had their quiet from 0.25s before to 0.4s after; a measured
 * end and start have it between them. A second each way covers both.
 */
export const LOOK_SECONDS = 1.0;

/** Margins kept off the quiet's edges: the last letter's tail, the next breath in. */
export const TAIL_MARGIN_SECONDS = 0.05;
export const ONSET_MARGIN_SECONDS = 0.1;

/**
 * The stop stretches for one recording, from its loudness (dB per 10 ms,
 * lib/audio-onset.ts) and its timings in time order (passes included).
 * `ends` are the section-ending ayat of its surah.
 */
export function measureSleepStops(
  env: ArrayLike<number>,
  timings: Timing[],
  ends: number[],
): SleepStopPoint[] {
  const rate = ENVELOPE_RATE;
  const list = [...timings]
    .filter((t) => t.endSeconds > t.startSeconds)
    .sort((a, b) => a.startSeconds - b.startSeconds);
  const out: SleepStopPoint[] = [];
  for (let i = 0; i < list.length - 1; i++) {
    const last = list[i];
    const next = list[i + 1];
    if (!ends.includes(last.ayah)) continue;
    // The ayah after a section's end: the next section's first, or a pass
    // going back. Either way what came before it is a whole section.
    // The core window round the boundary, and how far a pause found there
    // may be followed: to the middle of either ayah, never further, so it
    // can't be a pause inside one.
    const boundary = Math.min(last.endSeconds, next.startSeconds);
    const coreLo = Math.floor((boundary - LOOK_SECONDS) * rate);
    const coreHi = Math.ceil((Math.max(last.endSeconds, next.startSeconds) + LOOK_SECONDS) * rate);
    const fLo = Math.max(0, Math.floor(((last.startSeconds + last.endSeconds) / 2) * rate));
    const fHi = Math.min(env.length - 1, Math.ceil(((next.startSeconds + next.endSeconds) / 2) * rate));
    if (fHi <= fLo) continue;

    // The speech it is measured against: the loud end of the two ayat
    // either side, so a quiet reciter and a loud one are judged alike.
    const from = Math.max(0, Math.floor(last.startSeconds * rate));
    const to = Math.min(env.length - 1, Math.ceil(next.endSeconds * rate));
    const levels = Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => env[from + k]).sort((a, b) => a - b);
    if (levels.length < rate) continue;
    const speech = levels[Math.floor(levels.length * 0.7)];
    const quiet = speech - QUIET_DB;

    // The longest quiet run that reaches into the core window and has sound
    // on both sides before the middles: a run reaching either middle may be
    // a pause inside an ayah, or the edge of something longer.
    let best: { a: number; b: number } | null = null;
    let run = -1;
    for (let f = fLo; f <= fHi + 1; f++) {
      if (f <= fHi && env[f] < quiet) {
        if (run < 0) run = f;
        continue;
      }
      if (run >= 0) {
        const bounded = run > fLo && f <= fHi;
        const near = f > coreLo && run < coreHi;
        if (bounded && near && (!best || f - run > best.b - best.a)) best = { a: run, b: f };
      }
      run = -1;
    }
    if (!best || (best.b - best.a) / rate < MIN_QUIET_SECONDS) continue;

    const fromSeconds = best.a / rate + TAIL_MARGIN_SECONDS;
    const toSeconds = best.b / rate - ONSET_MARGIN_SECONDS;
    if (toSeconds - fromSeconds >= 0.1) out.push({ fromSeconds, toSeconds });
  }
  return out;
}

/** Decodes the file and measures its stops. */
export async function sleepStopsFor(
  filePath: string,
  timings: Timing[],
  surahNumber: number,
): Promise<SleepStopPoint[]> {
  const env = await loudnessEnvelope(filePath);
  return measureSleepStops(env, timings, sectionEnds(surahNumber));
}
