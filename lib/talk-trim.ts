/**
 * Trimming the talk off the front and back of an ordinary recitation upload.
 *
 * A link pasted from YouTube or TikTok is rarely just the recitation: it opens
 * with a greeting and a request to subscribe, and closes with another one. That
 * padding is not Qur'an, so it should not be in the library — but nothing in
 * this codebase could find it before this file.
 *
 * **`findSections` cannot do this job, and no amount of tuning makes it.**
 * Measured on a real Ash-Shu'ara recitation with 47s of talk in front and 27s
 * behind (15% of the file): it returned a single section covering 0:00 to the
 * end, at confidence 0.683 against a control of 0.716 on the same audio with no
 * talk at all. Sections tile the recording by construction — `smooth` carries
 * the nearest matched verdict into unmatched gaps in both directions, the first
 * section is forced to start at 0, and the last one is open-ended. The
 * segmenter answers "where does one surah become the next", which is a
 * different question from "is this Qur'an", and the padding sits at exactly the
 * two places it has no seam to find.
 *
 * So this reads the transcript line by line instead, the way
 * `findFatihahRecitations` does and for the same reason: a run of lines is
 * evidence where a single line is not, and reading lines directly has no
 * minimum-section floor to fall under.
 *
 * **It is scored against the surah being recited, never against the corpus as a
 * whole**, and that is the load-bearing decision here rather than a detail.
 * Islamic speech is built out of Qur'anic word pairs — on the same recording
 * "السلام عليكم ورحمة الله وبركاته" scored 1.000 against the corpus, "أهلا
 * وسهلا بكم في هذه القناة المباركة" 0.833, and "ونلقاكم في تلاوة أخرى قريبا إن
 * شاء الله تعالى" 0.375. Swept end to end, the whole-corpus score has no
 * threshold that separates the two groups: at 0.25 it keeps 8 of 13 talk lines,
 * and by the time it drops to 6 it is cutting 6 real recitation lines with them.
 * Against the known surah the same lines average 0.044 while the recitation
 * averages 0.562. The consequence is that trimming can only run *after* the
 * surah is identified — it is a second pass over the same transcript, not
 * something the recitation gate could have done at the door.
 */
import { arabicWords } from "@/lib/arabic";
import type { TranscriptSegment } from "@/lib/detect-audio";
import { surahCoverage, type SurahSection } from "@/lib/detect-boundaries";
import { FATIHAH_SURAH_NUMBER } from "@/lib/surahs";

/**
 * How much of a transcript line must be the filed surah to count towards a run.
 *
 * Swept over the recording described above, 13 known talk lines against 46
 * known recitation lines, by how much of each line the surah explains:
 *
 *   bar    talk kept   recitation cut
 *   0.05     3/13          6/46
 *   0.15     2/13          6/46
 *   0.25     0/13          6/46
 *   0.30     0/13         10/46
 *   0.40     0/13         11/46
 *
 * 0.25 is where the last talk line falls out and the recitation has not yet
 * started to. Raising it past there only costs real lines. The six recitation
 * lines under the bar at 0.25 are isolated interior dropouts — whisper losing a
 * stretch of mujawwad — which is what the gap tolerance below exists to step
 * over, so they never break a run in half.
 *
 * That sweep used synthesized speech, which is cleaner than any real intro.
 * Re-checked since against a 13-minute Isha prayer recorded in a masjid — PA
 * system, room reverb, a transcript mangled enough that the iqamah came back as
 * "حيار الفماء" — where the bar held unchanged: it cut 54s of iqamah off the
 * front and 249s of takbir, sujood dhikr and the closing salam off the back,
 * 303s of 781, and took **no recitation with it**. As-Saffat 182 closes at 8:32
 * scoring 1.000 and the tail cut begins at 8:54.
 */
const RECITATION_LINE_COVERAGE = 0.25;

