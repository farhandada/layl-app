/**
 * Puts a time on every ayah of a recitation, so the app can follow along.
 *
 * This is *forced alignment*, not detection, and the difference is the whole
 * reason it can be trusted. Detection asks "which passage is this?" of open
 * text and can answer with the wrong surah — CLAUDE.md records a Baqarah
 * stretch confidently returned as "Sad 74", because the Qur'an tells the same
 * narratives in several surahs in nearly the same words. Alignment never asks
 * that question. The surah is given, the ayat are in a fixed order, and
 * recitation moves forwards through them, so the only question left is *how far
 * in* the reciter has got. A monotonic cursor makes the entire class of
 * cross-surah confusion unrepresentable.
 *
 * What it cannot do is invent times for audio that isn't the surah. A Taraweeh
 * recording is a rakah at a time — Fatihah, part of the surah, rukuh and sujood
 * dhikr, Fatihah again — and none of the padding is in the surah's own words.
 * Those stretches match nothing and are left unmatched, which is correct: a
 * highlight sitting on the wrong ayah is this feature's version of a wrong
 * label, and blank beats a confident guess here as everywhere else.
 *
 * Ask `transcribeWithTimestamps` for `{ fine: true }`. Its default lines run to
 * whisper's full thirty-second decode window, which is four ayat sharing one
 * timestamp; the fine ones land around ten seconds.
 *
 * Prove any change with `pnpm test:ayah-align`, which does not take the
 * aligner's own confidence for an answer — it cuts ten seconds out of the real
 * audio at each time the aligner reports and asks the corpus, independently,
 * which ayah that slice reads as.
 *
 * Node-side in practice — it needs the corpus, which is read from disk — but
 * pure otherwise: no child processes, no network.
 */
import { arabicWords, wordsMatch } from "@/lib/arabic";
import {
  BASMALA_WORDS,
  hasPrependedBasmala,
  loadBySurah,
} from "@/lib/quran-corpus";
import type { TranscriptSegment } from "@/lib/detect-audio";

/** When an ayah is recited, in offsets into the **original** recording. */
export type AyahTiming = {
  ayah: number;
  startSeconds: number;
  endSeconds: number;
  /**
   * 0–1. 1 means transcript words were actually matched inside this ayah;
   * below that the span was interpolated between two matched neighbours, and
   * the value says how far it was carried. The UI may want to highlight an
   * interpolated ayah differently, or not at all.
   */
  confidence: number;
};

export type Alignment = {
  surahNumber: number;
  timings: AyahTiming[];
  /** First and last ayah the recording was actually found to recite. */
  firstAyah: number;
  lastAyah: number;
  /**
   * Fraction of the ayat **between firstAyah and lastAyah** that got a time
   * from a real match, rather than being interpolated.
   *
   * Measured over the span found, not over the range the track claims, and the
   * distinction is not academic. The Ash-Shu'ara recording in the library is
   * filed as 1-217 and stops after ayah 104 — its closing words are 26:104,
   * verified by transcribing the last ten seconds on its own. Scored against
   * the claim it looks like a half-failed alignment at 0.479; scored against
   * what it actually recites it is 104 ayat out of 104. Coverage has to answer
   * "is this timeline trustworthy", and folding a wrong label into it makes it
   * answer something else.
   */
  coverage: number;
};

/**
 * Transcript words a line must have before it is allowed to move the cursor.
 *
 * Whisper emits one- and two-word lines constantly on melisma and on the
 * breath between ayat. They carry no positional information — "الله" appears
 * in a quarter of the corpus — so letting one advance the cursor is how a
 * cursor ends up somewhere it was never taken.
 */
const MIN_LINE_WORDS = 3;

/**
 * Fraction of a line's words that must land inside the candidate stretch.
 *
 * Deliberately below half. Whisper's transcript of mujawwad is lossy in a
 * specific way — it drops the held syllables and mangles short function words,
 * while getting the distinctive content words right — so a line that is
 * unmistakably ayah 47 routinely matches only five of its eleven words. The
 * protection against a coincidental match at this bar is not the bar itself
 * but the search window below: five matching words in the *right place*, a few
 * ayat ahead of where the reciter already was, is not a coincidence.
 */
const MIN_LINE_SCORE = 0.4;

/**
 * How far ahead of the cursor a line may be found, in corpus words.
 *
 * Was 900, which is about forty ayat of Al-Baqarah, and that was far too
 * generous. Al-Baqarah reuses its own phrasing relentlessly — "ولهم عذاب
 * أليم", "وما كانوا مهتدين", "وأنتم تعلمون" — so over a window that wide a
 * line reliably finds *somewhere* it reads slightly better than where the
 * reciter actually is. Measured on the 27-minute Taraweeh recording, the
 * cursor left the road early and the aligner reported ayat 76, 100, 132 and
 * 144 at times when probing the audio said 14, 18, 22 and 26.
 *
 * The reciter does not skip forty ayat. What happens between rakahs is dhikr
 * and another Fatihah — neither of which is in this surah, so neither moves
 * the cursor at all — and then the recitation resumes at the *next* ayah. Ten
 * lines' worth of slack is more than that ever needs, and it leaves nowhere
 * for a coincidence to hide.
 */
const FORWARD_WINDOW_WORDS = 250;

/**
 * How far *behind* the cursor a line may be found.
 *
 * Small but not zero. Recitation does go backwards: a reciter repeats an ayah,
 * and Taraweeh restarts the passage after an interruption. A strictly forward
 * cursor turns one repeat into a permanent skip, because every line of the
 * repeated ayah then fails to match and the cursor sits until the recitation
 * catches back up to it.
 */
const BACK_WINDOW_WORDS = 120;

/** Transcript words used as anchors when seeding candidate positions. */
const ANCHOR_WORDS = 6;

/**
 * How much better a position further from the cursor must read before it is
 * preferred to a nearer one that already clears the bar.
 *
 * The default answer to "where is the reciter" is "a little past where they
 * were", and that prior is strong: recitation is sequential and continuous.
 * So candidates are considered nearest-first and a nearer one is only
 * displaced by a further one that is *clearly* better, not marginally. Without
 * this the aligner picks the arithmetic maximum, which on a surah that quotes
 * itself is a coin toss between the right place and a phrase that recurs.
 */
const JUMP_MARGIN = 0.25;

