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
import { WORDS_VERSION, type MeasuredAyahGroups, type MeasuredAyahWords } from "@/lib/word-light";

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

/**
 * Why an entry lit whole: the checks scripts/word_times.py found failing, in
 * the order it tried them (rule 1, 2 or 3, "run", "window"; rule 1 carries
 * the word, its score and its seconds). Empty = not known.
 */
export type RefusedAyah = { ayah: number; at: number; why: Record<string, unknown>[] };
export type WordTimesResult = {
  ayat: MeasuredAyahWords[];
  checked: number;
  passed: number;
  /** Absent from measurers before Dec 9 2026. Kept on this Mac only, never stored on the row. */
  refused?: RefusedAyah[];
  /**
   * Refused ayat lit in part (lib/word-light.ts). Each is in `refused`
   * too: a later `--refused` run still reads it, and all of it passing
   * then takes the partial's place. Absent before Dec 14 2026.
   */
  parts?: MeasuredAyahGroups[];
};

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
    // scripts/word_times.py writes each recording's out file as it finishes it.
    const readOuts = () =>
      Promise.all(
        batch.map(async (b) => {
          try {
            const raw = JSON.parse(await fs.readFile(b.out, "utf8")) as WordTimesResult;
            return Array.isArray(raw.ayat) ? raw : null;
          } catch {
            return null; // never written, or cut off mid-write by a kill
          }
        }),
      );
    try {
      await execFileAsync(PYTHON, [script, "--batch", jobsPath], {
        // Whole milliseconds, as lib/measured-words.ts explains.
        timeout: Math.ceil(Math.max(MIN_TIMEOUT_MS, seconds * TIMEOUT_PER_SECOND_MS)),
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch (err) {
      // Named, as lib/forced-align.ts names its own: "it quietly didn't run"
      // is the failure that looks like success. What the batch finished before
      // it was killed is kept: Dec 15 2026, a batch killed at its time limit
      // (07:08) had measured 3 of its 6 recordings and one macOS killed for
      // memory (SIGKILL, 19:15) 4 of its 5, and all 11 were thrown away.
      console.error("measuring word times failed", err);
    }
    return await readOuts();
  } catch (err) {
    console.error("measuring word times failed", err);
    return jobs.map(() => null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * The stretches of audio a job with `only` reads, in seconds: each chosen
 * entry from a little before its start to the next entry's start (or its
 * own end, if later), as scripts/word_times.py cuts its window (LEAD, TAIL
 * 0.4s there; everything it reads again is inside that window). The last
 * entry reads to the end. What `partialCopy` fetches for an --only run.
 */
export function measuredWindows(
  timings: { ayah: number; startSeconds: number; endSeconds: number }[],
  only: [number, number][],
): [number, number][] {
  const chosen = new Set(only.map(([a, at]) => `${a}@${at.toFixed(2)}`));
  const sorted = [...timings].sort((a, b) => a.startSeconds - b.startSeconds);
  return sorted.flatMap((t, k) => {
    if (!chosen.has(`${t.ayah}@${t.startSeconds.toFixed(2)}`)) return [];
    const next = k + 1 < sorted.length ? sorted[k + 1].startSeconds : Infinity;
    return [[Math.max(0, t.startSeconds - 0.4), Math.max(t.endSeconds, next) + 0.4] as [number, number]];
  });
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
 * The most audio one batch (one Python process) reads: 20 minutes.
 * Dec 15 2026, the --refused run over 1,859 recordings: batches of six up
 * to ~50 minutes of audio ran at 0.14 min per audio-minute all night; the
 * last batches, six recordings of 25-30 minutes each (whole long surahs
 * decoded), grew the measurer to ~6 GB, in swap at 1% CPU (2.3 min per
 * audio-minute), and two were killed, by their time limit or by macOS. A
 * recording longer than this goes alone: its memory goes when it ends,
 * and a kill costs that one recording.
 */
export const BATCH_AUDIO_SECONDS = 20 * 60;

/** Consecutive groups of at most `count` items and `maxSeconds` of audio; an item over it alone. */
export function audioBatches<T>(items: T[], seconds: (t: T) => number, count: number, maxSeconds = BATCH_AUDIO_SECONDS): T[][] {
  const out: T[][] = [];
  let group: T[] = [];
  let sum = 0;
  for (const item of items) {
    const s = seconds(item);
    if (group.length && (group.length >= count || sum + s > maxSeconds)) {
      out.push(group);
      group = [];
      sum = 0;
    }
    group.push(item);
    sum += s;
  }
  if (group.length) out.push(group);
  return out;
}

/** How far back the pace is read from: long enough to span a slow batch. */
export const PACE_MINUTES = 20;

/**
 * "13:42 · 310 ayat left, about 1h 05m at this pace": the clock, the ayat
 * left, and the time left from the **audio** left at the pace of the last
 * twenty minutes. Dec 15 2026: time follows minutes of audio read (0.14 min
 * each on a quiet Mac, cv 0.31 over 193 batches; per ayah cv 0.42), and
 * --shortest leaves the longest ayat for last, so a pace in ayat said 5 pm
 * for a run that ended at 7:15. `marks` is (when, audio seconds done) per
 * batch, kept by the caller.
 */
export function timeLeft(
  marks: [number, number][],
  now: number,
  secondsDone: number,
  secondsLeft: number,
  ayatLeft: number,
): string {
  marks.push([now, secondsDone]);
  while (marks.length > 2 && now - marks[1][0] >= PACE_MINUTES * 60_000) marks.shift();
  const [since, doneThen] = marks[0];
  const clock = new Date(now).toTimeString().slice(0, 5);
  if (secondsDone <= doneThen || now <= since) return `${clock} · ${ayatLeft} ayat left`;
  const minutes = Math.round(((now - since) / 60_000 / (secondsDone - doneThen)) * secondsLeft);
  return `${clock} · ${ayatLeft} ayat left, about ${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m at this pace`;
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
  const parts = (cached.result.parts ?? []).filter((w) => want.has(id([w.ayah, w.at])));
  return { ayat, checked: only.length, passed: ayat.length, parts };
}

/**
 * Groups measured again for the entries in `read`, merged onto the row's:
 * an entry now lit word by word has none; one read again has what this
 * reading gave it, or none; one not read keeps what it had while its
 * timing still stands.
 */
export function mergedGroups(
  timings: { ayah: number; startSeconds: number }[],
  words: MeasuredAyahWords[],
  kept: MeasuredAyahGroups[],
  fresh: MeasuredAyahGroups[],
  read: [number, number][],
): MeasuredAyahGroups[] {
  const same = (w: { ayah: number; at: number }, t: { ayah: number; startSeconds: number }) =>
    w.ayah === t.ayah && Math.abs(w.at - t.startSeconds) <= 0.01;
  return timings.flatMap((t) => {
    if (words.some((w) => same(w, t))) return [];
    const wasRead = read.some(([ayah, at]) => same({ ayah, at }, t));
    const hit = fresh.find((w) => same(w, t)) ?? (wasRead ? undefined : kept.find((w) => same(w, t)));
    return hit ? [hit] : [];
  });
}

/** What goes into `ayahTimings` beside the timings these were measured on. */
export function storedWords(result: WordTimesResult): {
  words: MeasuredAyahWords[];
  wordGroups: MeasuredAyahGroups[];
  wordsCheck: number;
} {
  return { words: result.ayat, wordGroups: result.parts ?? [], wordsCheck: WORDS_VERSION };
}
