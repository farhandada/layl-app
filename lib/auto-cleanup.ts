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
import { findFatihahRecitations, rakahFatihahs } from "@/lib/detect-boundaries";
import { measureWords, measuredWordsAvailable } from "@/lib/measured-words";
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
): Promise<{ startSeconds: number; endSeconds: number }[]> {
  if (!measuredWordsAvailable()) return [];
  if (titledSurah === FATIHAH_SURAH_NUMBER) return [];
  // Whisper names the recording; the measured words only say when.
  if (detectFromTranscript(transcript)?.surahNumber === FATIHAH_SURAH_NUMBER) return [];
  // No Fatihah in what whisper heard means nothing to measure for.
  if (findFatihahRecitations(transcript).length === 0) return [];

  const measured = await withAudioFile(raw, (audioPath) => measureWords(audioPath, durationSeconds));
  if (!measured) return [];

  // Only a rakah's: two or more, or one with the surah either side of it.
  const cuts = rakahFatihahs(
    findFatihahRecitations(measured),
    measured.flatMap((l) => l.words ?? []),
  );
  const total = cuts.reduce((n, r) => n + (r.endSeconds - r.startSeconds), 0);
  if (total > durationSeconds * MAX_AUTOMATIC_CUT_FRACTION) return [];
  return cuts;
}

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