/** How much further a candidate ahead of the cursor counts as being — see bestPosition. */
const AHEAD_DISTANCE_WEIGHT = 1.5;

/** Seeds this close together are one position, so no margin between them — see bestPosition. */
const SAME_PLACE_WORDS = 3;

/**
 * How far ahead of the cursor a line may land on three words alone.
 *
 * A jump back needs REPEAT_MIN_PAIRS matched words to start a pass; a jump
 * forward needed only the three in a row every line needs, and forward has
 * no way back — the cursor moves to wherever the line landed, and the look
 * behind is shorter than the jump. On Ahmad Al-Ajmy's Maryam (Nov 2026)
 * whisper heard the end of ayah 73 as "للذين امنوا يعملون": two words in a
 * row there, three against ayah 96's "الذين آمنوا وعملوا". The cursor went to
 * 96, ayat 74-86 were never matched, and when the recitation surfaced at 79
 * it read as the reciter going back — so the highlight ran up to eight ayat
 * ahead of him for a minute and a half. Past this many words, a short line
 * is more likely a coincidence than the reciter having moved on, and the
 * next line, which usually carries more words, settles it.
 */
const FAR_AHEAD_WORDS = 40;

/**
 * Longest gap that may be filled by interpolating between two matched ayat.
 *
 * A short unmatched run inside continuous recitation is whisper losing a few
 * lines, and straight-lining across it is accurate to a second or two — far
 * better than a highlight that blinks out mid-surah. A long one is something
 * else entirely, almost always dhikr or a pause, and interpolating across it
 * would march the highlight through ayat nobody is reciting. So the long ones
 * are left without a time and the view simply holds.
 */
const MAX_INTERPOLATED_GAP_SECONDS = 90;

/**
 * Seconds per skipped ayah, above which a gap is not recitation.
 *
 * The absolute cap above is not enough on its own, because it can't tell four
 * ayat whisper lost in forty seconds of continuous recitation from one ayah
 * either side of a minute of rukuh. Pace can: ten seconds an ayah is somebody
 * reciting, sixty is somebody doing something else. Both bounds have to pass.
 */
const MAX_SECONDS_PER_SKIPPED_AYAH = 20;

/**
 * How long an ayah's highlight may outlive the last word heard of it.
 *
 * Two jobs at once. Between consecutive ayat it bridges the second or two
 * between whisper's last matched word and the next ayah starting, so the
 * highlight doesn't blink off between every ayah. At the end of a rakah it is
 * the *limit* on that generosity, and that is the important half.
 *
 * This used to be unbounded: an ayah's end was simply set to wherever the next
 * matched ayah started, however far away that was. On the six-rakah Taraweeh
 * recording that meant ayah 10 was highlighted for 90 seconds, ayah 27 for
 * 96.5 and ayah 16 for 80.7 — because what follows each of those is a whole
 * Al-Fatihah, which belongs to no ayah of Al-Baqarah and so left no mark
 * between them. The view sat there asserting that ayah 10 was still being
 * recited while the reciter was several ayat into another surah. Highlighting
 * nothing is the honest answer during dhikr, and the one this file is supposed
 * to give.
 */
const MAX_HOLD_SECONDS = 5;

/**
 * Below this the alignment isn't worth showing at all.
 *
 * Well under what a working alignment actually scores, because the number it
 * has to separate is not "good" from "excellent" but "followed the recitation"
 * from "lost it". Measured with `pnpm test:ayah-align` on the two recordings
 * in the library that are held locally:
 *
 *                                          matched   coverage   probes on target
 *   Ash-Shu'ara 1-104, single surah        104/104      1.000    6/6 (5 exact)
 *   Al-Baqarah 1-53, six-rakah Taraweeh      53/53      1.000    7/8 (7 exact)
 *
 * A broken alignment does not land near this bar, it lands nowhere near it:
 * the same Taraweeh recording scored 0.067 while the cursor was running away
 * forward, before JUMP_MARGIN and MIN_ANCHOR_RUN existed.
 */
export const MIN_ALIGNMENT_COVERAGE = 0.5;

/**
 * Letters a second inside which an ayah (or the Basmala) measured by forced
 * alignment is believed at all. Measured Dec 16 2026 on Ahmad's four TikToks:
 * every ayah between 2.0 and 8.1 letters a second, medians 3.1-5.2. The
 * absent Basmala forced into Ash-Shu'ara's opening measured 20 letters in
 * 1.22s, 16.4 a second, which a 4x band round a 4.5 median would let through.
 */
const BELIEVABLE_PACE = { min: 1, max: 12 };

/**
 * Whether text forced alignment placed was measured at a pace it could have
 * been said at: inside BELIEVABLE_PACE always, and within `ratio` of the
 * recording's own median where there is one (under five timed ayat there
 * isn't, and the absolute band alone decides). Forced alignment must place
 * every line it is given, so text that wasn't there still comes back timed;
 * this is how alignTrack tells.
 */
export function measuredPaceFits(
  letters: number,
  seconds: number,
  median: number | null,
  ratio: number,
): boolean {
  if (!(seconds > 0) || !(letters > 0)) return false;
  const pace = letters / seconds;
  if (pace < BELIEVABLE_PACE.min || pace > BELIEVABLE_PACE.max) return false;
  return !median || (pace <= median * ratio && pace >= median / ratio);
}

/**
 * How far an ayah's start may be moved to land on a real pause.
 *
 * The estimate comes from whisper's per-token times, which are a by-product of
 * decoding rather than a measurement of the audio, and on held mujawwad notes
 * they drift — measured on Ash-Shu'ara, most sampled ayat landed on the word
 * but several were two words early, which at that pace is seconds. A reciter
 * pauses between ayat, and that pause is in the waveform whether or not the
 * decoder noticed it, so where there is one near the estimate it is the better
 * answer.
 *
 * A second and a half: wide enough to cover the observed drift, narrow enough
 * that the nearest pause is still the *right* pause. Where no pause is found —
 * ayat run together constantly in continuous recitation — the estimate stands
 * rather than being forced onto something that isn't there.
 */
const SNAP_WINDOW_SECONDS = 1.5;

