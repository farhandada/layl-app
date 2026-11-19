/**
 * Where a sound begins, read off the audio's loudness.
 *
 * Forced alignment places an ayah where the CTC model first emits one of its
 * characters, and CTC emits late: it fires once a sound is recognisable, not
 * when it starts. Measured on CBR audio in Nov 2026, every forced start was
 * late and none early — 30-80 ms on most ayat, and 0.26-0.64 s on the soft
 * openings ("wa", "ya", a held "a") the owner heard clipped: Al-Isra 12,
 * Al-Ahzab 36, An-Nur 32/34, Maher's Al-Kahf 4. This finds the onset the
 * model missed so a start can be moved back onto it.
 *
 * The rule, shared with `pnpm timings:flag` so the fix and the check measure
 * the same thing: 10 ms RMS frames; the quietest frame in the 0.8 s before
 * the stored start (the breath or pause before the ayah); then the first
 * frame 8 dB above that floor.
 */
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { publicUrl, storageKeyFor } from "@/lib/storage";

const exec = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

/** Frames per second of the envelope: one per 10 ms. */
export const ENVELOPE_RATE = 100;
/** How far before a stored start the pause is looked for. */
export const ONSET_LOOKBACK_SECONDS = 0.8;
/** How far above the pause's floor counts as sound. */
export const ONSET_RISE_DB = 8;

/** Loudness in dB per 10 ms frame, of a file or URL ffmpeg can open. */
export async function loudnessEnvelope(input: string): Promise<Float64Array> {
  const { stdout } = await exec(
    FFMPEG,
    ["-loglevel", "error", "-i", input, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
    { encoding: "buffer", maxBuffer: 1 << 30, timeout: 600_000 },
  );
  const buf = stdout as unknown as Buffer;
  const perFrame = 16000 / ENVELOPE_RATE;
  const n = Math.floor(buf.length / (perFrame * 2));
  const out = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let j = 0; j < perFrame; j++) {
      const v = buf.readInt16LE((f * perFrame + j) * 2) / 32768;
      s += v * v;
    }
    out[f] = 10 * Math.log10(s / perFrame + 1e-10);
  }
  return out;
}

/**
 * The envelope of a track's audio by its stored address. One of ours is read
 * by key — off local disk in development, at its R2 address in production —
 * since an `/api/files/` address (older rows, and every local one) is only
 * something the app itself can serve; anything else is a URL ffmpeg opens.
 */
export async function loudnessEnvelopeOfStored(url: string): Promise<Float64Array> {
  const key = storageKeyFor(url);
  if (!key) return loudnessEnvelope(url);
  if (process.env.STORAGE_DRIVER !== "r2") {
    return loudnessEnvelope(path.join(process.cwd(), "storage", key));
  }
  return loudnessEnvelope(publicUrl(key));
}

/**
 * Where the sound of something stored at `start` begins, or null with no
 * clear dip before it. `notBefore` bounds the search: nothing earlier than it
 * is looked at, so the onset can't be found inside what came before.
 */
export function onsetNear(env: Float64Array, start: number, notBefore = 0): number | null {
  const f = Math.round(start * ENVELOPE_RATE);
  const from = Math.max(
    0,
    f - ONSET_LOOKBACK_SECONDS * ENVELOPE_RATE,
    Math.ceil(notBefore * ENVELOPE_RATE),
  );
  let mi = -1;
  let mv = Infinity;
  for (let k = from; k <= Math.min(env.length - 1, f + 10); k++) {
    if (env[k] < mv) {
      mv = env[k];
      mi = k;
    }
  }
  if (mi < 0) return null;
  for (let k = mi; k <= Math.min(env.length - 1, f + 30); k++) {
    if (env[k] > mv + ONSET_RISE_DB) return k / ENVELOPE_RATE;
  }
  return null;
}

/**
 * How much quieter than the ayah's own sound the dip before it must be to be
 * a pause. Between ayat a reciter breathes or stops, and the floor sits 25-40
 * dB under the voice; inside a word run on from the ayah before (wasl), the
 * gaps between syllables are shallower, and an "onset" found there is the
 * middle of the previous ayah.
 */
export const PAUSE_DEPTH_DB = 15;

/**
 * A measured start moved back onto its onset, or left alone.
 *
 * Only ever earlier — CTC was never measured early — and only into the room
 * after `notBefore` (the previous line's last measured sound when aligning,
 * the previous ayah's start when fixing a stored timeline), and only out of a
 * real pause (PAUSE_DEPTH_DB), so a reciter who runs one ayah into the next
 * keeps the start the model gave. Less than 20 ms is not worth a move.
 */
