/**
 * The last word on an automatic cut: made only if it leaves every ayah whole.
 *
 * `lib/cut-check.ts` asks the question from measurements; this is where an
 * import acts on the answer, and where the answer is heard when the
 * measurements can't settle it. Run on every cut an import would make unasked
 * (`measuredFatihahCuts`), after the rules that placed its edges — so a rule
 * that misplaces an edge in a shape nobody has met yet costs a Fatihah left in
 * (an annoyance, which the Review sheet takes out in a tap) instead of an ayah
 * cut off (the hard rule).
 *
 * What it was built on, from `pnpm cuts:check` over production, Nov 29 2026:
 * of 384 stored cuts, one held a whole rakah of Al-Anbiya (36-44), two ran
 * through an ayah's opening words fused onto "ad-dallin" (29:53, 9:112), and
 * several started inside a Basmala Gebril says without a breath (Yunus,
 * An-Nahl). Every one of those is refused here.
 *
 * Node runtime only: it runs ffmpeg and whisper.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DETECTION_MODEL, transcribeClip, type TranscriptSegment } from "@/lib/detect-audio";
import { placeWords } from "@/lib/detect-ayah";
import { arabicWords } from "@/lib/arabic";
import {
  blocksOutright,
  checkCut,
  joinReadsWhole,
  nearestPlaced,
  needsHearing,
  wordsForCheckFromLines,
} from "@/lib/cut-check";

const execFileAsync = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

/** Seconds of kept audio heard either side of a join: enough for the last and first words. */
const HEAR_SECONDS = 6;

type Range = { startSeconds: number; endSeconds: number };

export type GatedCuts = { cuts: Range[]; refused: { cut: Range; why: string }[] };

async function hear(audioPath: string, from: number, seconds: number): Promise<string> {
  if (from < 0) {
    seconds += from;
    from = 0;
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cut-gate-"));
  const wav = path.join(dir, "join.wav");
  try {
    await execFileAsync(FFMPEG, ["-y", "-loglevel", "error", "-ss", String(from), "-t", String(seconds), "-i", audioPath, "-ar", "16000", "-ac", "1", wav], { timeout: 60_000 });
    // The Qur'an fine-tune: it keeps a partial tail word that the general
    // model drops (see timings:confirm), and a partial word is the question.
    return await transcribeClip(wav, DETECTION_MODEL);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * Whether whisper's Qur'an model hears the surah's own words in a stretch: a
 * run of three placed in it. The second opinion `rukuhCuts` asks before
 * cutting a break, since the CTC words left Saba's slurred 34:14 unplaced and
 * the sound alone can read soft recitation as dhikr. True when it can't run:
 * a break that can't be cleared is not cut.
 */
export async function surahHeardIn(audioPath: string, from: number, to: number, surah: number): Promise<boolean> {
  try {
    const ws = arabicWords(await hear(audioPath, from, to - from));
    const placed = placeWords(ws);
    let run = 0;
    for (const p of placed) {
      run = p && p.surah === surah ? run + 1 : 0;
      if (run >= 3) return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * The cuts that leave every ayah whole, and why each other one was refused.
 * `lines` are the measured words of the whole recording, `env` its loudness,
 * `surah` what it is filed under (null: any but Al-Fatihah). A cut whose join
 * can't be heard (whisper not running) is refused: blank beats a guess.
 */
export async function cutsThatKeepAyatWhole(
  audioPath: string,
  cuts: Range[],
  lines: TranscriptSegment[],
  env: ArrayLike<number>,
  surah: number | null,
  durationSeconds: number,
  /** Ayat the cuts are meant to take (`checkCut`'s `taking`): a partial one at a clip's edge. */
  taking: readonly { surah: number; ayah: number }[] = [],
): Promise<GatedCuts> {
  if (!cuts.length) return { cuts: [], refused: [] };
  const words = wordsForCheckFromLines(lines);
  const asCuts = cuts.map((c) => ({ start: c.startSeconds, end: c.endSeconds }));
  const kept = (t: number) => !asCuts.some((c) => t >= c.start && t < c.end);
  const out: GatedCuts = { cuts: [], refused: [] };
  for (let i = 0; i < cuts.length; i++) {
    const c = asCuts[i];
    const issues = checkCut(c, words, surah, env, kept, durationSeconds, taking);
    const outright = issues.find(blocksOutright);
    if (outright) {
      out.refused.push({ cut: cuts[i], why: `${outright.kind}: ${outright.detail}` });
      continue;
    }
    if (issues.some(needsHearing)) {
      const { prev, next } = nearestPlaced(words, c);
      let verdict: { beforeOk: boolean; afterOk: boolean };
      try {
        const before = c.start > 1 ? await hear(audioPath, c.start - HEAR_SECONDS, HEAR_SECONDS) : null;
        const after = c.end < durationSeconds - 0.05 ? await hear(audioPath, c.end, HEAR_SECONDS) : null;
        verdict = joinReadsWhole(before, after, prev, next);
      } catch (err) {
        out.refused.push({ cut: cuts[i], why: `the join could not be heard: ${String(err).slice(0, 200)}` });
        continue;
      }
      if (!verdict.beforeOk || !verdict.afterOk) {
        const which = [!verdict.beforeOk && "before", !verdict.afterOk && "after"].filter(Boolean).join(" and ");
        out.refused.push({ cut: cuts[i], why: `the join does not read whole ${which} it (${issues.filter(needsHearing).map((x) => x.kind).join(", ")})` });
        continue;
      }
    }
    out.cuts.push(cuts[i]);
  }
  return out;
}