/**
 * Replaces the times of every line forced alignment measured.
 *
 * **Starts** are taken as they come. **Ends** were derived until Nov 2026 —
 * an ayah simply ran to the next one's start, capped at thirty seconds — which
 * is right between two ayat recited back to back and wrong everywhere else:
 * the last ayah before a rukuh stayed lit for half a minute of dhikr, and the
 * last ayah of a recording ended wherever whisper had happened to leave it.
 *
 * An end is now measured, in two steps, because neither measurement is enough
 * alone. CTC says where the ayah's last *character* is, which on a held final
 * note is seconds before the sound stops; the silence scan says where sound
 * stops but not whose it was. So the end is the first pause at or after the
 * last character — and only if one arrives within MAX_HOLD_SECONDS, since a
 * pause further off than that belongs to whatever came next.
 *
 * Two ayat with nothing but a breath between them are still joined, the
 * earlier one running to the later one's start, for the reason MAX_HOLD_SECONDS
 * gives: a highlight that blinks off between every ayah is harder to follow
 * than one that hands over. The measured end is what decides which case this
 * is — it used to be decided by a flat thirty seconds.
 *
 * Lines forced alignment didn't place keep the times they had. It is a
 * refinement over a timeline that already works, so a gap in it costs
 * precision on those lines and nothing else.
 */
export function withMeasuredTimes(
  timings: AyahTiming[],
  measured: Map<number, { startSeconds: number; endSeconds: number | null }>,
  silences: { start: number; end: number | null }[] = [],
  /**
   * Measurements by position in `timings`, for a timeline that recites an
   * ayah more than once — keyed by ayah, the two would be one entry. Where
   * this has an entry it wins; elsewhere `measured` is read by ayah as ever.
   */
  byEntry?: ({ startSeconds: number; endSeconds: number | null } | undefined)[],
  /**
   * Moves a measured start onto where its sound really begins, given the
   * last measured sound before it — `startAtOnset` in lib/audio-onset.ts,
   * passed in so this stays free of audio. CTC starts run late; see there.
   */
  moveStart?: (start: number, notBefore: number) => number,
): AyahTiming[] {
  const heardUntil = new Map<AyahTiming, number>();
  const placedSet = new Set<AyahTiming>();

  const out = timings
    .map((t, i) => {
      const m = byEntry?.[i] ?? (byEntry ? undefined : measured.get(t.ayah));
      if (m === undefined) return { ...t };
      const placed = { ...t, startSeconds: m.startSeconds, confidence: 1 };
      if (m.endSeconds !== null) heardUntil.set(placed, m.endSeconds);
      placedSet.add(placed);
      return placed;
    })
    .sort((a, b) => a.startSeconds - b.startSeconds || a.ayah - b.ayah);

  // Before ends are worked out, since a joined ayah ends where the next one
  // starts. The floor is the previous line's last measured sound, not its
  // displayed end — that is this start whenever the two join.
  if (moveStart) {
    let lastSound = 0;
    for (const t of out) {
      if (placedSet.has(t)) t.startSeconds = moveStart(t.startSeconds, lastSound);
      const heard = heardUntil.get(t);
      lastSound = Math.max(lastSound, heard ?? t.startSeconds);
    }
  }

  const pauses = silences.map((s) => s.start).sort((a, b) => a - b);

  /** Where sound stops after `at`: the next pause, if it is close enough to be this line's. */
  const restAfter = (at: number): number => {
    for (const p of pauses) {
      // A pause already under way at the last character is the end itself.
      if (p < at - PAUSE_SLACK_SECONDS) continue;
      return p <= at + MAX_HOLD_SECONDS ? Math.max(p, at) : at;
    }
    return at;
  };

  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1];
    const last = heardUntil.get(out[i]);

    if (last === undefined || last < out[i].startSeconds) {
      // Not measured: the bound this had before there was anything better.
      out[i].endSeconds = next
        ? Math.min(next.startSeconds, out[i].startSeconds + MAX_HOLD_SECONDS * 6)
        : Math.max(out[i].endSeconds, out[i].startSeconds + 1);
    } else if (next && next.startSeconds - last <= MAX_HOLD_SECONDS) {
      out[i].endSeconds = next.startSeconds;
    } else {
      const rest = restAfter(last);
      out[i].endSeconds = next ? Math.min(next.startSeconds, rest) : rest;
    }

    if (out[i].endSeconds < out[i].startSeconds) {
      out[i].endSeconds = out[i].startSeconds;
    }
  }

  return out;
}

/**
 * How far before the last character a pause may begin and still be the pause
 * that ends the line. The two clocks are different instruments — CTC frames
 * are 20ms and ffmpeg reports a silence from where the level first dropped,
 * which on a decaying note is a little ahead of where the character was scored.
 */
const PAUSE_SLACK_SECONDS = 0.3;

/**
 * Moves each ayah's start onto the moment speech actually resumes.
 *
 * `silences` are ffmpeg's, and it is their **end** that matters: that is the
 * instant the audio rises back over the noise floor, which is the reciter
 * starting the next ayah. The same measurement the splitter already uses to
 * avoid cutting mid-word.
 *
 * Only ever snaps to a pause that is already close to the estimate, and never
 * across another ayah — so a missing pause leaves the estimate alone and a
 * wrong one can't drag an ayah somewhere it never was.
 */
export function snapToPauses(
  timings: AyahTiming[],
  silences: { start: number; end: number | null }[],
): AyahTiming[] {
  const resumes = silences
    .map((s) => s.end)
    .filter((e): e is number => e !== null)
    .sort((a, b) => a - b);
  if (resumes.length === 0) return timings;

  const snapped = timings.map((t) => {
    let best: number | null = null;
    for (const at of resumes) {
      if (at < t.startSeconds - SNAP_WINDOW_SECONDS) continue;
      if (at > t.startSeconds + SNAP_WINDOW_SECONDS) break;
      if (best === null || Math.abs(at - t.startSeconds) < Math.abs(best - t.startSeconds)) {
        best = at;
      }
    }
    return { ...t, startSeconds: best ?? t.startSeconds };
  });

  // Starts moved independently, so the spans have to be closed up again. An
  // ayah that ran to the next one's start still should; one that stopped short
  // — a rakah break — still should.
  for (let i = 0; i < snapped.length; i++) {
    const wasContiguous =
      i + 1 < timings.length &&
      timings[i].endSeconds >= timings[i + 1].startSeconds - 0.001;

    if (wasContiguous) snapped[i].endSeconds = snapped[i + 1].startSeconds;
    if (snapped[i].endSeconds < snapped[i].startSeconds) {
      snapped[i].endSeconds = snapped[i].startSeconds;
    }
    if (i > 0 && snapped[i].startSeconds < snapped[i - 1].startSeconds) {
      snapped[i].startSeconds = snapped[i - 1].startSeconds;
    }
  }

  return snapped;
}

