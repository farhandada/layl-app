/**
 * Trimming dead air from the start of an imported recitation.
 *
 * Uses ffmpeg's `silencedetect` filter — no transcription, nothing to install
 * beyond ffmpeg, and no per-minute cost. That does mean it only removes actual
 * *silence*: a spoken intro before the recitation is audio, not silence, so it
 * survives the trim. Cutting those needs the speech recognition in the
 * content-detection feature.
 */
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Same overrides as lib/extract.ts. Both expect a binary path, not a directory.
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

/** Anything under this is treated as silence. Encoded "silence" is rarely 0. */
const NOISE_FLOOR_DB = -35;
/** Ignore pauses shorter than this, so natural breaths aren't trimmed. */
const MIN_SILENCE_SECONDS = 0.8;
/** A silence must begin this close to 0 to count as *leading* silence. */
const LEADING_TOLERANCE_SECONDS = 0.5;
/** Keep a hair before the first sound so no syllable gets clipped. */
const PRE_ROLL_SECONDS = 0.25;
/** Below this there's nothing worth rewriting the file for. */
const MIN_TRIM_SECONDS = 1;
/** Hard stops, so a mostly-quiet recording can't be gutted. */
const MAX_TRIM_SECONDS = 120;
const MAX_TRIM_FRACTION = 0.5;

export type TrimAnalysis = {
  /** Seconds to cut, already clamped and pre-rolled. 0 means leave it alone. */
  offsetSeconds: number;
  /** Where sound actually starts, before pre-roll. Null if never silent. */
  audioStartsAt: number | null;
  durationSeconds: number;
  /** Set when a trim was declined, for logging. */
  skippedReason?: string;
};

/** A stretch of quiet. `end` is null when the file ends still silent. */
export type Silence = { start: number; end: number | null };

/**
 * How far below a recording's own peak counts as quiet.
 *
 * A fixed dB floor cannot work here. Measured across this library, peak level
 * ranges from 0.0 dB on the seeded downloads to -15.7 dB on a phone-recorded
 * import — so -35 dB is generous headroom for one and *below the mean level* of
 * another, which is why a Taraweeh recording with obvious sujud pauses reported
 * none at all: its room tone never dipped under the fixed floor.
 *
 * Tuned against that recording: at max-12 the pauses at 4:15 and 8:10 are
 * found, at max-14 the first is lost, at max-16 both are. A continuous
 * recitation still reports nothing, so this isn't simply flagging everything.
 */
const QUIET_BELOW_PEAK_DB = 12;

/** Peak level in dBFS, or null when it can't be measured. */
export async function measurePeakDb(filePath: string): Promise<number | null> {
  try {
    const result = await execFileAsync(
      FFMPEG,
      ["-hide_banner", "-nostats", "-i", filePath, "-af", "volumedetect", "-f", "null", "-"],
      { timeout: 5 * 60_000, maxBuffer: 32 * 1024 * 1024 },
    );
    const match = /max_volume:\s*(-?[\d.]+)\s*dB/.exec(result.stderr ?? "");
    return match ? Number(match[1]) : null;
  } catch (err) {
    // volumedetect reports on stderr and ffmpeg may still exit non-zero.
    const stderr = String((err as { stderr?: string }).stderr ?? "");
    const match = /max_volume:\s*(-?[\d.]+)\s*dB/.exec(stderr);
    return match ? Number(match[1]) : null;
  }
}

/**
 * Long quiet stretches, with the threshold set from the recording's own level.
 *
 * This is what finds a sujud pause. Unlike findSilences it doesn't take a fixed
 * noise floor — it measures the recording first, so a quiet phone capture and a
 * loud studio download are judged on the same terms.
 */
export async function findQuietStretches(
  filePath: string,
  minSeconds: number,
): Promise<{ silences: Silence[]; noiseFloorDb: number } | null> {
  const peakDb = await measurePeakDb(filePath);
  // Fall back to the old fixed floor only if the measurement failed outright.
  const noiseFloorDb =
    peakDb === null
      ? NOISE_FLOOR_DB
      : Number((peakDb - QUIET_BELOW_PEAK_DB).toFixed(1));

  const silences = await findSilences(filePath, {
    noiseFloorDb,
    minSilenceSeconds: minSeconds,
  });
  if (silences === null) return null;

  return { silences, noiseFloorDb };
}

/**
 * Every silent stretch in the file, in order.
 *
 * Returns [] when the audio is never quiet, and null when silencedetect itself
 * failed — callers need to tell those apart, since the first is information and
 * the second is an error.
 *
 * Shared with the splitter, which uses these to snap a cut point onto a real
 * pause instead of slicing mid-word.
 */
