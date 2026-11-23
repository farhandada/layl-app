/**
 * Which of a recording's gaps are breaks, by listening to them.
 *
 * lib/gap-skip.ts says why a gap in the timeline proves nothing and what
 * would: the words inside it. This is the part that gets them. For each
 * candidate the audio is cut with a minute either side, the CTC model
 * measures every word in it (scripts/ctc_words.py — the model forced
 * alignment uses, which gives a word the frames it occupied rather than an
 * estimate), `findFatihahRecitations` reads off the Al-Fatihahs, and
 * `confirmBreaks` keeps the runs that hold nothing else.
 *
 * Node runtime only and optional by construction, like everything that needs
 * that model: `FORCED_ALIGN_PYTHON` unset means no answer, and no answer means
 * nothing is skipped. It runs where alignment runs — after an import on the
 * worker at home, and `pnpm breaks:check` for what is already stored.
 *
 * Three things here were each bought by a wrong answer on Nov 21 2026:
 *
 *  - **The whole file is decoded first, and the clips are cut from that.**
 *    An MP3 has no index, so seeking in one is a guess from its bitrate, and
 *    a header that lies makes the guess wrong: asked for 298s of a file whose
 *    header claims 449s and which holds 300.6, ffmpeg handed back recitation
 *    from somewhere earlier, and it was written down as "150 seconds of
 *    recitation after the surah". PCM has no such doubt.
 *  - **The length used is the decoded one**, for the same file's reason.
 *  - **A minute of context**, not twenty seconds. The Fatihah finder gives a
 *    few unplaced words beside a Fatihah to it, and with twenty seconds the
 *    six words of the surah before one were too few to be placed as the
 *    surah, so the Fatihah was said to start at the top of the clip.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { findFatihahRecitations, rakahFatihahs } from "@/lib/detect-boundaries";
import {
  breakCandidates,
  confirmBreaks,
  MIN_BREAK_SECONDS,
  MIN_SOUND_SECONDS,
  PAUSE_MIN_SECONDS,
  quietBreakBar,
  type BreakCandidate,
  type ConfirmedBreak,
  type GapAyah,
} from "@/lib/gap-skip";
import { wordsToLines, type CtcWord } from "@/lib/measured-words";
import { ayahWords, readAlong, type HeardWord } from "@/lib/read-along";
import { confirmsPass, passCandidates, type TimedAyah } from "@/lib/missed-passes";
import { transcribeClip } from "@/lib/detect-audio";
import { FATIHAH_SURAH_NUMBER } from "@/lib/surahs";

const execFileAsync = promisify(execFile);

/**
 * Stamped on a timeline beside its breaks. Bump it when what a stored break
 * means changes, so `pnpm breaks:check` measures the old ones again.
 * 3: silences skipped only from 15s (MIN_QUIET_SECONDS), Nov 22 2026.
 * 4: an Al-Fatihah skipped only as a rakah's (rakahFatihahs), Nov 22 2026.
 * 5: a lone Fatihah followed by the surah is a rakah's too, and an edge never
 *    passes a long fused word that may hold the surah (MAX_EDGE_WORD_SECONDS).
 */
export const BREAK_CHECK_VERSION = 5;

const SAMPLE_RATE = 16_000;
/** 16-bit mono. */
const BYTES_PER_SECOND = SAMPLE_RATE * 2;
/** Audio either side of a candidate, so the words round it can be placed. */
const CONTEXT_SECONDS = 60;
/** The level is read in frames this long. */
const FRAME_SECONDS = 0.05;
/**
 * A frame this far under the recitation's own level is quiet; anything
 * nearer to it is sound, and sound that is not Al-Fatihah ends a break.
 * See `soundIn` for what "the recitation's own level" is.
 */
export const QUIET_BELOW_DB = 18;
/** Two sounds this close are one: the dip inside a word is not a pause. */
const SOUND_BRIDGE_SECONDS = 0.2;
const MIN_TIMEOUT_MS = 5 * 60_000;
const TIMEOUT_PER_SECOND_MS = 1_500;

