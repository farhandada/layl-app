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
import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { detectAyahRange, type DetectionResult } from "@/lib/detect-ayah";
import { verdict, type RecitationVerdict } from "@/lib/recitation-check";

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const WHISPER_BIN = process.env.WHISPER_BIN || "whisper-cli";
const MODEL_DIR = path.join(os.homedir(), ".cache", "whisper-models");
const WHISPER_MODEL =
  process.env.WHISPER_MODEL || path.join(MODEL_DIR, "ggml-base.bin");

/**
 * The model the recitation gate transcribes with, which is allowed to be a
 * better one than detection uses.
 *
 * Identifying a passage and deciding whether something is recitation at all are
 * not equally hard for the base model. Base transcribes murattal well enough to
 * locate it, but mangles mujawwad past recognition: an Abdul Basit recording
 * scored 0.324 against a 0.6 bar and would have been turned away as not being
 * Qur'an. On `small` the same recording scores 0.707. That costs ~6 seconds
 * more per upload — 7.6s to 13.6s on an M4, flat regardless of length, since
 * the gate only ever hears three minutes.
 *
 * Falls back to whatever detection uses when `small` isn't on disk, so nothing
 * has to be downloaded for this to work; the consequence of the fallback is
 * that heavily melismatic recitation gets rejected. Fetch it with:
 *
 *   curl -fsSL -o ~/.cache/whisper-models/ggml-small.bin \
 *     https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
 */
const VERIFY_MODEL = (() => {
  if (process.env.WHISPER_VERIFY_MODEL) return process.env.WHISPER_VERIFY_MODEL;
  const small = path.join(MODEL_DIR, "ggml-small.bin");
  return existsSync(small) ? small : WHISPER_MODEL;
})();

/**
 * Only the opening stretch is transcribed.
 *
 * Detection needs enough words to locate the passage, not the whole recording:
 * five minutes is far more than enough, and it caps the cost of importing a
 * two-hour surah. Long recordings almost always name their surah in the title
 * anyway, and this path only runs when the title told us nothing.
 */
export const MAX_TRANSCRIBE_SECONDS = 300;

const CONVERT_TIMEOUT_MS = 2 * 60_000;
const TRANSCRIBE_TIMEOUT_MS = 10 * 60_000;

/**
 * Ayah fields are nullable here where DetectionResult's are not: the matcher
 * always locates a run in the text it was given, but on a recording longer
 * than MAX_TRANSCRIBE_SECONDS that text is only the opening, so the range is
 * withheld rather than reported for the whole. Null means "the whole surah",
 * the same as on Track.
 */
export type AudioDetection = Omit<DetectionResult, "ayahStart" | "ayahEnd"> & {
  ayahStart: number | null;
  ayahEnd: number | null;
  transcript: string;
  /** The recording outran the transcript, so only the surah is trustworthy. */
  truncated: boolean;
};

/** Whether the local Whisper setup is usable, so callers can skip cleanly. */
export async function whisperAvailable(
  model: string = WHISPER_MODEL,
): Promise<boolean> {
  try {
    await fs.access(model);
  } catch {
    // Logged with the resolved path because the usual cause is an environment
    // difference rather than a missing download: MODEL_DIR hangs off
    // os.homedir(), so a server started with a different HOME looks for the
    // models somewhere they were never put, while ffmpeg and yt-dlp — found on
    // PATH — keep working and hide the fact that anything is wrong.
    console.error("whisper model not readable", model, "HOME=", os.homedir());
    return false;
  }
  try {
    // --help exits non-zero on some builds; reaching the binary is the point.
    await execFileAsync(WHISPER_BIN, ["--help"], { timeout: 15_000 });
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") {
      console.error("whisper binary not on PATH", WHISPER_BIN, process.env.PATH);
      return false;
    }
    return true;
  }
}

/**
 * Why the recitation check couldn't run, worded for the person who hit it.
 *
 * `transcribeSample` collapses every failure into null — a missing binary, a
 * missing model, an ffmpeg error, a whisper crash — and the routes used to
 * report all of them as "Whisper isn't available on the server." That is a
 * claim the code never actually tested, and it sends you looking at the
 * install when the install is fine. Re-asking here costs one `--help` and one
 * `fs.access`, and is the difference between a true message and a guess.
 */