/**
 * How long a stretch of unmatched lines a run may step over.
 *
 * Whisper destroys melodic recitation in stretches rather than one line at a
 * time, so a run has to survive a few bad lines in a row or every recitation
 * comes back as a dozen fragments and the first of them decides where the trim
 * lands. The same tolerance `findFatihahRecitations` uses, for the same reason.
 *
 * It is also what bounds the damage: a run cannot leap over a genuine minute of
 * talk in the middle of a recording and swallow it, because 20 seconds is far
 * shorter than any real interruption.
 */
const RUN_GAP_SECONDS = 20;

/**
 * Shortest a run may be and still be taken as recitation rather than a quote.
 *
 * A single line can score 1.000 against a surah by coincidence — the corpus
 * repeats itself, which is the whole subject of `reattributeInterludes` — and a
 * caption reading an ayah aloud before the recitation starts is a real thing
 * that happens. A recitation, though, cannot be over in fifteen seconds. Same
 * argument as MIN_FATIHAH_RUN_SECONDS, and the same shape of bound.
 */
const MIN_RUN_SECONDS = 15;

/**
 * How far past each end of the recitation a cut is held back, in seconds.
 *
 * This is `RUN_GAP_SECONDS` again rather than a second tuned number, and the
 * reason is structural: a dropout *inside* the recitation is bridged because a
 * matching run sits on both sides of it, but a dropout at the very start or the
 * very end has no run on its far side to bridge to, so it can only be handled
 * as padding. The head and tail are also exactly where transcription is worst —
 * the reciter is coming out of or going into silence, which is the same
 * observation START_SNAP_AYAH is built on.
 *
 * Measured on the recording this file was built against, cutting on the run
 * boundary itself took 11.4s off the front of the recitation and 14.1s off the
 * back, and cut 8.5s off a control recording that had no talk in it at all. The
 * three tail lines it lost scored 0.000 against the surah and are real
 * recitation — whisper losing the last of a phrase. Holding the cut back by the
 * dropout tolerance leaves ~9s of talk in at the front and ~6s at the back and
 * takes nothing off the control, which is the direction this codebase
 * consistently chooses: leaving padding in is an annoyance, deleting recitation
 * is not.
 *
 * On the real masjid recording it behaves the same way: 22 seconds of takbir
 * survive between the last ayah and the tail cut. That is the hold-back doing
 * exactly its job, and it is the shape to preserve if this is ever retuned.
 */
const EDGE_DROPOUT_SECONDS = RUN_GAP_SECONDS;

/**
 * Shortest trim worth making.
 *
 * Under this, the "talk" is boundary drift between a transcript timestamp and
 * the audio, and cutting on it costs a syllable without removing anything.
 */
const MIN_TRIM_SECONDS = 2;

/**
 * Every stretch that reads as `surahNumber`, found line by line.
 *
 * Deliberately not derived from `findSections` — see the note at the top of
 * this file for what that measured.
 */
export function findRecitationRuns(
  segments: TranscriptSegment[],
  surahNumber: number,
): { startSeconds: number; endSeconds: number }[] {
  const runs: { startSeconds: number; endSeconds: number }[] = [];

  for (const segment of segments) {
    const words = arabicWords(segment.text);
    if (words.length === 0) continue;
    if (surahCoverage(words, surahNumber) < RECITATION_LINE_COVERAGE) continue;

    const last = runs[runs.length - 1];
    if (last && segment.startSeconds - last.endSeconds <= RUN_GAP_SECONDS) {
      last.endSeconds = segment.endSeconds;
      continue;
    }

    runs.push({ startSeconds: segment.startSeconds, endSeconds: segment.endSeconds });
  }

  return runs.filter((r) => r.endSeconds - r.startSeconds >= MIN_RUN_SECONDS);
}

export type TalkTrim = {
  /** What to take out, as offsets in the untouched recording. */
  excludeRanges: { startSeconds: number; endSeconds: number }[];
  /** Where the recitation was found to run, for the form to show. */
  recitation: { startSeconds: number; endSeconds: number } | null;
  /** Why nothing is being cut, when nothing is. Null when a trim was planned. */
  declinedReason: string | null;
  /** The surah the lines were scored against, for `guardTalkCuts`. */
  surahNumber: number | null;
};

