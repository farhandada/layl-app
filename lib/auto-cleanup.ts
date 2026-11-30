/**
 * What an import takes out of a recording without being asked.
 *
 * Shared by the link importer and the file uploader so the two cannot drift:
 * a Taraweeh recording is the same recording whether it arrived as a YouTube
 * link or off somebody's phone.
 *
 * Node runtime only.
 */
import {
  detectFromTranscript,
  withAudioFile,
  type TranscriptSegment,
} from "@/lib/detect-audio";
import { findFatihahRecitations, rakahFatihahs, snapToFatihahs } from "@/lib/detect-boundaries";
import { measureWords, measuredWordsAvailable } from "@/lib/measured-words";
import { loudnessEnvelope } from "@/lib/audio-onset";
import { cutsThatKeepAyatWhole, surahHeardIn } from "@/lib/cut-gate";
import { wordsForCheckFromLines } from "@/lib/cut-check";
import { rukuhCuts } from "@/lib/rukuh-cuts";
import { guardTalkCuts, widenToMeasured, type GuardWord } from "@/lib/talk-trim-guard";
import { ayahCount, rangeThatFits } from "@/lib/surahs";
import { FATIHAH_SURAH_NUMBER } from "@/lib/surahs";

/**
 * Every Al-Fatihah in the recording, as ranges that are safe to cut unasked —
 * or none, wherever that cannot be promised.
 *
 * A Taraweeh recording filed under a surah is that surah in pieces with an
 * Al-Fatihah in front of each, and until Nov 2026 taking them out was a box
 * to tick on the Add form or a sheet in the editor. The reason it was only
 * ever offered was sound: its times were whisper's, and whisper's times on
 * the six-rakah recording would have taken 5.7 seconds off the end of
 * Al-Baqarah 10 while leaving up to 22 seconds of a Fatihah in.
 *
 * So this happens only where the times are *measured* (`measureWords`, which
 * needs the forced-alignment Python and so runs on the worker at home, never
 * on the e2-micro). There the same recording comes out with all six gone, no
 * Fatihah word left in it and not one word of Al-Baqarah fewer — re-measured
 * after the cut: 150 Fatihah words before and 0 after, 711 of the surah
 * before and 717 after. Without measured times this returns nothing and the
 * form and the editor go on offering what they always did.
 *
 * Not on a recording that *is* Al-Fatihah, and not when the cuts would be
 * most of it: both mean this is something other than a surah with openings
 * in it, and a person should look.
 */
