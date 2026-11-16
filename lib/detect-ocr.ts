/**
 * Identifies the recited passage from burned-in Arabic captions.
 *
 * A bonus fast-path, not the main route — most reels have no captions at all.
 * It also costs an extra video download on top of the audio the importer has
 * already fetched, so it only runs when the title and the audio both came up
 * empty, and only for short clips.
 *
 * Node runtime only.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { detectAyahRangeUnordered, type DetectionResult } from "@/lib/detect-ayah";
import { jsRuntimeArgs } from "@/lib/extract";

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const YTDLP = process.env.YTDLP_PATH || "yt-dlp";
const TESSERACT = process.env.TESSERACT_BIN || "tesseract";

/**
 * Above this length the extra video download isn't worth it — and captioned
 * clips are short by nature.
 */
export const MAX_OCR_DURATION_SECONDS = 300;
/** One frame every few seconds is plenty; captions linger far longer. */
const FRAME_INTERVAL_SECONDS = 3;
const MAX_FRAMES = 25;

/**
 * Pixels brighter than this become text. Captions are drawn in white, and
 * inverting to dark-on-light is what Tesseract expects.
 */
const LUMA_THRESHOLD = 190;

const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
const FRAME_TIMEOUT_MS = 3 * 60_000;
const OCR_TIMEOUT_MS = 60_000;

export type OcrDetection = DetectionResult & { text: string; frames: number };

export async function tesseractAvailable(): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(TESSERACT, ["--list-langs"], {
      timeout: 15_000,
    });
    return /^ara$/m.test(stdout);
  } catch (err) {
    const stdout = String((err as { stdout?: string }).stdout ?? "");
    return /^ara$/m.test(stdout);
  }
}

/**
 * Reads Arabic text off sampled frames.
 *
 * The whole frame is passed to Tesseract rather than a cropped band. Cropping
 * was tried first and is brittle: this reel's captions sit at ~60% height, not
 * the lower third, and a band wide enough to be safe swallowed the English
 * subtitle line too, which broke single-line page segmentation. `--psm 6`
 * over the full binarised frame found the Arabic line unaided.
 */
export async function ocrFramesFromVideo(videoUrl: string): Promise<{
  text: string;
  frames: number;
} | null> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-ocr-"));
  const videoPath = path.join(workDir, "video.mp4");

  try {
    try {
      await execFileAsync(
        YTDLP,
        [
          "-f",
          "best[ext=mp4]/best",
          "--no-playlist",
          "--no-warnings",
          ...jsRuntimeArgs(),
          "-o",
          videoPath,
          videoUrl,
        ],
        { timeout: DOWNLOAD_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
      );
    } catch (err) {
      console.error("ocr: video download failed", err);
      return null;
    }

    const framesDir = path.join(workDir, "frames");
    await fs.mkdir(framesDir, { recursive: true });

    await execFileAsync(
      FFMPEG,
      [
        "-y",
        "-loglevel",
        "error",
        "-i",
        videoPath,
        "-vf",
        `fps=1/${FRAME_INTERVAL_SECONDS},scale=iw*2:ih*2:flags=lanczos,format=gray,geq=lum='if(gt(lum(X,Y),${LUMA_THRESHOLD}),0,255)'`,
        "-frames:v",
        String(MAX_FRAMES),
        path.join(framesDir, "f%03d.png"),
      ],
      { timeout: FRAME_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
    );

    const files = (await fs.readdir(framesDir)).filter((f) => f.endsWith(".png"));
    if (files.length === 0) return null;

    const lines: string[] = [];
    for (const file of files) {
      try {
        const { stdout } = await execFileAsync(
          TESSERACT,
          [path.join(framesDir, file), "stdout", "-l", "ara", "--psm", "6"],
          { timeout: OCR_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 },
        );
        const text = stdout.trim();
        if (text) lines.push(text);
      } catch {
        // One unreadable frame shouldn't abandon the rest.
      }
    }

    if (lines.length === 0) return null;
    return { text: lines.join("\n"), frames: files.length };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** OCRs the video's captions and locates the passage. Never throws. */
export async function detectFromCaptions(
  videoUrl: string,
): Promise<OcrDetection | null> {
  if (!(await tesseractAvailable())) return null;

  let result: { text: string; frames: number } | null;
  try {
    result = await ocrFramesFromVideo(videoUrl);
  } catch (err) {
    console.error("ocr failed", err);
    return null;
  }
  if (!result) return null;

  // Unordered on purpose: a caption held on screen is read off several frames
  // in a row, and the transcript matcher would take each repeat for a retreat.
  const match = detectAyahRangeUnordered(result.text);
  if (!match) return null;

  return { ...match, text: result.text, frames: result.frames };
}