export function breakCheckAvailable(): boolean {
  return Boolean(process.env.FORCED_ALIGN_PYTHON);
}

export type BreakCheck = {
  /** What is safe to skip, in the seconds the timings were given in. */
  breaks: ConfirmedBreak[];
  /** Where it looked. */
  candidates: BreakCandidate[];
  /** The audio's decoded length, which is not always what its header says. */
  audioSeconds: number;
  /** The shortest silence between two ayat this recording skips (`quietBreakBar`). */
  quietBar: number;
  /** lib/read-along.ts. Null where too few words were heard to judge. */
  readAlong: number | null;
  /** Every word heard in the recording, measured. */
  wholeWords: HeardWord[];
  /** Ayat said again that the timeline missed, confirmed (lib/missed-passes.ts). */
  passes: TimedAyah[];
  /** Every candidate pass, with what whisper heard and whether it agreed. */
  passChecks: PassCheck[];
};

export type PassCheck = TimedAyah & { transcript: string | null; confirmed: boolean };

/** Lead and tail round a candidate pass when it is cut for whisper. */
const PASS_CLIP_PAD_SECONDS = 0.5;

/**
 * Each candidate pass cut from the decoded audio and transcribed by whisper's
 * general model: confirmed only where it names the same ayah. Whisper failing
 * confirms nothing.
 */
async function secondOpinion(
  pcmPath: string,
  dir: string,
  candidates: TimedAyah[],
  text: Map<number, string[]>,
): Promise<PassCheck[]> {
  if (candidates.length === 0) return [];
  const out: PassCheck[] = [];
  const pcm = await fs.open(pcmPath, "r");
  try {
    for (const [i, c] of candidates.entries()) {
      const start = Math.floor(Math.max(0, c.startSeconds - PASS_CLIP_PAD_SECONDS) * SAMPLE_RATE) * 2;
      const length = Math.floor((c.endSeconds - c.startSeconds + 2 * PASS_CLIP_PAD_SECONDS) * SAMPLE_RATE) * 2;
      const data = Buffer.alloc(length);
      const { bytesRead } = await pcm.read(data, 0, length, start);
      const wav = path.join(dir, `pass-${i}.wav`);
      await fs.writeFile(wav, Buffer.concat([wavHeader(bytesRead), data.subarray(0, bytesRead)]));
      let transcript: string | null = null;
      try {
        transcript = await transcribeClip(wav);
      } catch (err) {
        console.error(`second opinion on ayah ${c.ayah} at ${c.startSeconds.toFixed(1)}s failed`, err);
      }
      out.push({ ...c, transcript, confirmed: transcript !== null && confirmsPass(transcript, c, text) });
    }
  } finally {
    await pcm.close();
  }
  return out;
}

/**
 * Checks every candidate gap of `timings` against the audio at `audioPath`.
 *
 * The timings and the audio must be the same recording in the same seconds:
 * stored timings are in **original** offsets, so this wants the original file.
 * Null when it could not run, which is not the same as finding none.
 */