export function startAtOnset(env: Float64Array, start: number, notBefore: number): number {
  if (start - notBefore < 0.03) return start;
  const onset = onsetNear(env, start, notBefore);
  if (onset === null || onset >= start - 0.02 || onset < notBefore) return start;
  const k = Math.round(onset * ENVELOPE_RATE);
  let floor = Infinity;
  for (let j = Math.max(0, k - ONSET_LOOKBACK_SECONDS * ENVELOPE_RATE); j < k; j++) {
    if (j >= notBefore * ENVELOPE_RATE) floor = Math.min(floor, env[j]);
  }
  let voice = -Infinity;
  for (let j = k; j < Math.min(env.length, k + 30); j++) voice = Math.max(voice, env[j]);
  if (!(voice - floor >= PAUSE_DEPTH_DB)) return start;
  return onset;
}

/**
 * A stored timeline's starts moved onto their onsets, in time order — the same
 * rule alignment now applies, for timelines aligned before it. The floor for
 * each start is the previous ayah's start, since a stored row keeps no "last
 * sound"; the pause-depth check is what keeps a start out of the ayah before.
 * Ends that met a moved start are moved with it, so nothing overlaps.
 */
export function snapStoredStarts<T extends { ayah: number; startSeconds: number; endSeconds: number }>(
  timings: T[],
  env: Float64Array,
): { timings: T[]; moved: number } {
  const out = timings.map((t) => ({ ...t })).sort((a, b) => a.startSeconds - b.startSeconds);
  let moved = 0;
  for (let i = 0; i < out.length; i++) {
    const prev = out[i - 1];
    const floor = prev ? prev.startSeconds + 0.3 : 0;
    const to = startAtOnset(env, out[i].startSeconds, floor);
    if (to === out[i].startSeconds) continue;
    if (prev && Math.abs(prev.endSeconds - out[i].startSeconds) < 0.005) prev.endSeconds = to;
    else if (prev && prev.endSeconds > to) prev.endSeconds = to;
    out[i].startSeconds = to;
    moved++;
  }
  return { timings: out, moved };
}

/**
 * The reciter's level in these frames: the median of their louder half.
 */
export function voiceLevel(frames: ArrayLike<number>): number {
  const sorted = Array.from(frames).sort((x, y) => x - y);
  const louder = sorted.slice(Math.floor(sorted.length / 2));
  return louder[Math.floor(louder.length / 2)] ?? -100;
}

/** The quietest 50 ms in these frames: the floor a syllable rises from. */
export function backgroundLevel(frames: ArrayLike<number>): number {
  let best = Infinity;
  for (let k = 0; k + 5 <= frames.length; k++) {
    let sum = 0;
    for (let j = k; j < k + 5; j++) sum += frames[j];
    best = Math.min(best, sum / 5);
  }
  return Number.isFinite(best) ? best : -100;
}

/**
 * The first syllable at or after frame `from` (searched up to `to`): the first
 * 150 ms of sustained voice — every frame above the line, the median within
 * 12 dB of the reciter's level — traced back to where that sound rose, never
 * across a dip, never onto the background. Returns a frame index.
 *
 * Built and measured with `pnpm timings:bench`, Nov 2026, where "the first
 * frame some dB above the floor" (onsetNear, above) was shown to take
 * breaths, the hall, hiss and the previous ayah's tail for a start. See
 * voiceOnsetNear for what it scores.
 */
export function sustainedOnset(
  env: ArrayLike<number>,
  from: number,
  to: number,
  voice: number,
  background: number,
): number | null {
  const RUN = 15;
  const line = Math.max(voice - 18, background + 8);
  for (let k = Math.max(0, from); k + RUN <= Math.min(env.length, to + RUN); k++) {
    if (env[k] < voice - 12) continue;
    const run = Array.from({ length: RUN }, (_, j) => env[k + j]).sort((x, y) => x - y);
    if (run[0] < line || run[Math.floor(RUN / 2)] < voice - 12) continue;
    let j = k;
    while (j - 1 >= Math.max(0, from) && env[j - 1] >= line) j--;
    return j;
  }
  return null;
}

/**
 * Where the voice of something stored at `start` really begins: from the
 * quietest 50 ms in the 1.2 s before it (the pause), the first sustained
 * syllable up to 0.8 s after it. Null when there is none to find.
 *
 * Scored against exact truth (`pnpm timings:bench judge`: six reciters,
 * 1,068 ayat with known starts): it caught 7 of 7 starts lit late and 109 of
 * 110 lit early, with 13 false alarms in 858 right ones. onsetNear, which
 * `timings:flag` used, caught 3, 29, and raised 87.
 */
export function voiceOnsetNear(env: Float64Array, start: number): number | null {
  return measureVoiceOnset(env, start)?.onset ?? null;
}

/** voiceOnsetNear, with the line it drew — what counts as voice there. */
function measureVoiceOnset(env: Float64Array, start: number): { onset: number; line: number } | null {
  const f = Math.round(start * ENVELOPE_RATE);
  const lo = Math.max(0, f - 120);
  let pause = -1;
  let quiet = Infinity;
  for (let k = lo; k + 5 <= Math.min(env.length, f + 10); k++) {
    let sum = 0;
    for (let j = k; j < k + 5; j++) sum += env[j];
    if (sum / 5 < quiet) [quiet, pause] = [sum / 5, k];
  }
  if (pause < 0) return null;
  const voice = voiceLevel(env.slice(f, Math.min(env.length, f + 300)));
  const k = sustainedOnset(env, pause, f + 80, voice, quiet);
  return k === null ? null : { onset: k / ENVELOPE_RATE, line: Math.max(voice - 18, quiet + 8) };
}