export async function findSilences(
  filePath: string,
  {
    noiseFloorDb = NOISE_FLOOR_DB,
    minSilenceSeconds = MIN_SILENCE_SECONDS,
  }: { noiseFloorDb?: number; minSilenceSeconds?: number } = {},
): Promise<Silence[] | null> {
  let stderr = "";
  try {
    // silencedetect reports on stderr; -f null discards the decoded output.
    const result = await execFileAsync(
      FFMPEG,
      [
        "-hide_banner",
        "-nostats",
        "-i",
        filePath,
        "-af",
        `silencedetect=noise=${noiseFloorDb}dB:d=${minSilenceSeconds}`,
        "-f",
        "null",
        "-",
      ],
      { timeout: 5 * 60_000, maxBuffer: 32 * 1024 * 1024 },
    );
    stderr = result.stderr ?? "";
  } catch (err) {
    // ffmpeg exits non-zero on some builds even when the analysis ran, so the
    // stderr text is what decides success, not the exit code.
    stderr = String((err as { stderr?: string }).stderr ?? "");
    if (!stderr) return null;
  }

  const starts = [...stderr.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) =>
    Number(m[1]),
  );
  const ends = [...stderr.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) =>
    Number(m[1]),
  );

  // Starts and ends alternate, so they pair by position. A final start with no
  // matching end means the file faded out and stayed quiet.
  return starts.map((start, i) => ({ start, end: ends[i] ?? null }));
}

/**
 * A file's length by decoding all of it and counting the samples.
 *
 * `probeDuration` below reads the head, which is quick and is a guess: the
 * size of the file over the bitrate of its first frame, unless a tag says
 * otherwise. That guess was 148 seconds long on a 300-second recitation
 * (lib/mp3-length.ts). This is slow — the whole file goes through the
 * decoder — and cannot be wrong that way. For settling a length, not for
 * reading one in a request.
 */
export function decodedDuration(filePath: string): Promise<number> {
  const RATE = 16_000;
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(
      FFMPEG,
      ["-v", "error", "-nostdin", "-i", filePath, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let bytes = 0;
    let complaint = "";
    ffmpeg.stdout.on("data", (chunk: Buffer) => (bytes += chunk.length));
    ffmpeg.stderr.on("data", (chunk: Buffer) => (complaint += chunk.toString()));
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => {
      if (code !== 0 && bytes === 0) {
        reject(new Error(complaint.trim().split("\n").pop() || `ffmpeg exited ${code}`));
      } else {
        resolve(bytes / 2 / RATE);
      }
    });
  });
}

/** Total duration in seconds, or 0 if it can't be read. */
export async function probeDuration(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      FFPROBE,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 60_000 },
    );

    const seconds = Number(stdout.trim());
    return Number.isFinite(seconds) ? seconds : 0;
  } catch {
    return 0;
  }
}

/**
 * Works out how much silence to cut from the front.
 *
 * Every guard here exists so a bad reading can't destroy a recording: the trim
 * is capped in absolute terms and as a fraction, and anything that doesn't look
 * like clear leading silence is declined outright.
 */
export async function analyseLeadingSilence(
  filePath: string,
): Promise<TrimAnalysis> {
  const durationSeconds = await probeDuration(filePath);

  const silences = await findSilences(filePath);

  if (silences === null) {
    return {
      offsetSeconds: 0,
      audioStartsAt: null,
      durationSeconds,
      skippedReason: "silencedetect failed",
    };
  }

  if (silences.length === 0) {
    return {
      offsetSeconds: 0,
      audioStartsAt: null,
      durationSeconds,
      skippedReason: "no silence detected",
    };
  }

  const leading = silences[0];

  // Only a silence that begins at the very start counts as lead-in.
  if (leading.start > LEADING_TOLERANCE_SECONDS) {
    return {
      offsetSeconds: 0,
      audioStartsAt: 0,
      durationSeconds,
      skippedReason: "audio starts immediately",
    };
  }

  // A leading silence with no end means the file is silent throughout.
  if (leading.end === null) {
    return {
      offsetSeconds: 0,
      audioStartsAt: null,
      durationSeconds,
      skippedReason: "file appears to be silent throughout",
    };
  }

  const audioStartsAt = leading.end;
  const candidate = Math.max(0, audioStartsAt - PRE_ROLL_SECONDS);

  if (candidate < MIN_TRIM_SECONDS) {
    return {
      offsetSeconds: 0,
      audioStartsAt,
      durationSeconds,
      skippedReason: `only ${candidate.toFixed(2)}s of lead-in`,
    };
  }
  if (candidate > MAX_TRIM_SECONDS) {
    return {
      offsetSeconds: 0,
      audioStartsAt,
      durationSeconds,
      skippedReason: `lead-in of ${candidate.toFixed(1)}s exceeds the ${MAX_TRIM_SECONDS}s cap`,
    };
  }
  if (durationSeconds > 0 && candidate > durationSeconds * MAX_TRIM_FRACTION) {
    return {
      offsetSeconds: 0,
      audioStartsAt,
      durationSeconds,
      skippedReason: "lead-in is more than half the recording",
    };
  }

  return {
    offsetSeconds: Number(candidate.toFixed(3)),
    audioStartsAt,
    durationSeconds,
  };
}

/**
 * Writes a copy starting at `offsetSeconds`.
 *
 * `-ss` before `-i` seeks first and `-c copy` avoids re-encoding, so this is
 * fast and lossless. It lands on an mp3 frame boundary (~26ms), which is far
 * finer than the pre-roll already applied.
 */
export async function trimToFile(
  inputPath: string,
  outputPath: string,
  offsetSeconds: number,
): Promise<void> {
  await execFileAsync(
    FFMPEG,
    [
      "-hide_banner",
      "-nostats",
      "-y",
      "-ss",
      String(offsetSeconds),
      "-i",
      inputPath,
      "-c",
      "copy",
      outputPath,
    ],
    { timeout: 5 * 60_000, maxBuffer: 32 * 1024 * 1024 },
  );
}