export async function checkBreaks(
  audioPath: string,
  timings: GapAyah[],
  surahNumber: number,
  /** Names the recording in what BREAKS_KEEP_WORDS keeps. Nothing else reads it. */
  label = "",
): Promise<BreakCheck | null> {
  const python = process.env.FORCED_ALIGN_PYTHON;
  if (!python) return null;

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-breaks-"));
  try {
    const pcmPath = path.join(dir, "audio.pcm");
    await execFileAsync(
      "ffmpeg",
      ["-v", "error", "-nostdin", "-y", "-i", audioPath, "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", pcmPath],
      { timeout: 20 * 60_000, maxBuffer: 16 * 1024 * 1024 },
    );
    const audioSeconds = (await fs.stat(pcmPath)).size / BYTES_PER_SECOND;
    const whole = await fileLevels(pcmPath);
    const shape = recordingShape(whole, timings);
    const quietBar = quietBreakBar(shape.pauses);

    const candidates = breakCandidates(timings, audioSeconds).filter(
      // Past the end of the audio there is nothing to hear and nothing to skip.
      (c) => c.startSeconds < audioSeconds,
    );
    const pcm = await fs.open(pcmPath, "r");
    const clips: { candidate: BreakCandidate; from: number; out: string; levels: Float32Array }[] = [];
    let clipSeconds = 0;
    try {
      for (const [i, candidate] of candidates.entries()) {
        const from = Math.max(0, candidate.startSeconds - CONTEXT_SECONDS);
        const to = Math.min(audioSeconds, candidate.endSeconds + CONTEXT_SECONDS);
        // Whole samples, or the clip starts half a sample out.
        const start = Math.floor(from * SAMPLE_RATE) * 2;
        const length = Math.max(0, Math.floor(to * SAMPLE_RATE) * 2 - start);
        const data = Buffer.alloc(length);
        await pcm.read(data, 0, length, start);
        const wav = path.join(dir, `clip-${i}.wav`);
        await fs.writeFile(wav, Buffer.concat([wavHeader(length), data]));
        clips.push({
          candidate,
          from: start / BYTES_PER_SECOND,
          out: path.join(dir, `clip-${i}.json`),
          levels: frameLevels(data),
        });
        clipSeconds += length / BYTES_PER_SECOND;
      }
    } finally {
      await pcm.close();
    }

    // The whole recording too, in the same batch so the model loads once:
    // what is heard all through it is how `readAlong` judges the timeline.
    // Kept apart from the clips rather than read off them, because the clips'
    // words are what every break verdict and test fixture was measured on.
    const wholeOut = path.join(dir, "whole.json");
    const jobs = path.join(dir, "jobs.json");
    await fs.writeFile(
      jobs,
      JSON.stringify([
        ...clips.map((c) => ({ audio: c.out.replace(/\.json$/, ".wav"), out: c.out })),
        { audio: audioPath, out: wholeOut },
      ]),
    );
    await execFileAsync(python, [path.join(process.cwd(), "scripts", "ctc_words.py"), "--batch", jobs], {
      timeout: Math.ceil(Math.max(MIN_TIMEOUT_MS, (clipSeconds + audioSeconds) * TIMEOUT_PER_SECOND_MS)),
      maxBuffer: 16 * 1024 * 1024,
    });

    const wholeWords = (JSON.parse(await fs.readFile(wholeOut, "utf8")) as CtcWord[]).map(
      (w): HeardWord => ({ text: w.text, startSeconds: w.start, endSeconds: w.end }),
    );
    // Which Fatihahs are a rakah's is a question about the whole recording:
    // how many there are, and whether a lone one has the surah either side.
    const rakahs = recordingFatihahs(wholeWords, surahNumber);
    const breaks: ConfirmedBreak[] = [];
    const heard: KeptEvidence["heard"] = [];
    for (const clip of clips) {
      const raw = JSON.parse(await fs.readFile(clip.out, "utf8")) as CtcWord[];
      const { sound, voiceDb } = soundIn(clip.levels, raw, clip.from);
      const found = breaksIn(clip.candidate, raw, sound, clip.from, surahNumber, quietBar, rakahs);
      breaks.push(...found);
      heard.push({
        surahNumber,
        candidate: clip.candidate,
        clipStartSeconds: clip.from,
        words: raw,
        sound,
        voiceDb,
        // How loud the candidate itself is against the voice: the number the
        // quiet bar was set from, kept so it can be set again.
        loudestDb: loudestIn(clip.levels, clip.from, clip.candidate) - voiceDb,
        found,
      });
    }
    const text = ayahWords(surahNumber);
    const passChecks = await secondOpinion(
      pcmPath,
      dir,
      passCandidates(wholeWords, timings, text, breaks, audioSeconds),
      text,
    );
    const passes = passChecks.filter((p) => p.confirmed).map(({ ayah, startSeconds, endSeconds }) => ({
      ayah,
      startSeconds: Math.round(startSeconds * 100) / 100,
      endSeconds: Math.round(endSeconds * 100) / 100,
    }));
    // Judged on what will be served: the timeline with its passes in it.
    const along = readAlong(wholeWords, [...timings, ...passes], surahNumber, breaks).score;
    // Kept even with no candidate: "the audio ends before the gap the stored
    // length implied" is a finding, and `--from` can only write what was kept.
    await keep(audioPath, { label, audioSeconds, quietBar, readAlong: along, wholeWords, passChecks, heard });
    return {
      breaks: breaks.map(rounded),
      candidates,
      audioSeconds,
      quietBar,
      readAlong: along,
      wholeWords,
      passes,
      passChecks,
    };
  } catch (err) {
    // Said, for the reason lib/forced-align.ts gives: "it quietly didn't run"
    // is the failure that looks like success.
    console.error("checking breaks failed", err);
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * BREAKS_KEEP_WORDS=<dir> keeps what was measured, one file per recording:
 * the words and the sound are the evidence, and the only way to look at a
 * verdict afterwards (or to make a test of it) without measuring again.
 */
async function keep(audioPath: string, kept: KeptEvidence): Promise<void> {
  const dir = process.env.BREAKS_KEEP_WORDS;
  if (!dir) return;
  await fs.mkdir(dir, { recursive: true });
  const name = (kept.label || path.basename(path.dirname(audioPath))).replace(/[^\w.-]+/g, "_");
  await fs.writeFile(path.join(dir, `${name}.json`), JSON.stringify(kept));
}

/**
 * What BREAKS_KEEP_WORDS keeps for a recording: every candidate with the
 * words and the sound measured round it. Enough to reach the verdict again.
 */
export type KeptEvidence = {
  label: string;
  audioSeconds: number;
  /** Absent in evidence kept before BREAK_CHECK_VERSION 2. */
  quietBar?: number;
  readAlong?: number | null;
  wholeWords?: HeardWord[];
  passChecks?: PassCheck[];
  heard: {
    surahNumber: number;
    candidate: BreakCandidate;
    clipStartSeconds: number;
    words: CtcWord[];
    sound: { startSeconds: number; endSeconds: number }[];
    voiceDb: number;
    loudestDb: number;
    found: ConfirmedBreak[];
  }[];
};

/**
 * The verdict from kept evidence, by the rule as it stands now: for writing
 * what a dry run found without fetching and measuring it all a second time,
 * and for trying a changed rule against everything already measured.
 */
export function judgeKept(kept: KeptEvidence): ConfirmedBreak[] {
  const surah = kept.heard[0]?.surahNumber ?? 0;
  const rakahs = kept.wholeWords ? recordingFatihahs(kept.wholeWords, surah) : undefined;
  return kept.heard
    .flatMap((h) =>
      breaksIn(h.candidate, h.words, h.sound, h.clipStartSeconds, h.surahNumber, kept.quietBar ?? MIN_BREAK_SECONDS, rakahs),
    )
    .map(rounded);
}

/** The Al-Fatihahs of a whole recording that are a rakah's (`rakahFatihahs`). */
export function recordingFatihahs(
  whole: HeardWord[],
  surahNumber: number,
): { startSeconds: number; endSeconds: number }[] {
  if (surahNumber === FATIHAH_SURAH_NUMBER) return [];
  const lines = wordsToLines(whole.map((w) => ({ text: w.text, start: w.startSeconds, end: w.endSeconds })));
  return rakahFatihahs(findFatihahRecitations(lines), whole);
}

/**
 * One candidate's verdict from the words measured round it. Apart from
 * `checkBreaks` so `pnpm test:gap-skip` can put real measured words through
 * the same decision with no audio and no model.
 *
 * A recording that *is* Al-Fatihah has no Fatihah to take out of it: there,
 * only silence is a break.
 */
export function breaksIn(
  candidate: BreakCandidate,
  words: CtcWord[],
  sound: { startSeconds: number; endSeconds: number }[],
  clipStartSeconds: number,
  surahNumber: number,
  quietBar = MIN_BREAK_SECONDS,
  /**
   * The recording's rakah Fatihahs, from its whole-file words
   * (`recordingFatihahs`): a Fatihah in this clip counts only if it is one of
   * them. Left out (a test's single clip), every Fatihah found here counts.
   */
  rakahs?: { startSeconds: number; endSeconds: number }[],
): ConfirmedBreak[] {
  const lines = wordsToLines(words, clipStartSeconds);
  const found = surahNumber === FATIHAH_SURAH_NUMBER ? [] : findFatihahRecitations(lines);
  const fatihah = rakahs
    ? found.filter((f) => rakahs.some((r) => f.startSeconds < r.endSeconds && f.endSeconds > r.startSeconds))
    : found;
  return confirmBreaks(
    candidate,
    lines.flatMap((l) =>
      (l.words ?? []).map((w) => ({
        startSeconds: w.startSeconds,
        endSeconds: w.endSeconds ?? w.startSeconds,
      })),
    ),
    sound,
    fatihah,
    quietBar,
  );
}

/** The level of every FRAME_SECONDS of a whole decoded file, read a piece at a time. */
async function fileLevels(pcmPath: string): Promise<Float32Array> {
  const frameBytes = Math.round(SAMPLE_RATE * FRAME_SECONDS) * 2;
  const size = (await fs.stat(pcmPath)).size;
  const out = new Float32Array(Math.floor(size / frameBytes));
  // Whole frames per read, so no frame straddles two. Al-Baqarah decodes to
  // 200 MB; this holds a megabyte and a bit.
  const chunk = Buffer.alloc(frameBytes * 640);
  const file = await fs.open(pcmPath, "r");
  try {
    for (let at = 0, frame = 0; frame < out.length; ) {
      const { bytesRead } = await file.read(chunk, 0, chunk.length, at);
      if (bytesRead < frameBytes) break;
      const levels = frameLevels(chunk.subarray(0, bytesRead - (bytesRead % frameBytes)));
      out.set(levels.subarray(0, out.length - frame), frame);
      frame += levels.length;
      at += levels.length * frameBytes;
    }
  } finally {
    await file.close();
  }
  return out;
}

/**
 * How a recording sounds between its first ayah and its last: how loud the
 * reciter is, and every pause of PAUSE_MIN_SECONDS or more.
 *
 * The voice is the loudest quarter's edge (75th percentile) of that span,
 * **not** the level under the timeline's ayat: a timeline can be wrong, and
 * on Mustafa Ismail's mujawwad Al-Qiyamah the whisper-timed ayat sat so much
 * in his pauses that the median under them was -50dB in a file whose mean is
 * -17. A pause is a run of frames QUIET_BELOW_DB under that, broken only by a
 * sound of MIN_SOUND_SECONDS or more.
 */
export function recordingShape(
  levels: Float32Array,
  timings: GapAyah[],
): { voiceDb: number; pauses: number[] } {
  if (timings.length === 0) return { voiceDb: -100, pauses: [] };
  const a = Math.max(0, Math.floor(Math.min(...timings.map((t) => t.startSeconds)) / FRAME_SECONDS));
  const b = Math.min(levels.length, Math.ceil(Math.max(...timings.map((t) => t.endSeconds)) / FRAME_SECONDS));
  const span = Array.from(levels.subarray(a, b)).sort((x, y) => x - y);
  const voiceDb = span.length ? span[Math.floor(span.length * 0.75)] : -100;
  const bar = voiceDb - QUIET_BELOW_DB;
  const soundFrames = Math.ceil(MIN_SOUND_SECONDS / FRAME_SECONDS);

  const pauses: number[] = [];
  let quietFrom = -1;
  let soundFrom = -1;
  for (let f = a; f < b; f++) {
    if (levels[f] < bar) {
      if (quietFrom === -1) quietFrom = f;
      soundFrom = -1;
      continue;
    }
    if (soundFrom === -1) soundFrom = f;
    if (quietFrom !== -1 && f - soundFrom + 1 >= soundFrames) {
      const seconds = (soundFrom - quietFrom) * FRAME_SECONDS;
      if (seconds >= PAUSE_MIN_SECONDS) pauses.push(seconds);
      quietFrom = -1;
    }
  }
  return { voiceDb, pauses };
}


/** The level of each FRAME_SECONDS of 16-bit mono PCM, in dB below full scale. */
function frameLevels(pcm: Buffer): Float32Array {
  const perFrame = Math.round(SAMPLE_RATE * FRAME_SECONDS);
  const frames = Math.floor(pcm.length / 2 / perFrame);
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = 0; i < perFrame; i++) {
      const v = pcm.readInt16LE((f * perFrame + i) * 2) / 32768;
      sum += v * v;
    }
    out[f] = sum > 0 ? Math.max(-100, 10 * Math.log10(sum / perFrame)) : -100;
  }
  return out;
}

