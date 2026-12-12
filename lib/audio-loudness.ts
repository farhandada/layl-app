/**
 * Measuring how loud a recitation actually sounds.
 *
 * Not the same question as `measurePeakDb` in lib/audio-trim.ts, which reports
 * the single loudest instant and is used to decide what counts as silence. Peak
 * says nothing about perceived volume: a phone recording where someone knocks
 * the desk once peaks at 0 dB while being quiet throughout, and matching peaks
 * would leave it just as quiet. What ears track is average energy over time,
 * which is what LUFS measures — the same unit Spotify, YouTube and Apple Music
 * normalise against.
 *
 * Measured here and stored on the track; lib/loudness.ts turns that figure into
 * the gain the player applies. Nothing on disk is rewritten, so this costs no
 * quality, works for the recitations that stream from mp3quran.net as well as
 * our own files, and the target can change later without reprocessing anything.
 */
// Not marked "server-only", matching audio-edit/audio-trim/audio-split: the
// node imports already keep it off the client, and the backfill script runs
// outside Next entirely. lib/loudness.ts is the half the player imports.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gainDbFor, TARGET_LUFS } from "@/lib/loudness";

/** What one measurement pass yields. */
export type LoudnessReading = {
  /** Integrated loudness, LUFS. */
  lufs: number;
  /** True peak, dBTP. Independent of loudness, and what caps a boost. */
  truePeakDb: number | null;
};

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

/** ffmpeg reports this for silence; anything at or below it is unusable. */
const SILENCE_LUFS = -70;

/**
 * Loudness and true peak in one pass, or null when it can't be measured.
 *
 * Both come out of the same ebur128 pass, so measuring the peak is free — and
 * it has to be measured, or a quiet-but-peaky recording gets boosted into
 * clipping. `input` may be a local path or a URL: ffmpeg reads both, so a track
 * that streams from elsewhere is measurable without ever storing it.
 *
 * ebur128, not loudnorm's analysis pass. loudnorm resamples everything to
 * 192 kHz before it measures; on Sudais's Al-Mulk (5.1 MB, 5:20) under the
 * word-by-word run's load that took 794 s against ebur128's 14 s, and the
 * Dec 11 backfill of 1,140 recitations was set to take ~15 h. The readings
 * agree (-7.61 vs -7.6 LUFS, 3.51 vs 3.5 dBTP there; more in
 * docs/decisions.md). ebur128 prints one decimal, finer than the 1.5 dB step
 * mp3gain levels in, so nothing it decides changes.
 */
export async function measureLoudness(input: string): Promise<LoudnessReading | null> {
  const remote = /^https?:\/\//i.test(input);
  const args = [
    "-hide_banner",
    "-nostats",
    // A stalled download otherwise waits forever: on Dec 11 ffmpeg sat 5 h 42 m
    // at 0% CPU on one mp3quran file and froze the whole backfill. 30 s with no
    // bytes = give up (microseconds). Network inputs only.
    ...(remote ? ["-rw_timeout", "30000000"] : []),
    "-i",
    input,
    "-af",
    // framelog=verbose keeps the per-100ms lines out of stderr; the summary
    // still prints.
    "ebur128=peak=true:framelog=verbose",
    "-f",
    "null",
    "-",
  ];

  let stderr = "";
  try {
    const result = await execFileAsync(FFMPEG, args, {
      timeout: 10 * 60_000,
      // SIGTERM asks ffmpeg to finish cleanly, which it can't while blocked on
      // a read; the stalled run above outlived its timeout by hours.
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024 * 1024,
    });
    stderr = result.stderr ?? "";
  } catch (err) {
    // ffmpeg exits non-zero on some builds even when the analysis ran, so the
    // output decides success rather than the exit code — same as findSilences.
    stderr = String((err as { stderr?: string }).stderr ?? "");
    if (!stderr) return null;
  }
  return parseEbur128Summary(stderr);
}

/**
 * The integrated loudness and true peak from ebur128's closing summary, or
 * null. Only text after the last "Summary:" is read: the per-frame lines above
 * it carry their own running "I:" values.
 */
export function parseEbur128Summary(stderr: string): LoudnessReading | null {
  const at = stderr.lastIndexOf("Summary:");
  if (at < 0) return null;
  const summary = stderr.slice(at);
  const lufs = Number(summary.match(/^\s*I:\s*(-?[\d.]+|-inf)\s*LUFS/m)?.[1]);
  if (!Number.isFinite(lufs) || lufs <= SILENCE_LUFS) return null;
  const tp = Number(summary.match(/^\s*Peak:\s*(-?[\d.]+)\s*dBFS/m)?.[1]);
  return {
    lufs: Number(lufs.toFixed(2)),
    truePeakDb: Number.isFinite(tp) ? Number(tp.toFixed(2)) : null,
  };
}

/**
 * Measures audio held in memory, by staging it — ffmpeg works on paths.
 *
 * Never throws. A track whose loudness couldn't be read is stored unmeasured
 * and plays at its own level, which is exactly how everything behaved before
 * levelling existed; failing the import over it would be a poor trade.
 */
export async function measureLoudnessOfBuffer(
  buffer: Buffer,
  extension = ".mp3",
): Promise<LoudnessReading | null> {
  let dir: string | null = null;
  try {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-loudness-"));
    const filePath = path.join(dir, `audio${extension}`);
    await fs.writeFile(filePath, buffer);
    return await measureLoudness(filePath);
  } catch (err) {
    console.error("loudness measurement failed; storing unmeasured", err);
    return null;
  } finally {
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Measures and reports what it found, for the import logs.
 *
 * The figure isn't surfaced anywhere in the app, so this line is the only way
 * to tell a track that was levelled from one that silently wasn't.
 */
export async function measureAndLogLoudness(
  buffer: Buffer,
  label: string,
  extension = ".mp3",
): Promise<LoudnessReading | null> {
  const reading = await measureLoudnessOfBuffer(buffer, extension);

  if (reading === null) {
    console.warn(`loudness: ${label} — unmeasured, will play at file level`);
    return null;
  }

  const gain = gainDbFor(reading.lufs, reading.truePeakDb);
  const wanted = gainDbFor(reading.lufs, 0 - Infinity);
  console.log(
    `loudness: ${label} — ${reading.lufs} LUFS, peak ${reading.truePeakDb ?? "?"} dBTP, ` +
      `playback gain ${gain > 0 ? "+" : ""}${gain} dB (target ${TARGET_LUFS})` +
      // Worth saying out loud: the track is levelled as far as its headroom
      // allows and no further, which is not the same as being levelled.
      (wanted > gain + 0.01 ? ` — capped from ${wanted > 0 ? "+" : ""}${wanted} to stay under the ceiling` : ""),
  );
  return reading;
}
