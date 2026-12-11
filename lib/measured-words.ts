/**
 * A recitation as words with measured times, where a machine can measure them.
 *
 * Node runtime only, and optional by construction: it needs the Python and the
 * wav2vec2 model that forced alignment needs (`FORCED_ALIGN_PYTHON`), which the
 * e2-micro never carries. Unset, `measureWords` answers null and callers keep
 * whisper's transcript — and must not cut on it unattended. See
 * scripts/ctc_words.py for why whisper's times cannot be cut on, and the
 * comment on `findFatihahRecitations` for what these are used for.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { TranscriptSegment } from "@/lib/detect-audio";

const execFileAsync = promisify(execFile);

const PYTHON = process.env.FORCED_ALIGN_PYTHON || "";
/** Same budget forced alignment gets: the model is the same size. */
const MIN_TIMEOUT_MS = 5 * 60_000;
const TIMEOUT_PER_SECOND_MS = 1_500;
/** How the words are grouped into lines. Nothing reads the grouping. */
const LINE_SECONDS = 30;

/**
 * Words already measured in this process, keyed by the audio's exact bytes.
 *
 * The worker measures an upload's words in the pipeline (for the Fatihah and
 * talk cuts) and the partial-ayat check then measured the same stored file
 * again, now on the way to posting it: ~21s per 10 min of audio on this Mac
 * (Dec 11 2026). Same bytes, same model, same answer, so it is kept. Keyed by
 * a hash of the bytes, never by a name: an import measures its download and
 * stores a transcode, and those are different bytes and must be measured
 * separately. A few entries, since a worker handles one recording at a time.
 */
const measuredByBytes = new Map<string, TranscriptSegment[]>();
const MEASURED_KEPT = 4;

/** What scripts/ctc_words.py writes: a word and the seconds it was said in. */
export type CtcWord = { text: string; start: number; end: number };

/**
 * Measured words as transcript lines, the shape `findFatihahRecitations` and
 * `placeWords` read. `offsetSeconds` is where the measured clip began in the
 * recording, for a clip that is only part of one (lib/break-check.ts).
 */
export function wordsToLines(raw: CtcWord[], offsetSeconds = 0): TranscriptSegment[] {
  const lines: TranscriptSegment[] = [];
  for (const word of raw) {
    if (!word.text || !Number.isFinite(word.start) || !Number.isFinite(word.end)) continue;
    const start = word.start + offsetSeconds;
    const end = word.end + offsetSeconds;
    const last = lines[lines.length - 1];
    const item = { text: word.text, startSeconds: start, endSeconds: end };
    if (last && start < last.startSeconds + LINE_SECONDS) {
      last.text = `${last.text} ${word.text}`;
      last.endSeconds = Math.max(last.endSeconds, end);
      last.words!.push(item);
    } else {
      lines.push({ startSeconds: start, endSeconds: end, text: word.text, words: [item] });
    }
  }
  return lines;
}

export function measuredWordsAvailable(): boolean {
  return Boolean(PYTHON);
}

/**
 * The recording as transcript lines whose words carry a measured start and
 * end, or null where that cannot be had.
 *
 * Shaped as `TranscriptSegment[]` so `findFatihahRecitations` and `placeWords`
 * read it exactly as they read a whisper transcript. The *text* is the CTC
 * model's, which is rougher than whisper's — use it for where, never for the
 * label.
 */
export async function measureWords(
  audioPath: string,
  durationSeconds: number,
): Promise<TranscriptSegment[] | null> {
  if (!PYTHON) return null;

  const key = createHash("sha256").update(await fs.readFile(audioPath)).digest("hex");
  const known = measuredByBytes.get(key);
  if (known) return structuredClone(known);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-words-"));
  const outPath = path.join(dir, "words.json");
  const script = path.join(process.cwd(), "scripts", "ctc_words.py");

  try {
    await execFileAsync(PYTHON, [script, audioPath, outPath], {
      // Whole milliseconds: Node refuses a fractional timeout outright
      // (ERR_OUT_OF_RANGE), so a length read off ffprobe, which is never whole,
      // measured nothing. Every pipeline rounds first; this doesn't depend on it.
      timeout: Math.ceil(Math.max(MIN_TIMEOUT_MS, durationSeconds * TIMEOUT_PER_SECOND_MS)),
      maxBuffer: 16 * 1024 * 1024,
    });

    const raw = JSON.parse(await fs.readFile(outPath, "utf8")) as CtcWord[];

    const lines = wordsToLines(raw);
    if (lines.length === 0) return null;
    measuredByBytes.set(key, structuredClone(lines));
    if (measuredByBytes.size > MEASURED_KEPT) {
      measuredByBytes.delete(measuredByBytes.keys().next().value!);
    }
    return lines;
  } catch (err) {
    // Named for the reason lib/forced-align.ts gives: "it quietly didn't run"
    // is the failure that looks like success.
    console.error("measuring word times failed", err);
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