type CorpusWord = {
  word: string;
  ayah: number;
};

/**
 * The surah's words end to end, each remembering which ayah it came from.
 *
 * The **whole** surah, deliberately, even when the track claims a narrower
 * range. Clamping to the claim sounds like free safety and isn't: the claim
 * comes from title parsing or detection, both of which are wrong often enough
 * that the library has a "needs tagging" queue, and a range that stops short
 * truncates a perfectly good alignment at the point the label was wrong. The
 * protection against wandering is the monotonic cursor and its window, which
 * do not need the range to work. What the range is good for is the opposite
 * direction — comparing it against `firstAyah`/`lastAyah` afterwards to notice
 * the label disagrees with the audio.
 *
 * The Basmala the edition prepends to ayah 1 is left out entirely. It is not
 * part of the ayah outside Al-Fatihah, and including it did two things wrong
 * at once: ayah 1's timing began at the Basmala rather than at its own first
 * word, so tapping it played the formula; and those four words are also the
 * opening of every Al-Fatihah, so a Fatihah recited in front of the surah
 * could anchor onto ayah 1 by quoting nothing else.
 */
function corpusWords(surahNumber: number): CorpusWord[] {
  const ayat = loadBySurah().get(surahNumber);
  if (!ayat) return [];

  const dropBasmala = hasPrependedBasmala(surahNumber);

  const out: CorpusWord[] = [];
  for (const ayah of ayat) {
    const words =
      dropBasmala && ayah.ayah === 1 ? ayah.words.slice(BASMALA_WORDS) : ayah.words;
    for (const word of words) out.push({ word, ayah: ayah.ayah });
  }
  return out;
}

/** A transcript word with the moment it was said. */
type TimedWord = {
  word: string;
  seconds: number;
};

/**
 * The line's words with the moment each was said.
 *
 * Uses whisper's own per-token onsets when they're there — `{ fine: true }`
 * asks for them — and falls back to spreading the line's words evenly across
 * its span when they aren't.
 *
 * The fallback is what this used to do always, and it is the reason tapping an
 * ayah landed a second or two off what you tapped. Spreading evenly assumes a
 * constant speaking rate; mujawwad holds one syllable for as long as it takes
 * to say the next five, so the assumption is wrong in exactly the register
 * this app is for. Real onsets cost nothing extra — whisper has already
 * decoded them.
 */
function timedWords(segment: TranscriptSegment): TimedWord[] {
  if (segment.words && segment.words.length > 0) {
    const out: TimedWord[] = [];
    for (const w of segment.words) {
      // A token may normalise to more than one word, or to none at all.
      for (const word of arabicWords(w.text)) {
        out.push({ word, seconds: w.startSeconds });
      }
    }
    if (out.length > 0) return out;
  }

  const words = arabicWords(segment.text);
  if (words.length === 0) return [];

  const span = Math.max(0, segment.endSeconds - segment.startSeconds);
  return words.map((word, i) => ({
    word,
    seconds: segment.startSeconds + (span * i) / words.length,
  }));
}

/**
 * Longest contiguous run of matched words a line must contain before it is
 * believed at all, whatever its overall score.
 *
 * The same three words detect-ayah.ts settled on, for the same reason and
 * after the same mistake. A score that only counts *how many* of a line's
 * words appear in the stretch is a bag-of-words score, and Qur'anic Arabic is
 * built from a small enough vocabulary that any two passages share a third of
 * their words by chance. Measured: with no run requirement, the opening
 * Al-Fatihah of the Taraweeh recording scored over the bar against the first
 * ten ayat of Al-Baqarah — "الحمد", "لله", "رب", "يوم", "الدين" all occur
 * there, scattered — and shoved the cursor past ayat 2-10 before the reciter
 * had said a word of them. Those ayat then fell behind the cursor and were
 * lost from the timeline entirely.
 *
 * A run of three consecutive words is a quotation. Two is a collocation.
 */
const MIN_ANCHOR_RUN = 3;

/**
 * Words a line must match to start a new pass back over earlier ayat. Fine
 * lines run to about forty characters, five to eight words, so this asks for
 * most of a line, matched in place — not a phrase that recurs in the surah.
 */
const REPEAT_MIN_PAIRS = 4;

/** How far two lines may overlap and still be one after the other: whisper's clock. */
const LINE_OVERLAP_SECONDS = 1;

/**
 * Words a new pass must match *inside the ayat it went back over* before it
 * stands as a repeat. Counted there, not anywhere: a misheard line followed by
 * the recitation simply carrying on would otherwise be confirmed by the
 * carrying on. A pass that never gets there is folded back into the one
 * before, which is how every backward step was treated before passes existed.
 * Two lines' worth: a genuine repeat goes on for at least an ayah.
 */
const REPEAT_CONFIRM_WORDS = 8;

type LineMatch = {
  /** Index into the corpus stream where the line was found. */
  from: number;
  /** One past the last corpus word it reached. */
  to: number;
  score: number;
  /** Longest contiguous stretch of the line matched in place. */
  run: number;
  /**
   * Which transcript word landed on which corpus word.
   *
   * The whole point of carrying this out of the walk: an ayah's start is then
   * the moment a word of *it* was actually heard, rather than a position
   * interpolated along the line, which is what put taps a second or two out.
   */
  pairs: { corpus: number; line: number }[];
};

/**
 * Walks a line's words against the corpus from `start`, tolerating both kinds
 * of loss at once: words whisper dropped (skip forward in the corpus) and
 * words it invented or doubled (skip forward in the line).
 */