/**
 * Where a clip is as loud as recitation, and how loud recitation is in it.
 *
 * The voice's level is taken from the clip itself — the median frame under
 * the measured words, which with a minute of context either side is the
 * reciter — rather than fixed, because a studio recording sits at -17dB and
 * a phone at the back of a mosque nowhere near it. A frame within
 * QUIET_BELOW_DB of that is sound.
 */
export function soundIn(
  levels: Float32Array,
  words: CtcWord[],
  clipStartSeconds: number,
): { sound: { startSeconds: number; endSeconds: number }[]; voiceDb: number } {
  const voiced: number[] = [];
  for (const w of words) {
    const a = Math.max(0, Math.floor(w.start / FRAME_SECONDS));
    const b = Math.min(levels.length, Math.ceil(w.end / FRAME_SECONDS));
    for (let f = a; f < b; f++) voiced.push(levels[f]);
  }
  // No words at all in two minutes: go by the loudest tenth of what is there.
  const pool = voiced.length >= 20 ? voiced : Array.from(levels);
  pool.sort((x, y) => x - y);
  const voiceDb = pool.length ? pool[Math.floor(pool.length * (voiced.length >= 20 ? 0.5 : 0.9))] : -100;
  const bar = voiceDb - QUIET_BELOW_DB;

  const bridge = Math.round(SOUND_BRIDGE_SECONDS / FRAME_SECONDS);
  const sound: { startSeconds: number; endSeconds: number }[] = [];
  let start = -1;
  let last = -1;
  const close = () => {
    if (start !== -1) {
      sound.push({
        startSeconds: clipStartSeconds + start * FRAME_SECONDS,
        endSeconds: clipStartSeconds + (last + 1) * FRAME_SECONDS,
      });
    }
    start = -1;
  };
  for (let f = 0; f < levels.length; f++) {
    if (levels[f] < bar) continue;
    if (start !== -1 && f - last > bridge) close();
    if (start === -1) start = f;
    last = f;
  }
  close();
  return { sound, voiceDb };
}

/** The 95th-percentile frame level inside a candidate: its loudest, bar a click. */
function loudestIn(levels: Float32Array, clipStartSeconds: number, c: BreakCandidate): number {
  const a = Math.max(0, Math.floor((c.startSeconds - clipStartSeconds) / FRAME_SECONDS));
  const b = Math.min(levels.length, Math.ceil((c.endSeconds - clipStartSeconds) / FRAME_SECONDS));
  const inside = Array.from(levels.subarray(a, b)).sort((x, y) => x - y);
  return inside.length ? inside[Math.floor(inside.length * 0.95)] : -100;
}

const rounded = (b: ConfirmedBreak): ConfirmedBreak => ({
  ...b,
  startSeconds: Math.round(b.startSeconds * 100) / 100,
  endSeconds: Math.round(b.endSeconds * 100) / 100,
});

/** A 44-byte header for 16-bit mono PCM at SAMPLE_RATE. */
function wavHeader(dataBytes: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(SAMPLE_RATE, 24);
  h.writeUInt32LE(BYTES_PER_SECOND, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(dataBytes, 40);
  return h;
}
