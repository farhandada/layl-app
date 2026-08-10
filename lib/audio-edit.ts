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
import { probeDuration } from "@/lib/audio-trim";
import { keepRanges, type EditMap, type Segment } from "@/lib/edit-map";
import os from "node:os";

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

/**
 * Cuts one or more stretches out of a recording, in memory.
 *
 * Exists so importing and uploading can drop every detected Al-Fatihah opening
 * — a Taraweeh recording repeats it once per rakah, not just at the very start
 * — without either of them growing its own copy of the temp-file/render/read-
 * back dance, and so the cut is recorded the same way every other edit is. The
 * map comes back with it: `audioUrl` is only ever a render, and without the map
 * beside it the editor would have no idea anything had been removed and no way
 * to put it back.
 *
 * Offsets are seconds in the audio passed in, which is the untouched download.
 * Returns null when nothing survives the cuts, or when every range given
 * collapses to nothing.
 */
export async function cutRanges(
  audio: Buffer,
  ranges: { startSeconds: number; endSeconds: number }[],
): Promise<{
  mp3: Buffer;
  editMap: EditMap;
  durationSeconds: number;
} | null> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-cut-"));
  const sourcePath = path.join(workDir, "source.mp3");
  const outputPath = path.join(workDir, "cut.mp3");

  try {
    await fs.writeFile(sourcePath, audio);
    const durationSeconds = await probeDuration(sourcePath);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;

    // Clamp to the file, drop anything that collapses to nothing, then sort
    // and merge overlaps so touching or crossed ranges can't produce a
    // zero-length "keep" sliver between two cuts.
    const clamped = ranges
      .map((r) => ({
        start: Math.max(0, Math.min(r.startSeconds, durationSeconds)),
        end: Math.max(0, Math.min(r.endSeconds, durationSeconds)),
      }))
      .filter((r) => r.end - r.start > 0)
      .sort((a, b) => a.start - b.start);

    const merged: { start: number; end: number }[] = [];
    for (const r of clamped) {
      const last = merged[merged.length - 1];
      if (last && r.start <= last.end) {
        last.end = Math.max(last.end, r.end);
      } else {
        merged.push({ ...r });
      }
    }
    if (merged.length === 0) return null;

    // The dropped stretches plus whatever survives between and around them.
    // Written as segments rather than trim points so an internal cut and a
    // cut-from-the-front are the same shape — the model stopped
    // distinguishing them.
    const segments: Segment[] = [];
    let cursor = 0;
    for (const { start, end } of merged) {
      if (start > cursor) segments.push({ start: cursor, end: start, keep: true });
      segments.push({ start, end, keep: false });
      cursor = end;
    }
    if (cursor < durationSeconds) {
      segments.push({ start: cursor, end: durationSeconds, keep: true });
    }

    const editMap: EditMap = { version: 2, segments, sourceDurationSeconds: durationSeconds };

    const rendered = await renderEdit(
      sourcePath,
      outputPath,
      editMap,
      durationSeconds,
      workDir,
    );
    // Nothing survived the cuts, so there is no track to make.
    if (!rendered) return null;

    const mp3 = await fs.readFile(outputPath);
    const keptSeconds = rendered.ranges.reduce(
      (total, r) => total + (r.end - r.start),
      0,
    );

    return { mp3, editMap, durationSeconds: Math.round(keptSeconds) };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