function walk(line: string[], corpus: CorpusWord[], start: number): LineMatch {
  let i = 0;
  let j = start;
  let matched = 0;
  let lastMatch = start;
  let run = 0;
  let bestRun = 0;
  const pairs: { corpus: number; line: number }[] = [];

  // Bounded so a line can't drag the cursor across half a surah looking for
  // its tail: whisper repeats itself on non-speech, and an unbounded walk
  // would let one looping line consume everything ahead of it.
  const limit = Math.min(corpus.length, start + line.length * 2 + 8);

  while (i < line.length && j < limit) {
    if (wordsMatch(line[i], corpus[j].word)) {
      matched++;
      run++;
      if (run > bestRun) bestRun = run;
      pairs.push({ corpus: j, line: i });
      i++;
      j++;
      lastMatch = j;
      continue;
    }
    run = 0;
    // A word whisper dropped: the corpus is one ahead of the line.
    if (j + 1 < limit && wordsMatch(line[i], corpus[j + 1].word)) {
      j++;
      continue;
    }
    // A word whisper added: the line is one ahead of the corpus.
    if (i + 1 < line.length && wordsMatch(line[i + 1], corpus[j].word)) {
      i++;
      continue;
    }
    i++;
    j++;
  }

  return {
    from: start,
    to: lastMatch,
    score: matched / line.length,
    run: bestRun,
    pairs,
  };
}

/**
 * Where in the window this line best fits, or null if nowhere well enough.
 *
 * Candidate positions are seeded from the line's own opening words rather than
 * swept: a line can only start where one of its first few words actually
 * appears, and that turns a scan of the whole window into a handful of walks.
 */
function bestPosition(
  line: string[],
  corpus: CorpusWord[],
  cursor: number,
  floor = 0,
): LineMatch | null {
  const from = Math.max(floor, cursor - BACK_WINDOW_WORDS);
  const to = Math.min(corpus.length, cursor + FORWARD_WINDOW_WORDS);

  const seeds = new Set<number>();
  for (let k = 0; k < Math.min(ANCHOR_WORDS, line.length); k++) {
    for (let p = from; p < to; p++) {
      if (wordsMatch(line[k], corpus[p].word)) seeds.add(Math.max(0, p - k));
    }
  }

  // Nearest the cursor first, so the margin below is applied in the right
  // direction. The seeds arrive in anchor order rather than position order, so
  // this sort is load-bearing and not tidiness.
  //
  // Nearest by distance, behind or ahead, not lowest position. It sorted by
  // position until Nov 2026, which was nearest-first only until the window
  // reached behind the cursor: from then on the *furthest-back* copy of a
  // phrase was tried first and a refrain always matched the copy before it.
  // Ash-Shu'ara's exact text, read once straight through, came back with 126
  // repeats the reciter never made ("إن في ذلك لآية" closes eight stories in
  // the same words), and the passes that came of them put ayah 100 of Saud
  // Al-Shuraim's recording at 5:45 against 11:30 and later for every reciter
  // mp3quran times. A real repeat still goes back: its text is found behind
  // the cursor and nowhere near ahead of it.
  //
  // Distance ahead counts for more than distance behind, because the two
  // jumps are not equally likely: reciters go back, and they do not leap
  // forward a story. It decides only the case where the right copy is *not*
  // at the cursor and two copies sit about equally far either side — a repeat
  // that opens on the refrain. On Ash-Shu'ara 95-112 then 103-112 again, equal
  // weights took the refrain at 103 for the one at 121 and timed 113-122
  // twice. 1.5 and 2 scored the same on every damaged transcript tried.
  const distance = (p: number) => (p >= cursor ? (p - cursor) * AHEAD_DISTANCE_WEIGHT : cursor - p);
  const ordered = [...seeds].sort((a, b) => distance(a) - distance(b) || a - b);

  let best: LineMatch | null = null;
  const passing: LineMatch[] = [];
  for (const seed of ordered) {
    const candidate = walk(line, corpus, seed);
    if (candidate.score < MIN_LINE_SCORE) continue;
    if (candidate.run < MIN_ANCHOR_RUN) continue;
    if (seed - cursor > FAR_AHEAD_WORDS && candidate.pairs.length < REPEAT_MIN_PAIRS) continue;
    passing.push(candidate);
    // The margin is for a different place in the surah. Two seeds a word or
    // two apart are one place read two ways, and the better reading wins
    // outright: nearest-first had Gebril's "الذي خلق" of the repeated ayah 1
    // read from its "خلق" alone, which dated the repeat 7s late.
    const margin = best && Math.abs(candidate.from - best.from) <= SAME_PLACE_WORDS ? 0 : JUMP_MARGIN;
    if (!best || candidate.score > best.score + margin) best = candidate;
  }

  // A line can end one recitation and begin the next: Youssef Gebril's
  // "لم يعلم اقرأ باسم ربك" is the close of ayah 5 and the repeat of ayah 1,
  // three words each. Nearest-first gives it to ayah 5 on the tie, and the
  // repeat was then dated from the next line, 7s late. So where the chosen
  // match leaves a quotation's worth of the line's end unexplained and those
  // words alone are found in an earlier ayah, that is the jump back — and
  // alignAyat reads the words in front of it as the end of the pass being
  // left. Only behind the cursor's ayah: a tail that reads ahead is the
  // ordinary next line.
  if (best && best.pairs.length > 0) {
    const end = best.pairs[best.pairs.length - 1].line;
    if (line.length - 1 - end >= MIN_ANCHOR_RUN) {
      const here = corpus[Math.min(cursor, corpus.length - 1)].ayah;
      const back = passing.find(
        (c) => c.pairs.length > 0 && c.pairs[0].line > end && corpus[c.pairs[0].corpus].ayah < here,
      );
      if (back) return back;
    }
  }

  return best;
}

