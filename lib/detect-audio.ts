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

/**
 * Why the local Whisper setup can't be used, or null when it can.
 *
 * The two answers are one word apart and a world apart to fix — a model the
 * server can't see is an environment problem, a binary it can't find is an
 * install one — so they're kept distinct all the way out to the refusal rather
 * than flattened into "Whisper isn't available".
 */
async function whisperUnusableReason(model: string): Promise<string | null> {
  try {
    await fs.access(model);
  } catch {
    // Named with the resolved path because the usual cause is an environment
    // difference rather than a missing download: MODEL_DIR hangs off
    // os.homedir(), so a server started with a different HOME looks for the
    // models somewhere they were never put, while ffmpeg and yt-dlp — found on
    // PATH — keep working and hide the fact that anything is wrong.
    console.error("whisper model not readable", model, "HOME=", os.homedir());
    return `The whisper model isn't readable at ${model}.`;
  }
  try {
    // --help exits non-zero on some builds; reaching the binary is the point.
    await execFileAsync(WHISPER_BIN, ["--help"], { timeout: 15_000 });
    return null;
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") {
      console.error("whisper binary not on PATH", WHISPER_BIN, process.env.PATH);
      return `${WHISPER_BIN} isn't on the server's PATH.`;
    }
    return null;
  }
}

/** Whether the local Whisper setup is usable, so callers can skip cleanly. */
export async function whisperAvailable(
  model: string = WHISPER_MODEL,
): Promise<boolean> {
  return (await whisperUnusableReason(model)) === null;
}

/**
 * The gate couldn't answer, and why — as a sentence that stands on its own.
 *
 * "Couldn't check" used to be a bare null, and the routes turned it into "see
 * the server log". That is not a place you can go: this app is used from a
 * phone, the cause only ever reached `console.error`, and a dev server's
 * console is gone by the time anyone reads the refusal. A TikTok import was
 * refused this way in Aug 2026 and the reason is still unknown — it could not
 * be reproduced afterwards, because the one copy of it had been printed to a
 * terminal nobody was watching. So the reason travels with the refusal now.
 */
export type CheckUnavailable = {
  ok: false;
  reason: "unchecked";
  /** Already user-facing: names the command that failed and what it said. */
  message: string;
};

export type RecitationCheck = RecitationVerdict | CheckUnavailable;

/** Narrows a check to the "couldn't ask" case rather than a "no" answer. */
export function isUnchecked(check: RecitationCheck): check is CheckUnavailable {
  return !check.ok && check.reason === "unchecked";
}

function unchecked(message: string): CheckUnavailable {
  return { ok: false, reason: "unchecked", message };
}

/**
 * A command the gate depends on failed, described for the refusal message.
 *
 * `retryable` is false only where trying again cannot help: a binary that isn't
 * on PATH won't appear on a second attempt, and a command *we* killed for
 * running over its timeout would just be killed again ten minutes later — on a
 * phone, that second wait costs more than the refusal does. Everything else —
 * a non-zero exit, a signal from outside — is the kind of thing that happens
 * once, which is exactly what SAMPLE_ATTEMPTS exists for.
 */
class ToolFailure extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** The last thing a failed command said, which is usually the only useful part. */
function lastStderrLine(stderr: unknown): string | null {
  if (typeof stderr !== "string") return null;
  const lines = stderr.trim().split("\n").filter(Boolean);
  return lines.length > 0 ? lines[lines.length - 1].trim() : null;
}

/**
 * Runs one of the gate's child processes, turning a failure into a ToolFailure
 * that already knows how it should be worded.
 *
 * `tool` is the plain name rather than the resolved path: the path is an
 * implementation detail of this file, and "ffmpeg" is what someone reading the
 * message needs to hear.
 */