/**
 * The longest silence between two times, in seconds: the longest run of
 * frames under `line`.
 */
function longestSilence(env: Float64Array, from: number, to: number, line: number): number {
  let best = 0;
  let run = 0;
  for (let k = Math.round(from * ENVELOPE_RATE); k < Math.min(env.length, Math.round(to * ENVELOPE_RATE)); k++) {
    run = env[k] < line ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best / ENVELOPE_RATE;
}

/**
 * The most silence a start may be moved back across. Moving earlier is right
 * when the aligner caught the first word late and the voice began inside the
 * same sound; with a real pause between, the voice found is the ayah before.
 * A glottal stop inside a word is about 30 ms (Maher's "wa…asirru" in Al-Mulk
 * 13); a pause between ayat is far longer. Without this, Al-Ajmy's Ad-Duha 4,
 * right at 10.16 s, was pulled to 9.25 s and on a second pass to 8.49 s, onto
 * the last syllable of ayah 3 through his hiss.
 */
const MAX_SILENCE_CROSSED_SECONDS = 0.12;

/**
 * How early is "early": lit more than this before the voice reads as the
 * ayah arriving before it's recited. timings:flag's margin, and the owner's
 * one "early" verdict (Maher's Al-Kahf 24) was past it.
 */
export const EARLY_LIT_SECONDS = 0.35;
/** Mirrors ONSET_LEAD_SECONDS in app/api/tracks/[id]/ayat/route.ts. */
export const SERVED_LEAD_SECONDS = 0.12;
/**
 * A stored start moved back onto its voice: earlier whenever the voice began
 * inside the same sound before it (a late start clips the first sound), never
 * back across a pause, never later, never to or behind `floor`.
 *
 * It used to move clearly-early starts later as well, which the benchmark
 * scored at right 85% -> 97%; the owner's verdicts then showed the benchmark's
 * idea of a start sits later than their ear's (see the comment inside), so
 * only the earlier half stands.
 */
export function startAtVoice(env: Float64Array, start: number, floor: number): number {
  const m = measureVoiceOnset(env, start);
  if (!m) return start;
  const { onset, line } = m;
  if (onset < floor || Math.abs(onset - start) < 0.02) return start;
  if (onset >= start) {
    // Never later. The benchmark scored moving clearly-early starts later as
    // its biggest win, but its truth is this same measure, and the owner's
    // own verdicts (Nov 19) disagreed with it 10 times in 15 — six ayat they
    // heard as LATE were lit 80-311 ms before the voice this finds. Their ear
    // puts an ayah's start earlier than voiceOnsetNear does, so a start moved
    // later toward it moves toward what they hear as late. Earlier is the
    // direction both agree on.
    return start;
  }
  return longestSilence(env, onset, start, line) > MAX_SILENCE_CROSSED_SECONDS ? start : onset;
}

/**
 * A stored timeline's starts moved onto their voice (startAtVoice), in time
 * order, each kept 50 ms after the moved start before it; an end that met a
 * moved start is moved with it, so nothing overlaps.
 */
export function snapStartsToVoice<T extends { ayah: number; startSeconds: number; endSeconds: number }>(
  timings: T[],
  env: Float64Array,
): { timings: T[]; moved: number } {
  const out = timings.map((t) => ({ ...t })).sort((a, b) => a.startSeconds - b.startSeconds);
  let moved = 0;
  for (let i = 0; i < out.length; i++) {
    if (out[i].ayah === 0) continue;
    const prev = out[i - 1];
    const floor = prev ? prev.startSeconds + 0.05 : 0;
    const old = out[i].startSeconds;
    // Stepped until it stays put, at most three times: the pause is looked
    // for in the 1.2 s before a start, so a start further out than that
    // finds a dip inside the ayah first and reaches the real pause on the
    // next step. An-Nur 34 (Mahmoud Elmalah) went 108.82 -> 108.17 on one
    // step and needed a second to reach 107.48, where his voice rises out of
    // the pause after ayah 33. Every second step seen on the benchmark moved
    // toward the truth.
    let to = startAtVoice(env, old, floor);
    for (let step = 0; step < 2 && to !== old; step++) {
      const next = startAtVoice(env, to, floor);
      if (next === to) break;
      to = next;
    }
    if (to === old) continue;
    out[i].startSeconds = to;
    if (prev && (Math.abs(prev.endSeconds - old) < 0.01 || prev.endSeconds > to)) prev.endSeconds = to;
    moved++;
  }
  return { timings: out, moved };
}