const DECLINE = (declinedReason: string): TalkTrim => ({
  excludeRanges: [],
  recitation: null,
  declinedReason,
  surahNumber: null,
});

/**
 * What to cut off the front and back of a recording to leave the recitation.
 *
 * **Head and tail only.** Everything between the first run and the last is
 * kept, whatever the transcript made of it. That asymmetry is the safety
 * argument, not a simplification: a gap at the head or the tail is bounded by
 * one run on one side only, so a sustained stretch of lines scoring near zero
 * there is padding. A gap in the *middle* is bounded by recitation on both
 * sides, which is precisely the shape of a badly-transcribed passage — and
 * cutting one would be the failure this codebase keeps measuring, where two
 * stretches of Al-Baqarah came back labelled "Sad" and "Al-Hijr" and a rule
 * keyed on their scores would have deleted 195 seconds of the recitation.
 * Leaving talk in the middle is an annoyance; deleting recitation is not.
 *
 * Returns nothing to cut when no run clears the bar, which is the honest answer
 * for a transcript too poor to place — the caller keeps the whole recording
 * rather than guessing at a boundary inside it.
 */
export function planTalkTrim({
  segments,
  sections,
  durationSeconds,
}: {
  segments: TranscriptSegment[];
  /**
   * What `findSections` made of the recording. Required, and not merely a
   * surah number, because the *count* is the safety check — see below.
   */
  sections: SurahSection[];
  durationSeconds: number;
}): TalkTrim {
  // Al-Fatihah opens every rakah rather than being a subject of the recording,
  // so it never counts towards "how many surahs is this".
  const recited = [
    ...new Set(
      sections
        .filter((s) => s.surahNumber > 0 && s.surahNumber !== FATIHAH_SURAH_NUMBER)
        .map((s) => s.surahNumber),
    ),
  ];

  if (recited.length === 0) return DECLINE("no surah identified");

  // **Single-surah recordings only, and this guard is the whole reason the
  // function takes sections.** Lines are scored against one surah, so on a
  // recording holding several every *other* surah scores as talk — and because
  // the rule below cuts everything before the first run and after the last,
  // those surahs are not merely mislabelled, they are deleted. Measured on a
  // 43-minute Tahajjud recording of Az-Zumar, Al-A'la and Al-Kafirun: scored
  // against Al-Kafirun, which is recited last, the plan came back proposing to
  // cut 2534 of its 2606 seconds — the entire recording bar the Witr.
  //
  // A multi-surah recording is `splitRecording`'s job, and the two are exactly
  // complementary: it declines with "only one surah found — nothing to split"
  // precisely where this one takes over.
  if (recited.length > 1) {
    return DECLINE(`${recited.length} surahs found — splitting is the job here`);
  }

  const surahNumber = recited[0];
  const runs = findRecitationRuns(segments, surahNumber);
  if (runs.length === 0) return DECLINE("no run of the surah found to anchor on");

  const first = runs[0];
  const last = runs[runs.length - 1];

  const startsAt = Math.max(0, first.startSeconds - EDGE_DROPOUT_SECONDS);
  const endsAt = Math.min(durationSeconds, last.endSeconds + EDGE_DROPOUT_SECONDS);

  const excludeRanges: { startSeconds: number; endSeconds: number }[] = [];
  if (startsAt >= MIN_TRIM_SECONDS) {
    excludeRanges.push({ startSeconds: 0, endSeconds: startsAt });
  }
  if (durationSeconds - endsAt >= MIN_TRIM_SECONDS) {
    excludeRanges.push({ startSeconds: endsAt, endSeconds: durationSeconds });
  }

  return {
    excludeRanges,
    recitation: { startSeconds: startsAt, endSeconds: endsAt },
    declinedReason: null,
    surahNumber,
  };
}