export async function measuredFatihahCuts(
  raw: Buffer,
  transcript: TranscriptSegment[],
  durationSeconds: number,
  titledSurah: number | null | undefined,
  /**
   * The talk trim's own cuts, returned only as far as measured words allow
   * (`guardTalkCuts`): any edge that lands inside a measured Fatihah moved out
   * to it, then held back off the surah and whatever leads into it.
   */
  talkCuts: Range[] = [],
  /** The surah the talk trim scored against; with none, no talk cut. */
  talkSurah: number | null = null,
): Promise<{ cuts: Range[]; talkCuts: Range[]; words: GuardWord[] | null }> {
  // **No measured words, no talk cut.** Whisper's times alone cut the Basmala
  // and the "نٓ" off an Al-Qalam (Nov 23 2026); see lib/talk-trim-guard.ts.
  const wantTalk = talkCuts.length > 0 && talkSurah !== null;
  const nothing = { cuts: [], talkCuts: [], words: null };
  if (!measuredWordsAvailable()) return nothing;
  const wantFatihahs =
    titledSurah !== FATIHAH_SURAH_NUMBER && findFatihahRecitations(transcript).length > 0;
  // Measured even with nothing to cut: the words also widen a range whisper
  // cut short (`rangeFromMeasured`), which is the commonest wrong label.

  const measuredBoth = await withAudioFile(raw, async (audioPath) => {
    const lines = await measureWords(audioPath, durationSeconds);
    // The loudness holds both kinds of cut to a real pause: a talk cut's edge
    // (`guardTalkCuts`) and a Fatihah's (`findFatihahRecitations`, where the
    // CTC model fused the surah's last word into the Basmala).
    const env = (wantTalk || wantFatihahs) && lines ? await loudnessEnvelope(audioPath).catch(() => null) : null;
    return lines ? { lines, env } : null;
  });
  if (!measuredBoth) return nothing;
  const { lines: measured, env } = measuredBoth;
  const words: GuardWord[] = measured
    .flatMap((l) => l.words ?? [])
    .map((w) => ({ text: w.text, startSeconds: w.startSeconds, endSeconds: w.endSeconds ?? w.startSeconds }));

  const found = findFatihahRecitations(measured, env);
  const guardedTalk =
    wantTalk && env
      ? guardTalkCuts({
          cuts: snapToFatihahs(talkCuts, found),
          words,
          env,
          surahNumber: talkSurah!,
          durationSeconds,
        })
      : [];

  if (!wantFatihahs) return { cuts: [], talkCuts: guardedTalk, words };
  // Without the sound an edge can't be held to a pause, so nothing is cut unasked.
  if (!env) return { cuts: [], talkCuts: guardedTalk, words };
  // Whisper names the recording; the measured words only say when. A recording
  // it calls Al-Fatihah is not cut here.
  if (detectFromTranscript(transcript)?.surahNumber === FATIHAH_SURAH_NUMBER) {
    return { cuts: [], talkCuts: guardedTalk, words };
  }

  // Only a rakah's: two or more, or one with the surah either side of it.
  const planned = rakahFatihahs(found, words);
  const total = planned.reduce((n, r) => n + (r.endSeconds - r.startSeconds), 0);
  if (total > durationSeconds * MAX_AUTOMATIC_CUT_FRACTION) return { cuts: [], talkCuts: guardedTalk, words };
  // And only those that leave every ayah whole (lib/cut-gate.ts): whatever
  // rule placed an edge, a cut that takes recitation or cuts a sound in half
  // where the words don't line up is left for a person, Fatihah and all.
  // Each rakah's rukuh and sujood go with its Fatihah, and the salam after
  // the last (lib/rukuh-cuts.ts) — only where the surah is known, since the
  // break is read off where its words stop.
  const surah = titledSurah ?? detectFromTranscript(transcript)?.surahNumber ?? null;
  const gated = await withAudioFile(raw, async (audioPath) => {
    const withRukuh = surah
      ? await rukuhCuts({
          fatihahs: planned,
          words: wordsForCheckFromLines(measured),
          env,
          surah,
          durationSeconds,
          hearsSurah: (from, to) => surahHeardIn(audioPath, from, to, surah),
        })
      : { cuts: planned, fatihahOf: planned, flagged: [] };
    for (const f of withRukuh.flagged) console.warn(`auto-cleanup: rukuh left in at ${f}`);
    const first = await cutsThatKeepAyatWhole(audioPath, withRukuh.cuts, measured, env, surah, durationSeconds);
    // A refused rukuh cut falls back to its Fatihah alone, asked again: Ahmed
    // Ali's 5:95 break was refused whole, which left that rakah's Fatihah in
    // as well as the rukuh the rules had misjudged.
    const retry = first.refused
      .map((r) => withRukuh.fatihahOf[withRukuh.cuts.indexOf(r.cut)])
      .filter((f): f is { startSeconds: number; endSeconds: number } => !!f && !first.cuts.includes(f));
    if (!retry.length) return first;
    const second = await cutsThatKeepAyatWhole(audioPath, retry, measured, env, surah, durationSeconds);
    return {
      cuts: [...first.cuts, ...second.cuts].sort((a, b) => a.startSeconds - b.startSeconds),
      refused: [...first.refused.filter((r) => !second.cuts.some((c) => c.endSeconds === r.cut.endSeconds)), ...second.refused],
    };
  });
  for (const r of gated.refused) {
    console.warn(`auto-cleanup: not cutting ${r.cut.startSeconds.toFixed(2)}-${r.cut.endSeconds.toFixed(2)}: ${r.why}`);
  }
  return { cuts: gated.cuts, talkCuts: guardedTalk, words };
}

type Range = { startSeconds: number; endSeconds: number };

/** More than this cut unasked and the recording is not what it was taken for. */
const MAX_AUTOMATIC_CUT_FRACTION = 0.5;

/** Overlapping or touching ranges folded together, in order. */
export function mergeRanges(
  ranges: { startSeconds: number; endSeconds: number }[],
): { startSeconds: number; endSeconds: number }[] {
  const out: { startSeconds: number; endSeconds: number }[] = [];
  for (const r of [...ranges].sort((a, b) => a.startSeconds - b.startSeconds)) {
    const last = out[out.length - 1];
    if (last && r.startSeconds <= last.endSeconds) {
      last.endSeconds = Math.max(last.endSeconds, r.endSeconds);
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/**
 * A stored range, widened to what the measured words heard of the surah in
 * the audio that's kept — see `widenToMeasured`. Unchanged without measured
 * words, without a surah, or for a range somebody typed.
 */
export function rangeFromMeasured(
  surah: number | null | undefined,
  range: { ayahStart: number | null; ayahEnd: number | null },
  words: GuardWord[] | null,
  removed: Range[],
): { ayahStart: number | null; ayahEnd: number | null } {
  const count = ayahCount(surah);
  if (!surah || !count || !words?.length) return range;
  const kept = words.filter((w) => !removed.some((r) => w.startSeconds >= r.startSeconds && w.endSeconds <= r.endSeconds));
  const widened = widenToMeasured({ ...range, ayahCount: count, words: kept, surahNumber: surah });
  return rangeThatFits(surah, widened.ayahStart, widened.ayahEnd);
}
