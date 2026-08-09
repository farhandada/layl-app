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

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

/** ffmpeg reports this for silence; anything at or below it is unusable. */
const SILENCE_LUFS = -70;

/**
 * Integrated loudness in LUFS, or null when it can't be measured.
 *
 * `input` may be a local path or a URL — ffmpeg reads both, so a track that
 * streams from elsewhere can be measured without ever storing it.
 */
export async function measureLoudnessLufs(input: string): Promise<number | null> {
  // loudnorm's analysis pass prints JSON to stderr; -f null discards the audio.
  const args = [
    "-hide_banner",
    "-nostats",
    "-i",
    input,
    "-af",
    `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11:print_format=json`,
    "-f",
    "null",
    "-",
  ];

  let stderr = "";
  try {
    const result = await execFileAsync(FFMPEG, args, {
      timeout: 10 * 60_000,
      maxBuffer: 32 * 1024 * 1024,
    });
    stderr = result.stderr ?? "";
  } catch (err) {
    // ffmpeg exits non-zero on some builds even when the analysis ran, so the
    // output decides success rather than the exit code — same as findSilences.
    stderr = String((err as { stderr?: string }).stderr ?? "");
    if (!stderr) return null;
  }

  // The JSON block is the last thing printed; take the final one in case a
  // warning above it also happens to contain braces.
  const match = stderr.match(/\{[^{}]*"input_i"[\s\S]*?\}/g)?.at(-1);
  if (!match) return null;

  try {
    const parsed = JSON.parse(match) as { input_i?: string };
    const lufs = Number(parsed.input_i);
    if (!Number.isFinite(lufs) || lufs <= SILENCE_LUFS) return null;
    return Number(lufs.toFixed(2));
  } catch {
    return null;
  }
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
): Promise<number | null> {
  let dir: string | null = null;
  try {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-loudness-"));
    const filePath = path.join(dir, `audio${extension}`);
    await fs.writeFile(filePath, buffer);
    return await measureLoudnessLufs(filePath);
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
): Promise<number | null> {
  const lufs = await measureLoudnessOfBuffer(buffer, extension);
  if (lufs === null) {
    console.warn(`loudness: ${label} — unmeasured, will play at file level`);
  } else {
    console.log(
      `loudness: ${label} — ${lufs} LUFS, playback gain ${gainDbFor(lufs) > 0 ? "+" : ""}${gainDbFor(lufs)} dB (target ${TARGET_LUFS})`,
    );
  }
  return lufs;
}
