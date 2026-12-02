/**
 * Runs scripts/word_times.py: when each word of a timed recitation starts,
 * for the ayat where that can be shown right (its header has the rules and
 * the measurements behind them; lib/word-light.ts serves the result).
 *
 * Node only, and optional like forced alignment: it needs
 * `FORCED_ALIGN_PYTHON` and the same model, which the e2-micro never
 * carries. Unset, it answers null and nothing is lit word by word — the
 * ayat light whole, as they always did. Never in a request: the worker
 * (lib/align-track.ts) and `pnpm words:measure` at home.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { WORDS_VERSION, type MeasuredAyahWords } from "@/lib/word-light";

const execFileAsync = promisify(execFile);
const PYTHON = process.env.FORCED_ALIGN_PYTHON || "";
const MIN_TIMEOUT_MS = 10 * 60_000;
/**
 * Measured Dec 1 2026 on the Mac's CPU: an eighth of real time for the
 * reading and the checks together (four recordings, 66 minutes, 9.5 minutes)
 * on a quiet Mac. A quarter of real time was the first budget and a busy Mac
 * (tests, a render, the Simulator) overran it on six full surahs, killing all
 * six; so over half, before giving up.
 */
const TIMEOUT_PER_SECOND_MS = 600;

export type WordTimesJob = {
  audioPath: string;
  surahNumber: number;
  timings: { ayah: number; startSeconds: number; endSeconds: number }[];
};

export type WordTimesResult = { ayat: MeasuredAyahWords[]; checked: number; passed: number };

export function wordTimesAvailable(): boolean {
  return Boolean(PYTHON);
}

/**
 * One result per job, in order: null for a job that failed (its own
 * failure, not the batch's). The model is loaded once for all of them.
 */
export async function measureWordTimes(jobs: WordTimesJob[]): Promise<(WordTimesResult | null)[]> {
  if (!PYTHON || jobs.length === 0) return jobs.map(() => null);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-words-"));
  const script = path.join(process.cwd(), "scripts", "word_times.py");
  const corpus = path.join(process.cwd(), "data", "quran-uthmani.txt");
  try {
    const batch = await Promise.all(
      jobs.map(async (job, i) => {
        const spec = path.join(dir, `spec-${i}.json`);
        await fs.writeFile(spec, JSON.stringify({ surah: job.surahNumber, timings: job.timings }), "utf8");
        return { audio: job.audioPath, corpus, spec, out: path.join(dir, `out-${i}.json`) };
      }),
    );
    const jobsPath = path.join(dir, "jobs.json");
    await fs.writeFile(jobsPath, JSON.stringify(batch), "utf8");
    const seconds = jobs.reduce((sum, j) => sum + Math.max(0, ...j.timings.map((t) => t.endSeconds)), 0);
    await execFileAsync(PYTHON, [script, "--batch", jobsPath], {
      // Whole milliseconds, as lib/measured-words.ts explains.
      timeout: Math.ceil(Math.max(MIN_TIMEOUT_MS, seconds * TIMEOUT_PER_SECOND_MS)),
      maxBuffer: 16 * 1024 * 1024,
    });
    return await Promise.all(
      batch.map(async (b) => {
        try {
          const raw = JSON.parse(await fs.readFile(b.out, "utf8")) as WordTimesResult;
          return Array.isArray(raw.ayat) ? raw : null;
        } catch {
          return null;
        }
      }),
    );
  } catch (err) {
    // Named, as lib/forced-align.ts names its own: "it quietly didn't run"
    // is the failure that looks like success.
    console.error("measuring word times failed", err);
    return jobs.map(() => null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** What goes into `ayahTimings` beside the timings these were measured on. */
export function storedWords(result: WordTimesResult): { words: MeasuredAyahWords[]; wordsCheck: number } {
  return { words: result.ayat, wordsCheck: WORDS_VERSION };
}
