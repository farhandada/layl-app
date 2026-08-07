/**
 * Rendering an edit map to audio.
 *
 * The model itself lives in lib/edit-map.ts, which is pure so the editor in the
 * browser shares it. This half spawns ffmpeg and is server-only.
 *
 * Cutting is lossless: each kept stretch is copied out with `-c copy` and the
 * pieces joined with the concat demuxer, also `-c copy`. Nothing is re-encoded,
 * so editing never degrades the archive. Joins land on an mp3 frame boundary
 * (~26ms), far finer than the pauses being cut at.
 *
 * Node runtime only.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { sliceToFile } from "@/lib/audio-split";
import { keepRanges, type EditMap } from "@/lib/edit-map";

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const CONCAT_TIMEOUT_MS = 5 * 60_000;

/**
 * Writes the edited audio.
 *
 * A single surviving stretch is just a slice; several are sliced and then
 * joined. Both paths copy rather than re-encode.
 */
export async function renderEdit(
  sourcePath: string,
  outputPath: string,
  map: EditMap,
  durationSeconds: number,
  workDir: string,
): Promise<{ ranges: { start: number; end: number }[] } | null> {
  const ranges = keepRanges(map, durationSeconds);
  if (ranges.length === 0) return null;

  if (ranges.length === 1) {
    const [only] = ranges;
    await sliceToFile(
      sourcePath,
      outputPath,
      only.start,
      // Null runs to the end, which avoids clipping the final frame.
      only.end >= durationSeconds ? null : only.end - only.start,
    );
    return { ranges };
  }

  const parts: string[] = [];
  for (const [i, range] of ranges.entries()) {
    const part = path.join(workDir, `keep-${i}.mp3`);
    await sliceToFile(
      sourcePath,
      part,
      range.start,
      range.end >= durationSeconds ? null : range.end - range.start,
    );
    parts.push(part);
  }

  // The concat demuxer takes a list file. Single quotes are escaped the way
  // ffmpeg expects, though these paths are ones we just made.
  const listPath = path.join(workDir, "concat.txt");
  await fs.writeFile(
    listPath,
    parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"),
    "utf8",
  );

  await execFileAsync(
    FFMPEG,
    [
      "-hide_banner",
      "-nostats",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-c",
      "copy",
      outputPath,
    ],
    { timeout: CONCAT_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
  );

  return { ranges };
}
