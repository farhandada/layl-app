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
import { withPasses } from "@/lib/missed-passes";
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
  /** Measure only these entries ([ayah, startSeconds]); all of `timings` still bound the windows. */
  only?: [number, number][];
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
        await fs.writeFile(
          spec,
          JSON.stringify({ surah: job.surahNumber, timings: job.timings, ...(job.only ? { only: job.only } : {}) }),
          "utf8",
        );
        return { audio: job.audioPath, corpus, spec, out: path.join(dir, `out-${i}.json`) };
      }),
    );
    const jobsPath = path.join(dir, "jobs.json");
    await fs.writeFile(jobsPath, JSON.stringify(batch), "utf8");
    const seconds = jobs.reduce((sum, j) => sum + jobSeconds(j), 0);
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

/** Seconds of recitation a job reads: the whole timeline, or only its chosen entries' windows. */
export function jobSeconds(job: WordTimesJob): number {
  if (!job.only) return Math.max(0, ...job.timings.map((t) => t.endSeconds));
  const chosen = new Set(job.only.map(([a, at]) => `${a}@${at.toFixed(2)}`));
  return job.timings
    .filter((t) => chosen.has(`${t.ayah}@${t.startSeconds.toFixed(2)}`))
    .reduce((sum, t) => sum + Math.max(0, t.endSeconds - t.startSeconds), 0);
}

/**
 * The entries words are measured against: the timeline as it is served,
 * passes merged in by `withPasses` (lib/track-ayat.ts looks words up on
 * exactly these). Measured on the raw entries instead, a pass running
 * straight into its ayah's own entry moved the served start away from
 * every stored word list, and the ayah lit whole however well it measured:
 * 14 ayat in production, Dec 6 2026 (`pnpm words:audit`, "pass merged").
 * Read as one span, the reciter saying it twice is the going-back the
 * measurer already times (4 of 23 such spans passed, each as said twice).
 */
export function wordEntries(
  timings: { ayah: number; startSeconds: number; endSeconds: number }[],
  passes: { ayah: number; startSeconds: number; endSeconds: number }[] | null,
): { ayah: number; startSeconds: number; endSeconds: number }[] {
  return withPasses(
    timings.map((t) => ({ ayah: t.ayah, startSeconds: t.startSeconds, endSeconds: t.endSeconds, confidence: 1 })),
    passes,
  ).map((t) => ({ ayah: t.ayah, startSeconds: t.startSeconds, endSeconds: t.endSeconds }));
}

/**
 * The ayat of a measured row that light whole: refused when measured, or
 * re-timed since (its words keyed by a start that has moved). What
 * `words:measure --refused` reads again.
 */
export function unlitEntries(
  timings: { ayah: number; startSeconds: number }[],
  words: MeasuredAyahWords[],
): [number, number][] {
  return timings
    .filter((t) => !words.some((w) => w.ayah === t.ayah && Math.abs(w.at - t.startSeconds) <= 0.01))
    .map((t) => [t.ayah, t.startSeconds]);
}

/**
 * Words measured again for some entries, merged onto the row's: what still
 * matches a timing is kept, what no longer does (re-timed) goes, the new
 * replace any for the same entry.
 */
export function mergedWords(
  timings: { ayah: number; startSeconds: number }[],
  kept: MeasuredAyahWords[],
  fresh: MeasuredAyahWords[],
): MeasuredAyahWords[] {
  const same = (w: MeasuredAyahWords, t: { ayah: number; startSeconds: number }) =>
    w.ayah === t.ayah && Math.abs(w.at - t.startSeconds) <= 0.01;
  return timings.flatMap((t) => {
    const hit = fresh.find((w) => same(w, t)) ?? kept.find((w) => same(w, t));
    return hit ? [hit] : [];
  });
}

/**
 * A measurement of some entries reused for fewer of them: `words:measure
 * --refused` reads a row's unlit entries, writes what passed, and a later
 * run (after a dropped connection, Dec 6 2026) finds that row with fewer
 * unlit. What was read for a superset answers for the subset; anything not
 * read then is read again (null).
 */
export function reuseMeasured(
  cached: { only: [number, number][]; result: WordTimesResult },
  only: [number, number][],
): WordTimesResult | null {
  const id = ([a, at]: [number, number]) => `${a}@${at.toFixed(2)}`;
  const read = new Set(cached.only.map(id));
  if (!only.every((e) => read.has(id(e)))) return null;
  const want = new Set(only.map(id));
  const ayat = cached.result.ayat.filter((w) => want.has(id([w.ayah, w.at])));
  return { ayat, checked: only.length, passed: ayat.length };
}

/** What goes into `ayahTimings` beside the timings these were measured on. */
export function storedWords(result: WordTimesResult): { words: MeasuredAyahWords[]; wordsCheck: number } {
  return { words: result.ayat, wordsCheck: WORDS_VERSION };
}
