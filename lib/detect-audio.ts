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
import { detectAyahRange, placeWords, type DetectionResult } from "@/lib/detect-ayah";
import { arabicWords, wordsMatch } from "@/lib/arabic";
import { BASMALA_WORDS, loadBySurah } from "@/lib/quran-corpus";
import { ayahSpan } from "@/lib/detect-boundaries";
import { verdict, type RecitationVerdict } from "@/lib/recitation-check";
import { analyseLeadingSilence, probeDuration } from "@/lib/audio-trim";

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const WHISPER_BIN = process.env.WHISPER_BIN || "whisper-cli";
const MODEL_DIR = path.join(os.homedir(), ".cache", "whisper-models");
/**
 * Detection's model: the Qur'an fine-tune wherever it has been built, general
 * `base` only where it hasn't.
 *
 * The default used to be `ggml-base.bin` outright, and `.env.worker` — which
 * the home import worker loads *instead of* `.env` — never set WHISPER_MODEL.
 * So every import drained on the Mac was labelled by general Whisper while the
 * fine-tune sat in the same folder, and production's Actions drainer (which
 * sets it in the image) labelled the same link better. Found in Nov 2026 by
 * reading the env file's names, not by any test: nothing reports which model
 * wrote a label. Preferring the file by name makes that unrepresentable for
 * any machine where `scripts/build-quran-model.sh` has been run.
 */
const WHISPER_MODEL = (() => {
  if (process.env.WHISPER_MODEL) return process.env.WHISPER_MODEL;
  const quran = path.join(MODEL_DIR, "ggml-quran-base.bin");
  return existsSync(quran) ? quran : path.join(MODEL_DIR, "ggml-base.bin");
})();

/** Detection's model, for a caller that asks the Qur'an fine-tune itself (lib/cut-gate.ts). */
export const DETECTION_MODEL = WHISPER_MODEL;

/**
 * The model the recitation gate transcribes with, which is deliberately **not**
 * the model detection uses.
 *
 * Identifying a passage and deciding whether something is recitation at all are
 * different jobs, and the better a model is at the first the worse it is at the
 * second. Detection runs a Whisper fine-tuned on Qur'anic recitation
 * (tarteel-ai/whisper-base-ar-quran), which is far better at reading mujawwad —
 * measured over three recordings, the fraction of the transcript the corpus
 * explains went 0.784 → 0.950, 0.685 → 0.862 and 0.589 → 0.907.
 *
 * That model is trained to emit Qur'anic Arabic, which is exactly what the gate
 * must not have. The gate works by asking how much of a transcript the Qur'an
 * explains, and it only means anything while a *podcast* transcribes into text
 * that doesn't look Qur'anic. Measured on the same fine-tune: an Arabic news
 * bulletin scored 0.195 under `small` and 0.290 under it, and a lecture quoting
 * hadith went 0.400 → 0.484 against a 0.6 bar. Nothing was let through, but the
 * worst real negative on record — an Arabic nasheed — already sits at 0.500,
 * and that much inflation puts it on the threshold. A gate on a Qur'an-tuned
 * model is a gate that gradually stops being one.
 *
 * `small` stays here because it is general *and* good enough on melisma: base
 * scored an Abdul Basit recording at 0.324 and would have refused it as not
 * being Qur'an; small scores the same recording 0.707. Fetch it with:
 *
 *   curl -fsSL -o ~/.cache/whisper-models/ggml-small.bin \
 *     https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
 */
