/**
 * Pulling the audio track out of a screen recording.
 *
 * The only reason the upload route ever sees a video: some recitation plays
 * back inside another app with no way to save the audio out of it, so a
 * screen recording is the only capture route there is. The video half of that
 * is never wanted — it's dead weight the phone had to carry along to get the
 * audio, not something worth uploading or storing 200MB for.
 *
 * Stream-copied, not re-encoded: an iPhone screen recording is AAC audio in a
 * mov/mp4 box, which drops into an m4a container as-is. No transcode, so nothing
 * about the audio changes.
 *
 * Node runtime only.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Same override as lib/extract.ts and friends.
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const EXTRACT_TIMEOUT_MS = 5 * 60_000;

/** Raised when a video's audio track can't be copied out as-is. */
export class AudioExtractionError extends Error {}

/**
 * Returns the audio track as an m4a buffer, video discarded.
 *
 * Throws AudioExtractionError when the source has no audio track the copy
 * can land in an m4a box unchanged — a silent recording, or an exotic codec
 * ffmpeg won't remux without a re-encode. The caller turns that into a
 * refusal rather than a crash: this is a video from wherever the user picked
 * it, not audio this app produced itself.
 */
export async function extractAudioTrack(video: Buffer): Promise<Buffer> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-extract-"));
  const sourcePath = path.join(workDir, "source");
  const outputPath = path.join(workDir, "audio.m4a");

  try {
    await fs.writeFile(sourcePath, video);
    try {
      await execFileAsync(
        FFMPEG,
        ["-hide_banner", "-nostats", "-y", "-i", sourcePath, "-vn", "-acodec", "copy", outputPath],
        { timeout: EXTRACT_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
      );
    } catch (err) {
      throw new AudioExtractionError(
        `Couldn't read the audio out of that video: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
