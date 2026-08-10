/**
 * Identifies the recited passage from the audio itself.
 *
 * Runs whisper.cpp locally against the `base` GGML model — no API, no key, no
 * per-minute cost. `tiny` was tested and rejected: it's 67 MB smaller and 0.1s
 * faster but failed to produce a usable transcript of recitation at all.
 *
 * Node runtime only.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { detectAyahRange, type DetectionResult } from "@/lib/detect-ayah";

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const WHISPER_BIN = process.env.WHISPER_BIN || "whisper-cli";
const WHISPER_MODEL =
  process.env.WHISPER_MODEL ||
  path.join(os.homedir(), ".cache", "whisper-models", "ggml-base.bin");

/**
 * Only the opening stretch is transcribed.
 *
 * Detection needs enough words to locate the passage, not the whole recording:
 * five minutes is far more than enough, and it caps the cost of importing a
 * two-hour surah. Long recordings almost always name their surah in the title
 * anyway, and this path only runs when the title told us nothing.
 */
const MAX_TRANSCRIBE_SECONDS = 300;

const CONVERT_TIMEOUT_MS = 2 * 60_000;
const TRANSCRIBE_TIMEOUT_MS = 10 * 60_000;

export type AudioDetection = DetectionResult & { transcript: string };

/** Whether the local Whisper setup is usable, so callers can skip cleanly. */
export async function whisperAvailable(): Promise<boolean> {
  try {
    await fs.access(WHISPER_MODEL);
  } catch {
    return false;
  }
  try {
    // --help exits non-zero on some builds; reaching the binary is the point.
    await execFileAsync(WHISPER_BIN, ["--help"], { timeout: 15_000 });
    return true;
  } catch (err) {
    return (err as { code?: string }).code !== "ENOENT";
  }
}

/** Transcribes Arabic speech from any audio file whisper/ffmpeg can read. */
export async function transcribeArabic(audioPath: string): Promise<string> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-asr-"));
  const wavPath = path.join(workDir, "audio.wav");

  try {
    // whisper.cpp requires 16 kHz mono PCM.
    await execFileAsync(
      FFMPEG,
      [
        "-y",
        "-loglevel",
        "error",
        "-i",
        audioPath,
        "-t",
        String(MAX_TRANSCRIBE_SECONDS),
        "-ar",
        "16000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        wavPath,
      ],
      { timeout: CONVERT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );

    const { stdout } = await execFileAsync(
      WHISPER_BIN,
      [
        "-m",
        WHISPER_MODEL,
        "-f",
        wavPath,
        "-l",
        "ar", // forced; auto-detect drifts on melodic recitation
        "--no-timestamps",
        "-np",
      ],
      { timeout: TRANSCRIBE_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
    );

    return stdout.trim();
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** A line of transcript with the time it was said. */
export type TranscriptSegment = {
  startSeconds: number;
  endSeconds: number;
  text: string;
};

type WhisperJson = {
  transcription?: {
    offsets?: { from?: number; to?: number };
    text?: string;
  }[];
};

/**
 * Transcribes the **whole** recording, keeping each line's timestamp.
 *
 * Deliberately separate from transcribeArabic rather than an option on it. That
 * function exists to identify a passage and stops at MAX_TRANSCRIBE_SECONDS,
 * which is what keeps an ordinary import quick; this one has to see the end of
 * the file to find where one surah gives way to the next, so it can't share the
 * cap. It's only ever called when a split was actually asked for.
 *
 * Measured on an M4: ~12s for a 14-minute recording with the base model, so a
 * feature-length import is a couple of minutes. Local, so still free.
 */
export async function transcribeWithTimestamps(
  audioPath: string,
): Promise<TranscriptSegment[] | null> {
  if (!(await whisperAvailable())) return null;

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-asr-ts-"));
  const wavPath = path.join(workDir, "audio.wav");
  const outBase = path.join(workDir, "out");

  try {
    await execFileAsync(
      FFMPEG,
      [
        "-y",
        "-loglevel",
        "error",
        "-i",
        audioPath,
        // No -t here: the whole file matters, unlike passage detection.
        "-ar",
        "16000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        wavPath,
      ],
      { timeout: CONVERT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );

    await execFileAsync(
      WHISPER_BIN,
      [
        "-m",
        WHISPER_MODEL,
        "-f",
        wavPath,
        "-l",
        "ar",
        // Timestamps are the entire point here, so no --no-timestamps.
        "-oj",
        "-of",
        outBase,
        "-np",
      ],
      { timeout: TRANSCRIBE_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 },
    );

    const raw = await fs.readFile(`${outBase}.json`, "utf8");
    const parsed = JSON.parse(raw) as WhisperJson;

    const segments: TranscriptSegment[] = [];
    for (const entry of parsed.transcription ?? []) {
      const text = (entry.text ?? "").trim();
      // Offsets are milliseconds in whisper.cpp's JSON.
      const from = entry.offsets?.from;
      const to = entry.offsets?.to;
      if (!text || typeof from !== "number" || typeof to !== "number") continue;
      segments.push({
        startSeconds: from / 1000,
        endSeconds: to / 1000,
        text,
      });
    }

    return segments.length > 0 ? segments : null;
  } catch (err) {
    console.error("timestamped transcription failed", err);
    return null;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Runs `fn` with the audio available as a file on disk, cleaning up after.
 *
 * Whisper and ffmpeg both take paths, so something has to put the bytes down;
 * doing it in one place keeps every caller from repeating the mkdtemp/rm dance
 * and from each inventing its own cleanup.
 */
export async function withAudioFile<T>(
  audio: Buffer,
  fn: (audioPath: string) => Promise<T>,
): Promise<T> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-audio-"));
  // No extension: this can be webm, m4a or mp3 depending on where it came from,
  // and ffmpeg probes the content rather than trusting the name.
  const audioPath = path.join(workDir, "audio");

  try {
    await fs.writeFile(audioPath, audio);
    return await fn(audioPath);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Transcribes and locates the passage. Returns null when Whisper is missing,
 * fails, or the transcript matches nothing — never throws into the import.
 */
export async function detectFromAudio(
  audioPath: string,
): Promise<AudioDetection | null> {
  if (!(await whisperAvailable())) return null;

  let transcript: string;
  try {
    transcript = await transcribeArabic(audioPath);
  } catch (err) {
    console.error("whisper transcription failed", err);
    return null;
  }

  if (!transcript) return null;

  const match = detectAyahRange(transcript);
  if (!match) return null;

  return { ...match, transcript };
}