/** Times every ayah of `surahNumber` that this recording actually recites. */
export function alignAyat(
  segments: TranscriptSegment[],
  surahNumber: number,
  options: {
    /**
     * The ayah the recording is tagged as opening on, when it has a tag.
     *
     * The cursor used to start at word 0 whatever the recording was, and a
     * line is only ever searched for FORWARD_WINDOW_WORDS ahead of the cursor
     * — so an excerpt from deep in a surah was never found at all. Measured on
     * four clips of two to four ayat (An-Nur 32-35, An-Nisa 157-158, Al-A'raf
     * 86-89, Az-Zumar 67-70): every one came back "nothing matched the surah"
     * though detection had named each correctly, because ayah 157 of An-Nisa
     * is several thousand words from where the search began. Al-Isra 9-12
     * aligned only because ayah 9 happens to sit inside the first window.
     *
     * A hint and not a constraint: it says where to start looking, the lines
     * still have to match there, and a wrong tag fails the same way no tag
     * did — nothing aligned, nothing stored.
     */
    startAyah?: number | null;
  } = {},
): Alignment | null {
  const corpus = corpusWords(surahNumber);
  if (corpus.length === 0) return null;

  // Where each ayah's words start in the corpus stream.
  const ayahStartIndex = new Map<number, number>();
  corpus.forEach((w, i) => {
    if (!ayahStartIndex.has(w.ayah)) ayahStartIndex.set(w.ayah, i);
  });

  // Also a floor, not only a starting point. The search looks a little way
  // *behind* the cursor as well as ahead, which is right mid-recitation and
  // wrong at the opening of a tagged excerpt: on the Al-A'raf 86-89 clip it
  // found ayat 84 and 85 back there, neither of which is recited, and forced
  // alignment — which must place every line it is given — laid them over the
  // opening and pushed every real ayah one or two places late. Ayah 87 was
  // being shown as 86.
  const floor = (options.startAyah && ayahStartIndex.get(options.startAyah)) || 0;
  let cursor = floor;

  // The recitation as one or more passes over the text. A reciter who goes
  // back — Youssef Gebril's Al-Alaq is ayat 1-5, then 1-5 again, then on —
  // recites those ayat twice, and each time is a time the view should light
  // them (the user's call, Nov 2026). Until then every word heard of an ayah
  // was pooled, so an ayah heard twice kept only its first start and the
  // second recitation lit nothing: 48 seconds dark on that recording.
  //
  // A new pass starts only on a jump that is plainly a repeat: a line whose
  // first matched word lies in an earlier ayah than the pass has already
  // reached, matched solidly (REPEAT_MIN_PAIRS). And it only stands if it
  // goes on to be confirmed (REPEAT_CONFIRM_WORDS); a pass that never gets
  // there is folded back into the one before it, which is exactly what
  // happened to every backward step before passes existed. So a stray line
  // can cost nothing a stray line didn't already cost.
  type Pass = {
    seen: Map<number, { offset: number; at: number }[]>;
    last: Map<number, number>;
    maxAyah: number;
    /** The furthest ayah the pass before this one reached; 0 for the first. */
    limit: number;
    /**
     * Words this pass matched in ayat *before* `limit` — inside the repeat
     * itself. Strictly before: the ayah the reciter had reached is where he
     * carries on from when nothing was repeated, and on Maher Al Meaqli's
     * Ibrahim "مِنَ ٱلظُّلُمَٰتِ إِلَى ٱلنُّورِ", which is in ayah 1 and ayah 5,
     * read as a jump back to 1 that ayah 5's own next words then "confirmed".
     */
    repeatWords: number;
  };
  const newPass = (limit = 0): Pass => ({
    seen: new Map(), last: new Map(), maxAyah: 0, limit, repeatWords: 0,
  });
  const confirmed = (pass: Pass) => pass.limit === 0 || pass.repeatWords >= REPEAT_CONFIRM_WORDS;
  const passes: Pass[] = [newPass()];
  // When the last matched line ended. A repeat comes after what it repeats;
  // a line that starts before the previous one ended is the transcript
  // overlapping itself — the opening is re-read past the formula and spliced
  // in (transcribeWithTimestamps), and on Maher Al Meaqli's Ibrahim and
  // Al-Jinn the splice re-said a few words, which read as the reciter going
  // back to ayah 2. Studio recordings, no repeat in them.
  let lastLineEnd = -Infinity;

  for (const segment of segments) {
    const timed = timedWords(segment);
    if (timed.length < MIN_LINE_WORDS) continue;

    const line = timed.map((t) => t.word);
    const match = bestPosition(line, corpus, cursor, floor);
    if (!match) continue;

    let pass = passes[passes.length - 1];
    const firstAyah = match.pairs.length > 0 ? corpus[match.pairs[0].corpus].ayah : null;

    // A pass that has moved on past what it went back over without ever
    // being confirmed was a misheard line, not a repeat: give it back.
    if (firstAyah !== null && !confirmed(pass) && firstAyah > pass.limit) {
      foldInto(passes[passes.length - 2], pass);
      passes.pop();
      pass = passes[passes.length - 1];
    }

    if (
      firstAyah !== null &&
      pass.maxAyah > 0 &&
      firstAyah < pass.maxAyah &&
      match.pairs.length >= REPEAT_MIN_PAIRS &&
      segment.startSeconds >= lastLineEnd - LINE_OVERLAP_SECONDS
    ) {
      if (!confirmed(pass)) {
        foldInto(passes[passes.length - 2], pass);
        passes.pop();
        pass = passes[passes.length - 1];
      }

      // A line can hold the end of one recitation and the start of the next:
      // whisper's fine lines run to forty characters whatever the reciter
      // does. The match is one contiguous stretch, the repeat, so the words in
      // front of it were simply dropped — on Gebril's Al-Alaq that was all of
      // ayah 5's first recitation, nine seconds dark, and forced alignment then
      // laid the repeated ayah 1 across the pause before it, six seconds early.
      // Read them as the end of the pass being left.
      const lead = timed.slice(0, match.pairs[0].line);
      const tail =
        lead.length >= MIN_LINE_WORDS
          ? bestPosition(lead.map((t) => t.word), corpus, cursor, floor)
          : null;
      if (tail) {
        for (const pair of tail.pairs) {
          const ayah = corpus[pair.corpus].ayah;
          if (ayah < pass.maxAyah - 1) continue; // only where the pass had got to
          const at = lead[pair.line].seconds;
          const offset = pair.corpus - ayahStartIndex.get(ayah)!;
          const list = pass.seen.get(ayah);
          if (list) list.push({ offset, at });
          else pass.seen.set(ayah, [{ offset, at }]);
          if (!pass.last.has(ayah) || at > pass.last.get(ayah)!) pass.last.set(ayah, at);
          if (ayah > pass.maxAyah) pass.maxAyah = ayah;
        }
      }

      pass = newPass(pass.maxAyah);
      passes.push(pass);
    }

    // Each ayah is timed by the words of it that were actually heard, at the
    // moments they were heard. Corpus words the walk stepped over get no time
    // of their own; if that leaves a whole ayah untimed, fillGaps decides
    // whether the gap is short enough to straight-line across.
    for (const pair of match.pairs) {
      const ayah = corpus[pair.corpus].ayah;
      const at = timed[pair.line].seconds;
      const offset = pair.corpus - ayahStartIndex.get(ayah)!;

      const list = pass.seen.get(ayah);
      if (list) list.push({ offset, at });
      else pass.seen.set(ayah, [{ offset, at }]);

      if (!pass.last.has(ayah) || at > pass.last.get(ayah)!) pass.last.set(ayah, at);
      if (ayah > pass.maxAyah) pass.maxAyah = ayah;
      if (ayah < pass.limit) pass.repeatWords++;
    }

    cursor = match.to;
    lastLineEnd = Math.max(lastLineEnd, segment.endSeconds);
  }

  if (!confirmed(passes[passes.length - 1])) {
    foldInto(passes[passes.length - 2], passes.pop()!);
  }

  // And a pass must begin after the one before it was last heard. Two passes
  // that overlap in time are one recitation the matcher split in two: on
  // Al-Minshawi's An-Najm a pass back to ayah 23 interleaved with the ayat
  // around it (…27, 23, 28, 24…), which no reciter does. Folded back, it is
  // what it was before passes existed.
  for (let i = passes.length - 1; i > 0; i--) {
    const heardUntil = Math.max(...passes[i - 1].last.values());
    const earliest = Math.min(...[...passes[i].seen.values()].flat().map((p) => p.at));
    if (earliest < heardUntil - LINE_OVERLAP_SECONDS) {
      foldInto(passes[i - 1], passes[i]);
      passes.splice(i, 1);
    }
  }

  // An ayah starts when its *first word* was said, which is not the same as
  // the earliest moment any of its words was said. Taking the minimum over
  // times was letting one stray early match — a common word matched against
  // this ayah while the reciter was still in the previous one — drag the whole
  // ayah backwards. Measured on the Ash-Shu'ara recording, that put four of
  // eight sampled ayat between 2.3 and 6.0 seconds early, so tapping one
  // played the end of its predecessor.
  //
  // So: anchor on the earliest word of the ayah that was actually matched, and
  // walk back over however many of its words were missed at the local speaking
  // rate. When only one word matched there is no rate to measure and the
  // anchor is used as it stands.
  const startsOf = (pass: Pass) => {
    const first = new Map<number, number>();
    for (const [ayah, pairs] of pass.seen) {
      pairs.sort((a, b) => a.offset - b.offset);
      const anchor = pairs[0];

      const spread = pairs[pairs.length - 1];
      const rate =
        spread.offset > anchor.offset
          ? (spread.at - anchor.at) / (spread.offset - anchor.offset)
          : 0;

      // Only ever pulls the start earlier, never later, and never by more than
      // the ayah's own measured pace would account for.
      first.set(ayah, Math.max(0, anchor.at - rate * anchor.offset));
    }
    return first;
  };

  // An ayah heard only in part at the very start or end of the recording is
  // not lit: the clip begins or ends inside it, and lighting the whole ayah
  // over its last (or first) few words is a wrong label. The owner's reel of
  // Al-Baqarah 26-27 (Dec 1 2026) opens on the last five words of 2:26; the
  // timeline lit all 39 of its words for 18 seconds, and 2:27 came in late.
  // Such clips are trimmed before alignment now (lib/trim-partial-ayat.ts);
  // this is for the ones that can't be, where dark beats wrong. Asked only
  // where a neighbouring ayah was heard, so a clip is never left with none,
  // and only of an excerpt (tagged from an ayah past the first): over 50
  // cached transcripts it unlit two ayat of whole surahs — Maryam's 4, after
  // muqatta'at whisper never writes, and At-Talaq's 12 — and nothing else.
  const excerpt = !!options.startAyah && options.startAyah > 1 && ayahStartIndex.has(options.startAyah);
  if (excerpt) dropPartialEdgeAyat(passes[0], passes[passes.length - 1], corpus, ayahStartIndex);

  const allAyat = [...new Set(corpus.map((c) => c.ayah))].sort((a, b) => a - b);
  const heardEver = new Set<number>();
  const timings: AyahTiming[] = [];
  const passOf = new Map<AyahTiming, number>();
  for (const [p, pass] of passes.entries()) {
    const first = startsOf(pass);
    const heard = [...first.keys()].sort((a, b) => a - b);
    if (heard.length === 0) continue;
    heard.forEach((a) => heardEver.add(a));
    // Only the span actually recited is timed. Filling out to the end of the
    // surah would put times on ayat this recording never reaches.
    const span = allAyat.filter((a) => a >= heard[0] && a <= heard[heard.length - 1]);
    for (const t of fillGaps(span, first, pass.last)) {
      passOf.set(t, p);
      timings.push(t);
    }
  }
  if (heardEver.size === 0) return null;

  // In the order they were recited, which is the order the view needs; by
  // ayah number it is the same order whenever nothing was repeated.
  timings.sort((a, b) => a.startSeconds - b.startSeconds || a.ayah - b.ayah);
  // Passes are timed apart, so where one hands over to the next an ayah of
  // the earlier pass can run on past the later one's start. Close it there —
  // and only there: within a pass, fillGaps' ends stand exactly as they did
  // before passes existed, so a recording with no repeat comes out unchanged.
  for (let i = 0; i + 1 < timings.length; i++) {
    if (
      passOf.get(timings[i]) !== passOf.get(timings[i + 1]) &&
      timings[i].endSeconds > timings[i + 1].startSeconds
    ) {
      timings[i].endSeconds = Math.max(timings[i].startSeconds, timings[i + 1].startSeconds);
    }
  }

  const heard = [...heardEver].sort((a, b) => a - b);
  const firstAyah = heard[0];
  const lastAyah = heard[heard.length - 1];
  const ayat = allAyat.filter((a) => a >= firstAyah && a <= lastAyah);

  return {
    surahNumber,
    timings,
    firstAyah,
    lastAyah,
    coverage: heard.length / ayat.length,
  };
}