async function runTool(
  tool: string,
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
): Promise<string> {
  try {
    const { stdout } = await execFileAsync(file, args, options);
    return stdout;
  } catch (err) {
    const e = err as {
      code?: number | string;
      signal?: string | null;
      killed?: boolean;
      stderr?: string;
    };
    const detail = lastStderrLine(e.stderr);

    if (e.code === "ENOENT") {
      throw new ToolFailure(`${tool} isn't on the server's PATH.`, false);
    }
    // execFile sets `killed` when it was the one to stop the process, which
    // here only happens on our own timeout.
    if (e.killed) {
      throw new ToolFailure(`${tool} took too long and was stopped.`, false);
    }

    const what = e.signal
      ? `${tool} was killed by ${e.signal}`
      : `${tool} exited with code ${e.code ?? "unknown"}`;
    // Ends in exactly one full stop whether or not stderr punctuated itself —
    // the caller appends another sentence after this one.
    const sentence = (detail ? `${what}: ${detail}` : what).replace(/[.\s]+$/, "");
    throw new ToolFailure(`${sentence}.`, true);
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
 * How many times the sample is attempted before the recording is turned away.
 *
 * The gate is the one check in the app that *refuses work* when it can't run,
 * and by the time it runs an import has already spent a download and a
 * transcode — so a child process dying once shouldn't cost all of that. Two
 * attempts, not more: if whisper or ffmpeg fails twice in a row the problem is
 * the machine rather than a hiccup, and every further attempt is another few
 * seconds of someone holding a phone waiting to be told no.
 *
 * The pause is there because the failures worth retrying are contended ones —
 * whisper allocating half a gigabyte and a Metal device on a laptop that is
 * also running the dev server, the browser and ffmpeg. Retrying instantly
 * retries into the same moment.
 */
const SAMPLE_ATTEMPTS = 2;
const SAMPLE_RETRY_DELAY_MS = 1_500;

/**
 * Transcribes a few stretches from across the recording, pooled into one text.
 *
 * Deliberately not transcribeArabic with a longer cap: that function reads the
 * opening in order to *identify* a passage, where reading on past the first
 * five minutes buys nothing. This one is asked whether the recording is
 * recitation throughout, which the opening cannot answer.
 *
 * Reports why it couldn't run rather than just that it couldn't, so a caller
 * can tell "not recitation" from "couldn't check" *and* say which — see
 * CheckUnavailable.
 */
export async function transcribeSample(
  audioPath: string,
  durationSeconds: number,
): Promise<{ ok: true; transcript: string } | CheckUnavailable> {
  const unusable = await whisperUnusableReason(VERIFY_MODEL);
  if (unusable) return unchecked(unusable);

  for (let attempt = 1; ; attempt++) {
    try {
      return { ok: true, transcript: await runSample(audioPath, durationSeconds) };
    } catch (err) {
      // Still logged in full — the message carries a sentence, the log keeps
      // the stack for whoever is at a terminal.
      console.error(
        `sample transcription failed (attempt ${attempt} of ${SAMPLE_ATTEMPTS})`,
        err,
      );

      const failure =
        err instanceof ToolFailure
          ? err
          : new ToolFailure(`The check couldn't be run: ${String(err)}`, false);

      if (!failure.retryable) return unchecked(failure.message);
      if (attempt >= SAMPLE_ATTEMPTS) {
        return unchecked(`${failure.message} Tried ${SAMPLE_ATTEMPTS} times.`);
      }
      await new Promise((resolve) => setTimeout(resolve, SAMPLE_RETRY_DELAY_MS));
    }
  }
}

/** One attempt at the sample: cut the windows out, transcribe them. */
async function runSample(
  audioPath: string,
  durationSeconds: number,
): Promise<string> {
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

    await runTool(
      "ffmpeg",
      FFMPEG,
      ["-y", "-loglevel", "error", ...args, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wavPath],
      { timeout: CONVERT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    );

    const stdout = await runTool(
      "whisper",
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
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Whether a recording is Qur'an recitation, decided from the audio.
 *
 * A `reason: "unchecked"` result means the question couldn't be asked — whisper
 * missing, or a command that died — which is not the same answer as "no", and
 * callers are expected to treat it differently. Use `isUnchecked` to tell them
 * apart; its `message` is what the person who hit it should be shown.
 */
export async function verifyRecitation(
  audioPath: string,
  durationSeconds: number,
): Promise<RecitationCheck> {
  const sample = await transcribeSample(audioPath, durationSeconds);
  if (!sample.ok) return sample;
  return verdict(sample.transcript);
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