export async function recitationCheckFailureReason(): Promise<string> {
  return (await whisperAvailable(VERIFY_MODEL))
    ? "The check itself failed to run — see the server log."
    : "Whisper isn't available on the server.";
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
 * Seconds sampled from each place the recording is checked, and how many
 * places.
 *
 * The recitation gate doesn't need to hear everything — it needs enough of the
 * recording, from enough of it, to tell recitation from anything else. Three
 * minutes total keeps the check flat regardless of length: a 58-minute upload
 * costs the same few seconds of whisper as a five-minute one.
 *
 * Spread rather than taken from the front because the front is exactly where a
 * recording lies about itself. An hour of podcast behind thirty seconds of
 * Bismillah passes a check that only listens to the opening; it does not pass
 * one that also listens at the middle and the end.
 */
const SAMPLE_WINDOW_SECONDS = 60;
const SAMPLE_WINDOWS = 3;

/** The offsets to sample from a recording of this length. */
function sampleOffsets(durationSeconds: number): number[] {
  const span = SAMPLE_WINDOW_SECONDS * SAMPLE_WINDOWS;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= span) return [];

  // Evenly spaced, and pulled in from both ends: recordings routinely open on
  // silence or a title card and close on one, and neither says anything about
  // what the recording is.
  const usable = durationSeconds - SAMPLE_WINDOW_SECONDS;
  return Array.from({ length: SAMPLE_WINDOWS }, (_, i) =>
    Math.max(0, Math.round((usable * (i + 0.5)) / SAMPLE_WINDOWS)),
  );
}

/**
 * Transcribes a few stretches from across the recording, pooled into one text.
 *
 * Deliberately not transcribeArabic with a longer cap: that function reads the
 * opening in order to *identify* a passage, where reading on past the first
 * five minutes buys nothing. This one is asked whether the recording is
 * recitation throughout, which the opening cannot answer.
 *
 * Returns null when whisper is missing or fails, so a caller can tell "not
 * recitation" apart from "couldn't check".
 */
export async function transcribeSample(
  audioPath: string,
  durationSeconds: number,
): Promise<string | null> {
  if (!(await whisperAvailable(VERIFY_MODEL))) return null;

  const offsets = sampleOffsets(durationSeconds);
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-sample-"));
  const wavPath = path.join(workDir, "sample.wav");

  try {
    // Short enough to read whole; sampling it would only add seams.
    const args =
      offsets.length === 0
        ? ["-i", audioPath, "-t", String(SAMPLE_WINDOW_SECONDS * SAMPLE_WINDOWS)]
        : [
            ...offsets.flatMap((offset) => [
              "-ss",
              String(offset),
              "-t",
              String(SAMPLE_WINDOW_SECONDS),
              "-i",
              audioPath,
            ]),
            "-filter_complex",
            `${offsets.map((_, i) => `[${i}:a]`).join("")}concat=n=${offsets.length}:v=0:a=1[out]`,
            "-map",
            "[out]",
          ];

    await execFileAsync(
      FFMPEG,
      ["-y", "-loglevel", "error", ...args, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wavPath],
      { timeout: CONVERT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );

    const { stdout } = await execFileAsync(
      WHISPER_BIN,
      [
        "-m",
        VERIFY_MODEL,
        "-f",
        wavPath,
        "-l",
        "ar", // forced, same as everywhere else — see transcribeArabic
        "--no-timestamps",
        "-np",
      ],
      { timeout: TRANSCRIBE_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
    );

    return stdout.trim();
  } catch (err) {
    console.error("sample transcription failed", err);
    return null;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Whether a recording is Qur'an recitation, decided from the audio.
 *
 * Null means the question couldn't be asked — whisper missing, or ffmpeg
 * unable to read the file — which is not the same answer as "no", and callers
 * are expected to treat it differently.
 */
export async function verifyRecitation(
  audioPath: string,
  durationSeconds: number,
): Promise<RecitationVerdict | null> {
  const transcript = await transcribeSample(audioPath, durationSeconds);
  if (transcript === null) return null;
  return verdict(transcript);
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
  durationSeconds?: number,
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

  // The transcript stops at MAX_TRANSCRIBE_SECONDS, so on anything longer the
  // matched run describes *the opening*, not the recording. Reporting it as
  // the ayah range is how a 14-minute Ash-Shu'ara came back as "ayahs 1–2":
  // whisper heard the first five minutes, matched the first two ayat, and the
  // remaining nine minutes — most of the surah — went unseen and unrecorded.
  //
  // The surah survives, because naming it only needs the opening. The range
  // does not: both null already means "the whole surah" (see Track.ayahStart),
  // which is both the honest answer here and the likely one, since a recording
  // this much longer than its detected range is usually the surah entire.
  //
  // Not a scoring fix — the matcher was right about what it was given. Widening
  // the transcript instead would mean transcribing hours of audio to label it,
  // which is what the cap exists to prevent.
  if (durationSeconds !== undefined && durationSeconds > MAX_TRANSCRIBE_SECONDS) {
    return {
      ...match,
      ayahStart: null,
      ayahEnd: null,
      transcript,
      // Partial evidence, so it goes to review rather than being applied
      // silently — the surah is a guess made from a fraction of the audio.
      truncated: true,
    };
  }

  return { ...match, transcript, truncated: false };
}