/**
 * Words of an ayah unheard at a recording's edge that make it a partial
 * recitation: at least this many, and at least this share of the ayah. Whisper
 * drops a word or two at a line's edge as a matter of course; it does not drop
 * two fifths of an ayah while catching its last words.
 */
const PARTIAL_EDGE_MIN_WORDS = 3;
const PARTIAL_EDGE_MIN_SHARE = 0.4;

/** Takes an edge ayah heard only in part out of its pass (see the call site). */
function dropPartialEdgeAyat(
  firstPass: { seen: Map<number, { offset: number; at: number }[]>; last: Map<number, number> },
  lastPass: { seen: Map<number, { offset: number; at: number }[]>; last: Map<number, number> },
  corpus: { ayah: number }[],
  ayahStartIndex: Map<number, number>,
): void {
  const lengthOf = (ayah: number) => {
    const from = ayahStartIndex.get(ayah);
    if (from === undefined) return 0;
    const next = ayahStartIndex.get(ayah + 1);
    return (next ?? corpus.length) - from;
  };
  const partial = (unheard: number, length: number) =>
    unheard >= PARTIAL_EDGE_MIN_WORDS && unheard >= length * PARTIAL_EDGE_MIN_SHARE;

  const headAyat = [...firstPass.seen.keys()].sort((a, b) => a - b);
  if (headAyat.length >= 2) {
    const ayah = headAyat[0];
    const offsets = firstPass.seen.get(ayah)!.map((p) => p.offset);
    if (partial(Math.min(...offsets), lengthOf(ayah))) {
      firstPass.seen.delete(ayah);
      firstPass.last.delete(ayah);
    }
  }
  const tailAyat = [...lastPass.seen.keys()].sort((a, b) => a - b);
  if (tailAyat.length >= 2) {
    const ayah = tailAyat[tailAyat.length - 1];
    const length = lengthOf(ayah);
    const offsets = lastPass.seen.get(ayah)!.map((p) => p.offset);
    if (partial(length - 1 - Math.max(...offsets), length)) {
      lastPass.seen.delete(ayah);
      lastPass.last.delete(ayah);
    }
  }
}

