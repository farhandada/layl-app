/**
 * Refines ayah times by forced alignment against the text we already know.
 *
 * The second half of a two-stage answer. lib/ayah-align.ts decides *which*
 * ayat a recording contains, which it does well — it walks a transcript
 * against the corpus with a monotonic cursor and reports coverage 1.000 on
 * most of the library. What it cannot do is say precisely *when*, because
 * whisper is a transcription model: its timestamps are a by-product of
 * decoding rather than a measurement, and on held mujawwad notes they drift a
 * word or two, which at that pace is seconds.
 *
 * A CTC model answers the other question natively. Given the audio and the
 * exact text, it scores every 20ms frame against the known character sequence
 * and dynamic programming finds the single best path — there is nothing to
 * mishear, because the text is fixed. Measured with the same probe that judged
 * the old timings: Ash-Shu'ara went from 3 of 8 ayah starts landing exactly on
 * the word to 7 of 8, and the "slightly early" failure disappeared entirely —
 * every ayah it places is either exact or unreadable by the probe.
 *
 * Optional by design. The model needs torch, which the app image does not
 * carry and the e2-micro could not run; when it isn't there this returns null
 * and the whisper timings stand, which is what the library had before and is
 * still better than nothing. Never call it from a request.
 *
 * Node runtime only.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Interpreter with torch, torchaudio and transformers installed.
 *
 * Its own environment rather than the system python: the stack is about 900MB
 * of wheels plus a 1.9GB model cache, and none of it belongs anywhere near the
 * app. Unset means forced alignment is simply unavailable.
 */
const PYTHON = process.env.FORCED_ALIGN_PYTHON;

/** Minutes per minute of audio, measured at 0.08x — this is very generous. */
const TIMEOUT_PER_SECOND_MS = 1500;
const MIN_TIMEOUT_MS = 5 * 60_000;

export type AlignSpecLine = {
  ayah: number;
  /** Whisper's rough time, used only to seed chunking. */
  startSeconds?: number;
};

export type ForcedAlignSpec = {
  surahNumber: number;
  lines: AlignSpecLine[];
  /**
   * The opening formula, when the recording has one to time.
   *
   * Carried here rather than looked up in the aligner because whether a
   * recording *contains* it is a fact about the recording, not the surah —
   * a track starting at ayah 50 has no Basmala in front of it.
   */
  basmala?: string | null;
};

/** Whether the environment can do this at all. */
export function forcedAlignAvailable(): boolean {
  return Boolean(PYTHON);
}

/**
 * What was measured for one line.
 *
 * `endSeconds` is where the line's last *character* stops, which is not where
 * its last sound does — a held final note is one character and then silence as
 * far as CTC is concerned. Null where the aligner could not vouch for it.
 */
export type MeasuredLine = { startSeconds: number; endSeconds: number | null };

/**
 * Per-line times keyed by ayah number, plus `byLine`: the same, by position in
 * the spec's lines, for a timeline that recites an ayah more than once.
 */
export type ForcedAlignResult = Map<number, MeasuredLine> & {
  byLine: (MeasuredLine | undefined)[];
};

/**
 * Per-line times in seconds, keyed by ayah number (0 is the Basmala), or null
 * when forced alignment could not run.
 *
 * Returning null rather than throwing is deliberate: this is a refinement over
 * a timeline that already exists, so failing it must cost the precision and
 * not the track.
 */
export async function forcedAlign(
  audioPath: string,
  spec: ForcedAlignSpec,
  durationSeconds: number,
): Promise<ForcedAlignResult | null> {
  if (!PYTHON) return null;

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-fa-"));
  const specPath = path.join(dir, "spec.json");
  const outPath = path.join(dir, "out.json");
  const script = path.join(process.cwd(), "scripts", "forced_align.py");
  const corpus = path.join(process.cwd(), "data", "quran-uthmani.txt");

  try {
    await fs.writeFile(specPath, JSON.stringify({
      surah: spec.surahNumber,
      basmala: spec.basmala ?? null,
      ayat: spec.lines.map((l) => ({ ayah: l.ayah, startSeconds: l.startSeconds ?? null })),
    }), "utf8");

    // Whole milliseconds, as lib/measured-words.ts explains.
    const timeout = Math.ceil(Math.max(MIN_TIMEOUT_MS, durationSeconds * TIMEOUT_PER_SECOND_MS));
    await execFileAsync(PYTHON, [script, audioPath, corpus, specPath, outPath], {
      timeout,
      maxBuffer: 16 * 1024 * 1024,
    });

    const raw = JSON.parse(await fs.readFile(outPath, "utf8")) as {
      starts?: Record<string, number>;
      ends?: Record<string, number>;
      lineStarts?: (number | null)[];
      lineEnds?: (number | null)[];
    };
    const out = new Map<number, MeasuredLine>();
    for (const [k, v] of Object.entries(raw.starts ?? {})) {
      const n = Number(k);
      if (!Number.isInteger(n) || n < 0 || !Number.isFinite(v) || v < 0) continue;
      const end = raw.ends?.[k];
      out.set(n, {
        startSeconds: v,
        endSeconds: typeof end === "number" && Number.isFinite(end) && end >= v ? end : null,
      });
    }
    if (out.size === 0) return null;
    // The same measurements by position in `spec.lines`, which is the only way
    // to tell apart two recitations of one ayah (lib/ayah-align.ts, passes).
    const byLine: (MeasuredLine | undefined)[] = spec.lines.map((_, i) => {
      const v = raw.lineStarts?.[i];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return undefined;
      const end = raw.lineEnds?.[i];
      return {
        startSeconds: v,
        endSeconds: typeof end === "number" && Number.isFinite(end) && end >= v ? end : null,
      };
    });
    return Object.assign(out, { byLine });
  } catch (err) {
    // Named, not swallowed silently: the whole point of this file is that the
    // timings get better, and "it quietly didn't run" is the failure that
    // looks like success.
    console.error("forced alignment failed", err);
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
