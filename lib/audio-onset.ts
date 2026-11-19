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