/** A pass that was never confirmed, given back to the one it broke away from. */
function foldInto(
  into: { seen: Map<number, { offset: number; at: number }[]>; last: Map<number, number>; maxAyah: number },
  from: { seen: Map<number, { offset: number; at: number }[]>; last: Map<number, number>; maxAyah: number },
): void {
  for (const [ayah, pairs] of from.seen) {
    const list = into.seen.get(ayah);
    if (list) list.push(...pairs);
    else into.seen.set(ayah, [...pairs]);
  }
  for (const [ayah, at] of from.last) {
    if (!into.last.has(ayah) || at > into.last.get(ayah)!) into.last.set(ayah, at);
  }
  into.maxAyah = Math.max(into.maxAyah, from.maxAyah);
}

/**
 * Turns the matched ayat into a continuous, monotonic timeline.
 *
 * Two jobs. Ayat that matched get their span closed up to the next one's start,
 * so the highlight moves the instant the reciter does rather than blinking off
 * between ayat. Ayat that matched nothing are straight-lined across, but only
 * over a short gap — see MAX_INTERPOLATED_GAP_SECONDS.
 */
function fillGaps(
  ayat: number[],
  first: Map<number, number>,
  last: Map<number, number>,
): AyahTiming[] {
  const out: AyahTiming[] = [];

  for (let i = 0; i < ayat.length; i++) {
    const ayah = ayat[i];
    if (!first.has(ayah)) continue;

    // The next ayah that was actually heard, and how many were skipped to
    // reach it.
    let nextIndex = i + 1;
    while (nextIndex < ayat.length && !first.has(ayat[nextIndex])) nextIndex++;

    const start = first.get(ayah)!;
    const heardUntil = last.get(ayah)!;
    const nextStart =
      nextIndex < ayat.length ? first.get(ayat[nextIndex])! : null;

    const gap = nextStart === null ? Infinity : nextStart - heardUntil;
    const skipped = nextIndex - i - 1;

    // Whether the stretch between this ayah and the next one heard is more
    // recitation — either ayat whisper lost, or simply the join between two
    // ayat — rather than a break the surah has no part in.
    const continuous =
      gap <= MAX_INTERPOLATED_GAP_SECONDS &&
      gap / (skipped + 1) <= MAX_SECONDS_PER_SKIPPED_AYAH;

    out.push({
      ayah,
      startSeconds: start,
      // Three cases, and they have to be kept apart. Straight into the next
      // ayah, when nothing was missed and it follows closely: the end is its
      // start, so the highlight doesn't blink between them. Into the first
      // *interpolated* ayah when some were missed — its start is `heardUntil`,
      // so running to `nextStart` here would overlap every ayah being filled
      // in between. Otherwise a break the surah has no part in, where the
      // highlight holds briefly and then goes out; that cap is what stops an
      // ayah staying lit through a whole Fatihah — see MAX_HOLD_SECONDS.
      endSeconds:
        continuous && nextStart !== null
          ? skipped === 0
            ? Math.max(heardUntil, nextStart)
            : heardUntil
          : heardUntil + Math.min(gap, MAX_HOLD_SECONDS),
      confidence: 1,
    });

    if (!continuous || skipped === 0 || nextStart === null) continue;

    // Share the gap out evenly between the ayat nobody heard. Confidence falls
    // off with how many are being guessed at once: two ayat lost inside a line
    // is near-certain, eight is a stretch the view may prefer not to follow.
    const step = gap / (skipped + 1);
    for (let k = 1; k <= skipped; k++) {
      out.push({
        ayah: ayat[i + k],
        startSeconds: heardUntil + step * (k - 1),
        endSeconds: heardUntil + step * k,
        confidence: Math.max(0.1, 1 - skipped / 10),
      });
    }
  }

  out.sort((a, b) => a.ayah - b.ayah);

  // The cursor is allowed to step back a little — a reciter repeats an ayah,
  // and a Taraweeh restarts a passage — so an ayah heard twice keeps its
  // earliest time, and by ayah number the resulting starts can dip. A view
  // that scrolls with the recitation cannot follow a timeline that goes
  // backwards: it would jump up the page mid-surah. Clamped here rather than
  // prevented above, because the stepping back is wanted and only the display
  // order needs to be monotonic.
  for (let i = 1; i < out.length; i++) {
    if (out[i].startSeconds < out[i - 1].startSeconds) {
      out[i].startSeconds = out[i - 1].startSeconds;
    }
    if (out[i].endSeconds < out[i].startSeconds) {
      out[i].endSeconds = out[i].startSeconds;
    }
  }

  return out;
}
