/**
 * Waveform peaks for the audio editor.
 *
 * Drawing a waveform needs amplitude over time, and there are two places to get
 * it. Letting the browser decode the audio is the obvious one and is not an
 * option here: the 37-minute recitation in this library decodes to 399 MB of
 * PCM, which Web Audio holds as Float32 — around 800 MB. This app is installed
 * as a PWA on a phone, so that isn't slow, it's a crash.
 *
 * So the server decodes instead, at a low sample rate, and sends a few thousand
 * numbers. Measured on that same file: 1.65s and about 8 KB.
 *
 * Node runtime only.
 */
import { spawn } from "node:child_process";
import { probeDuration } from "@/lib/audio-trim";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

/**
 * Decoding rate. Well below the source, since a waveform only needs the shape
 * of the amplitude envelope — and the resampler's low-pass actually helps, by
 * smoothing away single-sample spikes that would otherwise dominate a bucket.
 */
const SAMPLE_RATE = 8000;

/** Two per pixel on a wide display is already more than the eye resolves. */
export const DEFAULT_BUCKETS = 2000;

const MAX_BUCKETS = 8000;
const DECODE_TIMEOUT_MS = 5 * 60_000;

export type Peaks = {
  /** Amplitude per bucket, 0–1, evenly spaced across the recording. */
  peaks: number[];
  durationSeconds: number;
};

/**
 * Loudest sample in each slice of the recording.
 *
 * Streamed rather than buffered: a four-hour import decodes to well over 100 MB
 * even at this rate, and none of it needs to be held at once.
 */
export async function computePeaks(
  filePath: string,
  buckets: number = DEFAULT_BUCKETS,
): Promise<Peaks | null> {
  const durationSeconds = await probeDuration(filePath);
  if (durationSeconds <= 0) return null;

  const wanted = Math.max(1, Math.min(Math.floor(buckets), MAX_BUCKETS));
  const totalSamples = Math.max(1, Math.floor(durationSeconds * SAMPLE_RATE));
  const perBucket = Math.max(1, Math.ceil(totalSamples / wanted));

  const peaks: number[] = [];
  let bucketMax = 0;
  let inBucket = 0;
  /** A 16-bit sample can straddle two chunks; this holds the orphaned byte. */
  let carry: number | null = null;

  const child = spawn(
    FFMPEG,
    [
      "-v",
      "error",
      "-i",
      filePath,
      "-ac",
      "1",
      "-ar",
      String(SAMPLE_RATE),
      "-f",
      "s16le",
      "-",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const timer = setTimeout(() => child.kill("SIGKILL"), DECODE_TIMEOUT_MS);

  function take(sample: number): void {
    const magnitude = Math.abs(sample) / 32768;
    if (magnitude > bucketMax) bucketMax = magnitude;

    if (++inBucket >= perBucket) {
      peaks.push(Number(bucketMax.toFixed(3)));
      bucketMax = 0;
      inBucket = 0;
    }
  }

  try {
    await new Promise<void>((resolve, reject) => {
      let stderr = "";
      child.stderr.on("data", (d: Buffer) => {
        stderr += d.toString();
      });

      child.stdout.on("data", (chunk: Buffer) => {
        let offset = 0;

        if (carry !== null && chunk.length > 0) {
          // s16le, so the previous chunk ended on a sample's low byte and this
          // one opens with its high byte. Reassemble, then sign it.
          const unsigned = carry | (chunk[0] << 8);
          take(unsigned >= 0x8000 ? unsigned - 0x10000 : unsigned);
          carry = null;
          offset = 1;
        }

        for (; offset + 1 < chunk.length; offset += 2) {
          take(chunk.readInt16LE(offset));
        }

        carry = offset < chunk.length ? chunk[offset] : null;
      });

      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `ffmpeg exited with ${code}`));
      });
    });
  } catch (err) {
    console.error("peak extraction failed", err);
    return null;
  } finally {
    clearTimeout(timer);
  }

  // Whatever was accumulating when the stream ended is still a real bucket.
  if (inBucket > 0) peaks.push(Number(bucketMax.toFixed(3)));

  return peaks.length > 0 ? { peaks, durationSeconds } : null;
}