const VERIFY_MODEL = (() => {
  if (process.env.WHISPER_VERIFY_MODEL) return process.env.WHISPER_VERIFY_MODEL;

  const small = path.join(MODEL_DIR, "ggml-small.bin");
  if (existsSync(small)) return small;

  // Falling back to the detection model used to be harmless — both were
  // general Whisper, and the cost was only that melisma got rejected. It is
  // not harmless now: if detection is the Qur'an fine-tune, this hands the gate
  // the one model that must never hold it. Still falls back, because a gate
  // that cannot run refuses every upload, but it says so — silently becoming
  // permissive is the failure nobody would notice.
  console.error(
    "WHISPER_VERIFY_MODEL is not set and no general ggml-small.bin was found, " +
      `so the recitation gate is falling back to the detection model (${WHISPER_MODEL}). ` +
      "If that is a Qur'an fine-tune, the gate is now scoring non-Qur'an audio " +
      "as more Qur'anic than it is. See the comment above VERIFY_MODEL.",
  );
  return WHISPER_MODEL;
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
 * The timeout for transcribing a *whole* recording, which has to scale with it.
 *
 * A flat ten minutes is right for everything else here — detection stops at
 * MAX_TRANSCRIBE_SECONDS and the gate samples three minutes, so both are
 * bounded no matter how long the recording is. Transcribing end to end is not
 * bounded, and the flat limit silently made long recitations impossible:
 * aligning the 27-minute Taraweeh recording was killed at 679 seconds, and the
 * library holds a 2.7-hour Al-Baqarah that would need the better part of an
 * hour.
 *
 * Twice realtime, with the flat limit as a floor for short files. Measured
 * whisper runs between 0.14x and 0.44x realtime here depending on what else
 * the machine is doing, so 2x is several times the worst observed pace — which
 * is what a timeout is for. It is meant to catch a process that has hung, not
 * to have an opinion about how long a recitation is.
 */
function wholeFileTimeoutMs(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return TRANSCRIBE_TIMEOUT_MS;
  }
  // Rounded because execFile rejects a fractional timeout outright with
  // ERR_OUT_OF_RANGE, and a probed duration is very rarely a whole number.
  return Math.max(TRANSCRIBE_TIMEOUT_MS, Math.round(durationSeconds * 2000));
}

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
 * Whether a route should hand work to the queue rather than run it inline.
 *
 * Whisper's presence was the only input to this, on the reasoning that a server
 * which cannot transcribe must queue or refuse. That is still true, but it is
 * no longer the only reason to queue, and inferring placement from a file being
 * on disk turned out to be wrong in the direction that hurts: the deployed
 * image *ships* whisper, so `whisperAvailable()` answered true on a 512MB
 * instance and every upload ran inline on a box measured at 494MB for the gate
 * alone. The queue existed and never once fired in production.
 *
 * The other reason is time. On a small shared vCPU the pipeline runs for
 * minutes, and running it inline means a phone holds an HTTP connection open
 * for all of it — which mobile data will drop long before the work finishes.
 * Queueing returns a 202 immediately and lets the worker take as long as it
 * needs, on the same machine or another one.
 *
 * So placement is stated rather than inferred. PIPELINE_MODE=queue always
 * queues; unset keeps the original behaviour, which is what development wants —
 * a laptop transcribes in seconds and an inline result is far easier to debug.
 * There is deliberately no mode forcing inline: without whisper that would turn
 * every upload into a refusal, and no caller wants that.
 */
export async function shouldQueueWork(): Promise<boolean> {
  if (process.env.PIPELINE_MODE?.trim().toLowerCase() === "queue") return true;
  return !(await whisperAvailable());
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

/**
 * Leading silence past which the transcriber seeks rather than decoding it.
 *
 * **Whisper hallucinates on silence and does not recover.** Measured on a
 * 43-minute Tahajjud recording with 127 seconds of black at the front: 108 of
 * its 109 returned segments were the single word "مرحباً", one per 30-second
 * window, for the *entire* file — including the 41 minutes of clear recitation
 * after the lead-in. `findSections` then reported 0 sections,
 * `findFatihahRecitations` 0, and `splitRecording` bailed with "the recitation
 * didn't match the corpus". Seeking past the silence and transcribing the same
 * file returned 81 real segments opening on Al-Fatihah. Nothing about the
 * recitation was hard; the decoder was simply still stuck in the loop the
 * silence started it in.
 *
 * `analyseLeadingSilence` already measures this and reports `audioStartsAt`
 * even when it declines to trim — on that recording it declined, because 127s
 * is over its 120s cap by seven seconds. That cap is a bound on how much audio
 * may be *destroyed*, which is the right question for trimming and the wrong
 * one here: seeking costs nothing and discards nothing, since the offset is
 * added straight back onto every timestamp below. So this reads `audioStartsAt`
 * and ignores the verdict.
 *
 * The floor is low because skipping is close to free and the exact amount of
 * silence needed to derail the decoder isn't known — only that 127s does it.
 */
const SKIP_LEADING_SILENCE_OVER_SECONDS = 2;

/**
 * Kept in front of the first sound when seeking past a lead-in.
 *
 * silencedetect reports where the noise floor is crossed, which is fractionally
 * after the breath before the first word. Starting exactly there risks clipping
 * the opening syllable of the Bismillah, and the opening is where transcription
 * is already weakest — see START_SNAP_AYAH in detect-boundaries.ts.
 */
const LEAD_IN_PRE_ROLL_SECONDS = 1;

/**
 * Characters a line may reach before it is split, when fine timestamps are
 * asked for.
 *
 * Lands lines at roughly ten seconds of recitation, against the thirty a
 * default whisper segment runs to. Always paired with `-sow`: `-ml` on its own
 * splits mid-word — measured, it cut "يَكُونُوا" into "يَكُونُ" and "وا" — and a
 * word broken across a line boundary is a word the corpus can no longer match,
 * at every boundary, which is exactly the cost the finer lines were bought to
 * avoid.
 */
const FINE_LINE_CHARS = 40;


/** A word, with the moment whisper says it began. */
export type TranscriptWord = {
  text: string;
  startSeconds: number;
  /**
   * When it stopped, where that was measured (`lib/measured-words.ts`).
   * Whisper reports onsets only, so a whisper transcript leaves this out and
   * a word is taken to last until the next one begins.
   */
  endSeconds?: number;
};

/** A line of transcript with the time it was said. */
export type TranscriptSegment = {
  startSeconds: number;
  endSeconds: number;
  text: string;
  /**
   * Per-word onsets, when fine timestamps were asked for.
   *
   * Present only under `{ fine: true }`, which adds `-ojf` so whisper reports
   * each token's own offset. Everything that just reads a line's text ignores
   * this; alignment uses it because the alternative — spreading a line's words
   * evenly across its span — assumes a constant speaking rate, and mujawwad is
   * the opposite of that. Absent means fall back to the even spread.
   */
  words?: TranscriptWord[];
};

type WhisperToken = {
  text?: string;
  offsets?: { from?: number; to?: number };
};

type WhisperJson = {
  transcription?: {
    offsets?: { from?: number; to?: number };
    text?: string;
    tokens?: WhisperToken[];
  }[];
};

/**
 * How much of the front of a recording is read when looking for the formula
 * the recitation opens with.
 *
 * Short, and that is load bearing rather than an economy. Whisper spreads what
 * it hears across the window it is given, so the longer the window the more
 * likely the formula is run together with the ayat after it into one line that
 * can no longer be told apart. Measured over six recordings from six reciters,
 * asking for the first 12 or 15 seconds returned the Basmala as its own line
 * every time; at 20 and 30 seconds a Maher Al Meaqli Ash-Shams came back as a
 * single 18.6-second line running from the formula into ayah 5. Twelve is the
 * shorter of the two that worked, which leaves the most room before the length
 * that didn't, and still holds the longest Basmala measured here — 6.9s, Abu
 * Bakr Al Shatri's Ad-Duha — with seconds to spare.
 */
const OPENING_FORMULA_SEARCH_SECONDS = 12;

/**
 * Longest lead-in that may be skipped as an opening formula.
 *
 * A bound on the damage if the check is ever wrong, since skipping past real
 * recitation loses those ayat from the timeline entirely. Nothing measured
 * comes close — the longest was 6.9s — so a figure beyond this is evidence the
 * line was not the formula after all, whatever it read as, and doing nothing is
 * the better answer.
 */
const MAX_OPENING_FORMULA_SECONDS = 10;

/**
 * Whether a line is the Basmala and nothing else.
 *
 * "And nothing else" is the whole safety property. Whisper sometimes returns
 * the formula and the first several ayat as one long line — measured, a Maher
 * Al Meaqli Ash-Shams came back as a single 18.6-second line running from the
 * Basmala into ayah 5 — and taking *that* line's end as the lead-in would skip
 * past real recitation and lose those ayat from the timeline. So a line is only
 * believed when it is the formula alone, give or take a word.
 *
 * Three of the four words rather than all four because the general model is
 * being asked to read mujawwad, which it does imperfectly: "الرحيم" came back
 * as "الرحيب" on one of the five. A word of slack in the length for the same
 * reason — whisper prefixes a stray token now and then, and one line arrived as
 * "5] بسم الله الرحمن الرحيم".
 */
function readsAsBasmala(text: string): boolean {
  const heard = arabicWords(text);
  if (heard.length < 3 || heard.length > BASMALA_WORDS + 1) return false;

  const basmala = loadBySurah().get(1)?.[0]?.words.slice(0, BASMALA_WORDS) ?? [];
  if (basmala.length < BASMALA_WORDS) return false;

  let matched = 0;
  let at = 0;
  for (const word of basmala) {
    for (let i = at; i < heard.length; i++) {
      if (wordsMatch(heard[i], word)) {
        matched++;
        at = i + 1;
        break;
      }
    }
  }
  return matched >= BASMALA_WORDS - 1;
}

/**
 * Whether a line *opens* on the Basmala's first two words, "بسم الله", in
 * place: the half of the formula the general model reliably gets right.
 */
export function opensOnFormula(text: string): boolean {
  const heard = arabicWords(text);
  const basmala = loadBySurah().get(1)?.[0]?.words.slice(0, 2) ?? [];
  return basmala.length === 2 && heard.length >= 2 && wordsMatch(heard[0], basmala[0]) && wordsMatch(heard[1], basmala[1]);
}

export type OpeningFormula = {
  /** The general model's first line reads as the Basmala and nothing else. */
  heard: boolean;
  /** Where it ends, when that line is short enough to believe (else 0). */
  endsAt: number;
  /** That line at least opens on "بسم الله" (`opensOnFormula`). */
  opensOnFormula: boolean;
};

/**
 * Whether the Basmala was said, on two witnesses where one isn't enough.
 *
 * The general model alone (`heard`) misses reciters it hears poorly. Ahmad's
 * TikToks (Dec 16 2026): Al-Bayyinah came back "بسم الله ورحماً وحيم", An-Naba
 * "بسم الله وحمانا مهيم", Al-Isra "بسم الله الرحمن" and the last word looped
 * seven times. No Basmala line went to forced alignment, which must place
 * every word somewhere, and Al-Bayyinah's ayah 1 ("لم يكن…", said at 6.0s)
 * was timed from 3.17s, inside "ar-rahim".
 *
 * So a first line that opens on "بسم الله" counts when the alignment
 * transcript (the Qur'an fine-tune) independently reads its own first line
 * as the Basmala alone: "لسم الله الرحمن الرحيم لم" on Al-Bayyinah, the
 * formula whole on An-Naba. The fine-tune is the model that *skips* the
 * Basmala (one of five recordings in openingFormulaSeconds' measurement), so
 * when it writes it out, the formula was there; Al-Isra's fine-tune line
 * opens on "سبحان" and stays as it was. Two models, two readings: an
 * isti'adha or a talk opens on neither.
 */
export function basmalaHeard(
  opening: OpeningFormula,
  alignmentFirstLine: string | null | undefined,
  /**
   * A refine transcribes nothing, so it has no fine-tune line: a Basmala
   * row the stored timeline already holds (put there by an alignment that
   * had both witnesses) stands in for it.
   */
  storedFormula = false,
): boolean {
  if (opening.heard) return true;
  if (!opening.opensOnFormula) return false;
  return storedFormula || (!!alignmentFirstLine && readsAsBasmala(alignmentFirstLine));
}

/**
 * Seconds of opening formula in front of the recitation, which nothing times.
 *
 * Every surah recording but At-Tawbah's opens with the Basmala, and the corpus
 * deliberately does not carry it — it is printed onto ayah 1 but is not part of
 * it. The detection model agrees, and skips it: of six recordings from six
 * reciters, five open with a Basmala and the fine-tune transcribed it in one of
 * those five. That leaves three to seven seconds at the front of the file that
 * no transcript accounts
 * for, and whisper does not simply ignore it — it decodes in thirty-second
 * windows and spreads the words it *did* hear across the whole window, so every
 * timestamp in the first window comes back early by roughly the length of the
 * formula. Measured on Hani Arrifai's Al-Mutaffifin, ayah 1 was timed at 0.00s
 * when it is recited at 4.8s, ayah 2 at 3.31s against 8.3s, and ayah 3 at
 * 10.88s against 14.5s; the error decays to nothing by the end of the window
 * and the rest of the recording is accurate. Reading along, that is a highlight
 * running several seconds ahead of the reciter for the opening of every surah
 * in the library.
 *
 * The cure is the one the leading-silence skip above already uses: seek past
 * the audio nothing will account for, and add the offset back onto every
 * timestamp. What is needed for that is where the formula ends.
 *
 * Asked of the **general** model rather than the Qur'an fine-tune, and that is
 * the point rather than an implementation detail. The fine-tune is better at
 * recitation precisely because it is biased toward emitting Qur'anic text, and
 * the Basmala is the one utterance it reliably declines to emit; the general
 * `small` the recitation gate already carries returned it as its own line on
 * all five, and on the one recording whose true boundary was measured
 * independently it landed 0.3s under it — under being the safe direction, since
 * what is left over is a fraction of the formula rather than the start of an
 * ayah. The two models doing opposite jobs is the same division CLAUDE.md
 * records for the gate.
 *
 * Returns 0 whenever it isn't sure — no Basmala heard, whisper unavailable, a
 * line that runs on past the formula. Zero is the old behaviour, so the failure
 * mode of this check is the bug it was written to fix, never a worse one.
 */
export async function openingFormulaSeconds(audioPath: string): Promise<number> {
  return (await openingFormula(audioPath)).endsAt;
}

/**
 * What `openingFormulaSeconds` hears, with *whether* kept apart from *where*.
 *
 * The two are different questions with different evidence. Where the formula
 * ends has to be right to skip past it, so a line that runs on past
 * MAX_OPENING_FORMULA_SECONDS answers 0 there. Whether it was said at all is
 * all forced alignment needs — it measures where for itself — and a Basmala
 * line that whisper stretched is still a Basmala. Found on Maher Al Meaqli's
 * Al-Fatihah (Nov 2026): the general `small` returned "بسم الله الرحمن الرحيم"
 * as one line from 0 to 12s, the whole search window, when forced alignment
 * puts ayah 2 at 4.46s; the old single answer was 0, so the Basmala — ayah 1
 * of Al-Fatihah — was never timed and following along began a line late.
 * `heard` is the first line reading as the Basmala and nothing else, the same
 * "alone" test as before, so a recording that opens on anything else is
 * unchanged.
 */
export async function openingFormula(
  audioPath: string,
): Promise<OpeningFormula> {
  const none = { heard: false, endsAt: 0, opensOnFormula: false };
  if (await whisperUnusableReason(VERIFY_MODEL)) return none;

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-lead-in-"));
  const wavPath = path.join(workDir, "head.wav");
  const outBase = path.join(workDir, "head");

  try {
    await execFileAsync(
      FFMPEG,
      [
        "-y",
        "-loglevel",
        "error",
        "-i",
        audioPath,
        "-t",
        String(OPENING_FORMULA_SEARCH_SECONDS),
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
        VERIFY_MODEL,
        "-f",
        wavPath,
        "-l",
        "ar",
        // The same short lines the alignment transcript asks for. Whisper's
        // default line is the whole decode window, which would run the formula
        // and the ayat after it together and fail readsAsBasmala every time.
        "-ml",
        String(FINE_LINE_CHARS),
        "-sow",
        "-oj",
        "-of",
        outBase,
        "-np",
      ],
      { timeout: TRANSCRIBE_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
    );

    const parsed = JSON.parse(await fs.readFile(`${outBase}.json`, "utf8")) as WhisperJson;

    // Walk the lines from the front while they are still formula, so a
    // recording that says the isti'adhah before the Basmala would be handled
    // by whichever of them this learns to recognise. Only the Basmala is
    // recognised today — nothing in the library has been measured opening any
    // other way, and a formula this doesn't know simply leaves the lead-in at
    // whatever the ones before it reached.
    let endsAt = 0;
    const firstLine = (parsed.transcription ?? [])[0]?.text ?? "";
    for (const entry of parsed.transcription ?? []) {
      const to = entry.offsets?.to;
      if (typeof to !== "number" || !readsAsBasmala(entry.text ?? "")) break;
      endsAt = to / 1000;
    }

    return {
      heard: endsAt > 0,
      endsAt: endsAt > 0 && endsAt <= MAX_OPENING_FORMULA_SECONDS ? endsAt : 0,
      opensOnFormula: opensOnFormula(firstLine),
    };
  } catch (err) {
    // Best effort by design: the caller carries on without a lead-in, which is
    // how this ran before the check existed.
    console.error("opening-formula check failed", err);
    return none;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Groups whisper's tokens into words, keeping each word's first onset.
 *
 * Tokens are sub-word pieces and a new word is the one that arrives with a
 * leading space, which is how whisper's vocabulary marks a boundary. Special
 * tokens are bracketed ("[_BEG_]") and carry no time worth having.
 */
function wordsFromTokens(tokens: WhisperToken[], skipSeconds: number): TranscriptWord[] {
  const words: TranscriptWord[] = [];

  for (const token of tokens) {
    const raw = token.text ?? "";
    if (!raw.trim() || raw.startsWith("[")) continue;

    const from = token.offsets?.from;
    if (typeof from !== "number") continue;
    const startSeconds = from / 1000 + skipSeconds;

    if (raw.startsWith(" ") || words.length === 0) {
      words.push({ text: raw.trim(), startSeconds });
    } else {
      words[words.length - 1].text += raw;
    }
  }

  return words.filter((w) => w.text.length > 0);
}

/**
 * Whisper's decode window, and the reason the lead-in matters at all.
 *
 * Timestamps are only ever assigned within one of these, so audio the model
 * doesn't transcribe distorts the window it falls in and nothing beyond it.
 * That is what makes the opening formula fixable in isolation.
 */
const WHISPER_WINDOW_SECONDS = 30;

/**
 * How much audio the corrected opening is re-read from.
 *
 * Only the first decode window's worth is used, but whisper is given more than
 * that: a file that ends mid-window makes it decode a short final window, and
 * the seam is better placed well inside what it heard than at the edge of it.
 */
const OPENING_REDO_SECONDS = 45;

/** One transcription pass: convert, transcribe, read the offsets back. */
async function timestampedPass(
  audioPath: string,
  options: {
    fine: boolean;
    /** Seconds seeked past, added back onto every timestamp returned. */
    skipSeconds: number;
    /** How much to read from there; the whole of the rest when absent. */
    seconds?: number;
    timeoutMs: number;
  },
): Promise<TranscriptSegment[] | null> {
  const { fine, skipSeconds, seconds, timeoutMs } = options;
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
        // Before -i so ffmpeg seeks instead of decoding the silence.
        ...(skipSeconds > 0 ? ["-ss", String(skipSeconds)] : []),
        "-i",
        audioPath,
        // Only the opening pass caps this. The whole file matters otherwise,
        // unlike passage detection.
        ...(seconds ? ["-t", String(seconds)] : []),
        "-ar",
        "16000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        wavPath,
      ],
      // Scaled too, not CONVERT_TIMEOUT_MS: the other callers hand ffmpeg a
      // few minutes of audio at most, while this one decodes the whole file,
      // and the 2.7-hour Al-Baqarah in the library takes longer than the flat
      // two minutes allows.
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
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
        // `fine` caps a line at FINE_LINE_CHARS instead of whisper's default,
        // which is the whole 30-second decode window. Section finding wants
        // the coarse lines — its window is measured in them — but follow-along
        // is timing single ayat and a 30-second line means four ayat sharing
        // one timestamp and three interpolated positions between them.
        // -ojf as well, for the per-token offsets wordsFromTokens reads.
        ...(fine ? ["-ml", String(FINE_LINE_CHARS), "-sow", "-ojf"] : []),
        "-oj",
        "-of",
        outBase,
        "-np",
      ],
      { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 },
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

      const words = entry.tokens
        ? wordsFromTokens(entry.tokens, skipSeconds)
        : undefined;

      segments.push({
        startSeconds: from / 1000 + skipSeconds,
        endSeconds: to / 1000 + skipSeconds,
        text,
        ...(words && words.length > 0 ? { words } : {}),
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
 *
 * `skipOpeningFormula` re-reads the opening past the Basmala and splices it in
 * over the first decode window — see openingFormulaSeconds for what that is
 * worth and why. Deliberately a splice rather than transcribing the whole file
 * from the formula's end: seeking moves every window boundary, and a boundary
 * landing somewhere else changes which words whisper drops throughout the
 * recording. Measured on Al-Mutaffifin, transcribing the whole file from 4.5s
 * fixed ayat 1-6 and cost ayat 17-19 and 29 two to four seconds each, because
 * a stretch the model had transcribed under the old phase went missing under
 * the new one. Redoing only the window the formula actually ruins buys the
 * opening and leaves every other ayah's time exactly as it was.
 */
export async function transcribeWithTimestamps(
  audioPath: string,
  options: { fine?: boolean; skipOpeningFormula?: boolean } = {},
): Promise<TranscriptSegment[] | null> {
  if (!(await whisperAvailable())) return null;

  const fine = options.fine ?? false;
  const timeoutMs = wholeFileTimeoutMs(await probeDuration(audioPath));

  // Everything downstream reasons in offsets into the original recording, so
  // whatever is skipped here is added back on before the segments are returned.
  const lead = await analyseLeadingSilence(audioPath);
  const silenceSkip =
    lead.audioStartsAt !== null &&
    lead.audioStartsAt > SKIP_LEADING_SILENCE_OVER_SECONDS
      ? Math.max(0, lead.audioStartsAt - LEAD_IN_PRE_ROLL_SECONDS)
      : 0;
  if (silenceSkip > 0) {
    console.log(
      `transcription: seeking past ${silenceSkip.toFixed(1)}s of leading silence`,
    );
  }

  const whole = await timestampedPass(audioPath, {
    fine,
    skipSeconds: silenceSkip,
    timeoutMs,
  });
  if (!whole || !options.skipOpeningFormula) return whole;

  const leadIn = await openingFormulaSeconds(audioPath);
  // Nothing to redo: no formula heard, or the silence skip already cleared it.
  if (leadIn <= silenceSkip) return whole;

  const opening = await timestampedPass(audioPath, {
    fine,
    skipSeconds: leadIn,
    seconds: OPENING_REDO_SECONDS,
    timeoutMs,
  });
  // Best effort, like the check itself: without it the old opening stands.
  if (!opening) return whole;

  console.log(
    `transcription: opening re-read from ${leadIn.toFixed(1)}s, past the formula`,
  );

  // The seam is the first window's own boundary, which is where the whole-file
  // pass stops being distorted. Lines are kept whole on both sides of it, so a
  // line straddling the seam is timed twice rather than cut in half — the
  // aligner takes an ayah's earliest and latest word either way, and half a
  // line is a line the corpus can no longer place.
  const seam = silenceSkip + WHISPER_WINDOW_SECONDS;
  return [
    ...opening.filter((s) => s.startSeconds < seam),
    ...whole.filter((s) => s.startSeconds >= seam),
  ];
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
  /** Which model listens. The gate's own by default — see VERIFY_MODEL. */
  model: string = VERIFY_MODEL,
): Promise<{ ok: true; transcript: string } | CheckUnavailable> {
  const unusable = await whisperUnusableReason(model);
  if (unusable) return unchecked(unusable);

  for (let attempt = 1; ; attempt++) {
    try {
      return { ok: true, transcript: await runSample(audioPath, durationSeconds, model) };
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

/**
 * One short clip, already 16 kHz mono WAV, transcribed by the gate's
 * **general** model unless told otherwise. For a second opinion on a few
 * seconds that another model has already named — lib/break-check.ts asks it
 * whether a stretch the timeline missed is the ayah the CTC model heard. The
 * general model because the question is how Qur'anic the audio is, which is
 * the question the fine-tune inflates (see VERIFY_MODEL).
 * Throws when whisper can't run; the caller decides what that means.
 */
export async function transcribeClip(wavPath: string, model: string = VERIFY_MODEL): Promise<string> {
  const stdout = await runTool(
    "whisper",
    WHISPER_BIN,
    ["-m", model, "-f", wavPath, "-l", "ar", "--no-timestamps", "-np"],
    { timeout: TRANSCRIBE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
  );
  return stdout.trim();
}

/** One attempt at the sample: cut the windows out, transcribe them. */
async function runSample(
  audioPath: string,
  durationSeconds: number,
  model: string,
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
        model,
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
 * A refusal this close to the bar is asked a second question before it stands.
 *
 * The gate scores how Qur'anic a transcript's word *pairs* are, from a general
 * model, and it is deliberately blunt — which makes it wrong in both
 * directions near 0.6. Found on real TikTok clips in Nov 2026: a clear
 * recitation of Al-Isra 13-14 by Abdullah Al-Qarafi was refused at 0.571.
 *
 * The second question is a different kind of evidence, not the same one
 * lowered: of the words the *detection* model heard, how many can be placed in
 * the Qur'an in the order they were said (`placeWords`). That is the model
 * CLAUDE.md says never to put on the gate, and the reason still holds for
 * pair coverage — it emits Qur'anic words for anything, which inflates a
 * score that counts Qur'anic-looking pairs. It does not inflate this one:
 * words it invented for a news bulletin do not line up as a passage. Measured
 * with that model, share of heard words placed:
 *
 *   162 clips of real recitation    median 0.94 clean, 0.89 phone-quality
 *   8 real TikTok recitations       0.54 0.78 0.81 0.84 0.93 …
 *   5 Arabic news clips             0.00 each
 *   an adhan (gate 0.529)           0.00
 *   mosque ambience (gate 0.556)    0.00
 *
 * Nothing that was not recitation placed a single word, so 0.5 sits in a band
 * that is empty from 0.00 to 0.54. Only refusals at or over 0.45 are asked:
 * the measured non-recitation near the bar is the two above, and a recording
 * further from it than that is costing a second transcription to hear "no"
 * again.
 *
 * Thin on one side, and worth knowing: one real positive brought this in. It
 * cannot let in what the detection model cannot place, so its failure mode is
 * doing nothing.
 *
 * **Lowered to 0.35, and "nothing to judge" asked too** (Nov 23 2026). Over 40
 * of Abdullah Abualnaja's own Instagram reels — studio reverb, maqam — five
 * real recitations were refused. The import's 160k re-encode was enough to
 * move one from 0.545 to 0.400 with near-identical transcripts: these sit on
 * the edge, not far from it. Asked the second question, through the import's
 * own extraction:
 *
 *   Ya-Sin 55-61          gate 0.400            placed 0.77
 *   barber-chair Mursalat gate 0.414            placed 0.61
 *   An-Naml 15-16         1 pair (nothing)      placed 0.64
 *   Hud 120-121           gate 0.462            placed 0.27  (still refused)
 *   Al-Furqan 45-49       gate 0.367            placed 0.35  (still refused)
 *   a qunut dua           gate 0.432            placed 0.00
 *   a tajweed lesson      gate 0.111            placed 0.00
 *   an English app ad     gate 0.700            placed 0.13
 *   an Arabic app ad      gate 0.806            placed 0.00
 *   31 accepted imports   placed 0.68-0.98, one Taraweeh night 0.23
 *
 * The bar for the second answer is unchanged; only who gets asked widened.
 */
const NEAR_MISS_COVERAGE = 0.35;
const PLACED_AS_RECITATION = 0.5;
/** Under this there is too little to call a share of. */
const MIN_WORDS_TO_PLACE = 12;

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
  const accepted = await verifyByWords(audioPath, durationSeconds);
  if (!accepted.ok) return accepted;
  return (await mostlyNotArabic(audioPath, durationSeconds))
    ? { ok: false, reason: "not-recitation", coverage: accepted.coverage, pairs: accepted.pairs }
    : accepted;
}

/**
 * Whether most of the recording is spoken in a language other than Arabic.
 *
 * The gate forces Arabic (`-l ar`) so that recitation is written as Arabic, and
 * that is what lets English talk through: whisper writes English as Arabic
 * gibberish, which forms almost no word pairs, so the few pairs that survive
 * are whatever ayah the speaker quoted. An English ad for a memorisation app
 * (Nov 23 2026, off a reciter's own Instagram) quoted Al-Qamar 17 once and
 * scored 0.700 — 7 of its 10 pairs were the ayah — and was stored.
 *
 * Asking whisper's own language detection is the plain answer: recitation is
 * Arabic. Measured with the general `small` over three 30s windows spread
 * across each file, the way the sample spreads: 48 bench recordings (six
 * reciters, Abdul Basit's mujawwad among them) and 31 real imports (reels,
 * TikToks, whole Taraweeh nights with dua and mosque echo) — 191 windows, every
 * one detected Arabic, lowest p 0.31. The ad: English, p 0.88. Refused only when
 * *most* windows aren't Arabic, so a reel that opens on an English line and
 * then recites is not turned away for its first seconds.
 *
 * It does not catch Arabic talk around a recitation — a Ramadan ad that recites
 * Al-Baqarah 185 and then speaks Arabic is mostly recitation by this measure and
 * by the words. That is the talk trim's job, not the gate's.
 *
 * A check that cannot run answers "no" here, so the verdict by words stands:
 * this exists to take back a wrong "yes", never to refuse on its own failure.
 */
async function mostlyNotArabic(audioPath: string, durationSeconds: number): Promise<boolean> {
  const offsets = sampleOffsets(durationSeconds);
  const starts = offsets.length > 0
    ? offsets
    : [0, SAMPLE_WINDOW_SECONDS, SAMPLE_WINDOW_SECONDS * 2].filter(
        (s) => s === 0 || s + LANGUAGE_WINDOW_MIN_SECONDS < durationSeconds,
      );
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-lang-"));
  try {
    const languages: string[] = [];
    for (const start of starts) {
      const wav = path.join(workDir, `w${start}.wav`);
      await execFileAsync(
        FFMPEG,
        ["-v", "error", "-y", "-ss", String(start), "-t", String(LANGUAGE_WINDOW_SECONDS), "-i", audioPath, "-ar", "16000", "-ac", "1", wav],
        { timeout: 60_000 },
      );
      // -dl prints its answer to stderr and exits before transcribing.
      const { stderr } = await execFileAsync(
        WHISPER_BIN,
        ["-m", VERIFY_MODEL, "-l", "auto", "-dl", "-f", wav],
        { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
      );
      const found = /auto-detected language: ([a-z]+)/.exec(stderr);
      if (found) languages.push(found[1]);
    }
    if (languages.length === 0) return false;
    const notArabic = languages.filter((l) => l !== "ar").length;
    if (notArabic * 2 > languages.length) {
      console.log(`[recitation gate] heard as ${languages.join(", ")}, not Arabic — refused.`);
      return true;
    }
    return false;
  } catch (err) {
    console.error("language check couldn't run; the verdict by words stands", err);
    return false;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Whisper's language detection reads 30 seconds; a window shorter than this says little. */
const LANGUAGE_WINDOW_SECONDS = 30;
const LANGUAGE_WINDOW_MIN_SECONDS = 15;

/** The gate by what was said: pair coverage, then the near-miss second opinion. */
async function verifyByWords(
  audioPath: string,
  durationSeconds: number,
): Promise<RecitationCheck> {
  const sample = await transcribeSample(audioPath, durationSeconds);
  if (!sample.ok) return sample;

  const first = verdict(sample.transcript);
  if (
    first.ok ||
    (first.reason === "not-recitation" && first.coverage < NEAR_MISS_COVERAGE)
  ) {
    return first;
  }

  // A near miss gets a second opinion, and a different kind of one. If the
  // second listen cannot be had, the first answer stands — this exists to
  // take back a wrong "no", never to stand in for the check.
  const again = await transcribeSample(audioPath, durationSeconds, WHISPER_MODEL);
  if (!again.ok) return first;

  const words = arabicWords(again.transcript);
  if (words.length < MIN_WORDS_TO_PLACE) return first;
  const placed = placeWords(words).filter(Boolean).length / words.length;
  if (placed < PLACED_AS_RECITATION) return first;

  console.log(
    `[recitation gate] coverage ${first.coverage.toFixed(3)} was under the bar, ` +
      `but ${Math.round(placed * 100)}% of what was heard sits in the Qur'an in order — accepted.`,
  );
  return { ok: true, coverage: first.coverage, pairs: first.pairs };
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
/**
 * The same reading, from a transcript somebody else already paid for.
 *
 * `splitRecording` and the detect route both transcribe the **whole** recording
 * to find where the surahs change. Running `detectFromAudio` beside them
 * transcribes the same audio a second time, to a worse standard — it stops at
 * MAX_TRANSCRIBE_SECONDS — and then, precisely because it stopped, throws the
 * ayah range away. Two whisper runs to learn less than one of them already
 * knew.
 *
 * **The range is read with `ayahSpan`, not `detectAyahRange`, and that is the
 * whole reason this isn't a two-line change.** `detectAyahRange` reports the
 * longest *unbroken* run, which is the right answer for identifying an unknown
 * passage from a short sample and the wrong one for a complete recording, where
 * a few garbled ayat in the middle end the run early. Measured over five local
 * recordings, all of them longer than the cap and so all reported today as
 * "surah known, range unknown":
 *
 *                        detectAyahRange   ayahSpan
 *   Ash-Shu'ara 12.9min      24-47           1-102
 *   Al-Baqarah  23.8min        1-4           1-53
 *   Al-Baqarah  27.2min       8-15           1-53
 *   Ash-Shu'ara 12.7min      87-101         15-50
 *
 * The left column is worse than the null it would replace: a confident, narrow,
 * wrong range written over a recording that is mostly something else. The right
 * column matches what `findSections` independently reports for the same files.
 * Same trap as everywhere else in this codebase — a score over *matched* text
 * cannot see the text it failed to match.
 *
 * `truncated` is false because nothing was truncated: the transcript covers the
 * recording, which is the entire point.
 */
export function detectFromTranscript(
  segments: TranscriptSegment[],
): AudioDetection | null {
  const transcript = segments.map((s) => s.text).join(" ");
  if (!transcript.trim()) return null;

  // Naming the surah is what detectAyahRange is good at, and it only needs a
  // run to be sure — so the surah still comes from there.
  const match = detectAyahRange(transcript);
  if (!match) return null;

  const span = ayahSpan(arabicWords(transcript), match.surahNumber);

  return {
    ...match,
    ayahStart: span.ayahStart,
    ayahEnd: span.ayahEnd,
    transcript,
    truncated: false,
  };
}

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
