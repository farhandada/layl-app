/**
 * Produces and stores the follow-along timeline for one track.
 *
 * The seam between lib/ayah-align.ts, which is the algorithm, and the places
 * that want a track aligned — the import pipeline, the upload pipeline and
 * `pnpm ayat:align`. Same reason lib/upload-pipeline.ts exists: a worker can't
 * call a route, so the work lives somewhere both can reach.
 *
 * Never call this from a request handler. It transcribes the **whole**
 * recording, which is minutes of whisper and, on the models the deployed image
 * carries, hundreds of megabytes of RSS on a 512MB instance. Alignment happens
 * where the rest of the heavy work already happens: the machine at home, on an
 * import or a backfill.
 *
 * Node runtime only.
 */
// Not marked "server-only", matching audio-edit/audio-trim/audio-split and
// audio-loudness: the node imports already keep it off the client, and the
// backfill script runs outside Next entirely. Marking it meant every caller
// needed `--conditions=react-server` to import it at all, which the workflow
// promptly didn't.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  alignAyat,
  measuredPaceFits,
  snapToPauses,
  withMeasuredTimes,
  MIN_ALIGNMENT_COVERAGE,
} from "@/lib/ayah-align";
import { forcedAlign, forcedAlignAvailable } from "@/lib/forced-align";
import { ayahOwnText, basmalaText, loadBySurah } from "@/lib/quran-corpus";
import { arabicWords } from "@/lib/arabic";
import { BREAK_CHECK_VERSION, breakCheckAvailable, checkBreaks } from "@/lib/break-check";
import { SLEEP_STOPS_VERSION, sleepStopsFor } from "@/lib/sleep-stops";
import { measureWordTimes, storedWords, wordEntries, wordTimesAvailable } from "@/lib/word-times";
import { findSilences, probeDuration } from "@/lib/audio-trim";
import { wordsForCheckFromLines } from "@/lib/cut-check";
import { keepRanges, parseEditMap, wholeTrack } from "@/lib/edit-map";
import { measureWords, measuredWordsAvailable } from "@/lib/measured-words";
import { recitedWhole } from "@/lib/partial-ayat";
import { loudnessEnvelope, snapStartsToVoice, startAtOnset } from "@/lib/audio-onset";
import {
  AYAH_TIMELINE_VERSION,
  parseAyahTimeline,
  type AyahTiming,
  type TimingMethod,
} from "@/lib/ayah-timeline";
import {
  basmalaHeard,
  openingFormula,
  transcribeWithTimestamps,
  whisperAvailable,
} from "@/lib/detect-audio";
import { prisma } from "@/lib/prisma";
import { downloadToFile, storageKeyFor } from "@/lib/storage";
import { fetchToFile } from "@/lib/fetch-audio";

/**
 * Retries a database call through a blip.
 *
 * Neon scales to zero when idle and this backfill leaves it alone for minutes
 * at a time while whisper works, so a call landing exactly as the connection
 * goes is a normal event rather than an exceptional one — measured, one
 * `DatabaseNotReachable` on a track update ended a run that had 971 recitations
 * still to do. Three attempts with a widening pause, because the failure is a
 * connection that needs re-establishing rather than a query that is wrong; a
 * query that is wrong fails the same way three times and is reported.
 */
async function withRetry<T>(what: string, fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (attempt < 3) {
        console.warn(`  ${what} failed (attempt ${attempt}), retrying…`);
        await new Promise((r) => setTimeout(r, attempt * 2000));
      }
    }
  }
  throw last;
}

/**
 * Longest an opening ayah can be and still be one whisper drops whole. The
 * muqatta'at are one word; three leaves room for the short openings beside
 * them without reaching an ayah whisper would have to mishear rather than
 * miss.
 */
const MAX_DROPPED_OPENING_WORDS = 3;
/** How far ahead of ayah 2 a dropped opening is first looked for. */
const OPENING_SEED_SECONDS = 6;

/**
 * Most opening ayat a run recovery will hand to forced alignment. Ya-Sin is
 * the longest measured in the library (whisper started it at ayah 7, 30s in);
 * eight leaves room past that without reaching a recording that genuinely
 * starts partway into a surah, which the gap check would refuse anyway.
 */
const MAX_DROPPED_OPENING_AYAT = 8;
/**
 * How far the pace implied for a dropped run may stray from the recording's
 * own, either way. Recitation pace varies within one recording — a held
 * muqatta'at letter is far slower than the ayat after it — so the band is
 * wide; what it is there to catch is text squeezed into a breath (absent
 * text forced in) or spread across a minute of something else (a recording
 * that starts mid-surah or with a talk).
 */
const MAX_PACE_RATIO = 4;

/** Letters in an ayah's own text: the unit pace is measured in. */
function ayahLetters(surah: number, ayah: number): number {
  const a = loadBySurah().get(surah)?.find((x) => x.ayah === ayah);
  return a ? arabicWords(ayahOwnText(surah, ayah, a.text)).join("").length : 0;
}

/** The recording's median pace, letters per second, over what was located. */
function medianPace(surah: number, timings: AyahTiming[]): number | null {
  const paces: number[] = [];
  for (const t of timings) {
    const seconds = t.endSeconds - t.startSeconds;
    const letters = ayahLetters(surah, t.ayah);
    if (t.ayah > 0 && seconds > 0.5 && letters > 0) paces.push(letters / seconds);
  }
  if (paces.length < 5) return null;
  paces.sort((a, b) => a - b);
  return paces[Math.floor(paces.length / 2)];
}

type DroppedRun = { ayat: number[]; seeds: { ayah: number; startSeconds: number }[]; pace: number };

/**
 * The opening ayat whisper dropped as a run, when the audio has room for them.
 *
 * The single-ayah rule (`MAX_DROPPED_OPENING_WORDS`) covers "alif laam meem"
 * read as nothing. It does not cover the recordings where whisper's first
 * decode window lost several ayat: measured in production, Nov 2026, eight
 * forced timelines filed from the top of the surah started at ayah 3 to 7,
 * each with 13 to 30 seconds before the first ayah that nothing accounted
 * for — Ya-Sin from ayah 7, Ghafir, Fussilat and Ash-Shura after their
 * "Ha Mim". Following along, those openings highlighted nothing.
 *
 * Handed over only when the unaccounted audio fits the missing text at a pace
 * this reciter actually recites at (within MAX_PACE_RATIO of their median),
 * so a recording that starts partway into the surah, or opens on a talk,
 * doesn't get the surah's opening invented over it. Seeds spread the run
 * across the gap by text length; forced alignment measures the rest.
 */
function droppedOpeningRun(
  surah: number,
  timings: AyahTiming[],
  formulaEndsAt: number,
): DroppedRun | null {
  const first = timings.find((t) => t.ayah > 0);
  if (!first || surah === 1 || first.ayah < 3 || first.ayah > 1 + MAX_DROPPED_OPENING_AYAT) {
    return null;
  }
  const pace = medianPace(surah, timings);
  if (!pace) return null;

  const ayat = Array.from({ length: first.ayah - 1 }, (_, i) => i + 1);
  const letters = ayat.map((a) => ayahLetters(surah, a));
  const total = letters.reduce((a, b) => a + b, 0);
  const from = formulaEndsAt;
  const gap = first.startSeconds - from;
  if (total === 0 || gap <= 0) return null;
  const implied = total / gap;
  if (implied > pace * MAX_PACE_RATIO || implied < pace / MAX_PACE_RATIO) return null;

  let at = from;
  const seeds = ayat.map((ayah, i) => {
    const seed = { ayah, startSeconds: at };
    at += (letters[i] / total) * gap;
    return seed;
  });
  return { ayat, seeds, pace };
}

/**
 * Shortest a letter of the muqatta'at can be recited in. They are said as
 * letter *names* — "عسق" is "ain, seen, qaaf" — so even quick, each takes
 * most of a second; measured on Maher Al Meaqli's openings, Ya-Sin's two
 * letters took 4.7s and Ha Mim with Ain Sin Qaf 15s.
 */
const MIN_SECONDS_PER_OPENING_LETTER = 0.5;

/**
 * The ayat that are disjoint letters and nothing else (surah:ayah). Listed
 * rather than detected: a one-word ayah like Al-Haqqah's "ٱلْحَآقَّةُ" is an
 * ordinary word said at an ordinary pace, and the openings that run letters
 * into words ("الٓر ۚ تِلْكَ…", "صٓ ۚ وَٱلْقُرْءَانِ…") are mostly words.
 */
const LETTER_AYAT = new Set([
  "2:1", "3:1", "7:1", "19:1", "20:1", "26:1", "28:1", "29:1", "30:1", "31:1",
  "32:1", "36:1", "40:1", "41:1", "42:1", "42:2", "43:1", "44:1", "45:1", "46:1",
]);

/**
 * Which recovered ayat to keep, judged on what forced alignment measured:
 * `all`, `none`, or the ayat after a bad stretch.
 *
 * Forced alignment must place every line it is given, so text that isn't in
 * the recording still comes back with times — just impossible ones. An ayah
 * measured faster than this reciter recites (MAX_PACE_RATIO) is text squeezed
 * into audio that doesn't hold it, and slower is text stretched over
 * something else; either means the run was a guess, and the whole of it is
 * withdrawn.
 *
 * The muqatta'at are judged differently, because the CTC model reads Uthmani
 * letters and the reciter says their names: slow is their nature, and the
 * failure is the opposite one. On Ash-Shura, the one surah with two of them in
 * a row, both "حم" and "عسق" were placed inside ayah 1 and ayah 2 was left a
 * 0.6s scrap before ayah 3 — which itself landed exactly. So a letter-ayah
 * measured too short drops itself and everything before it, keeping the ayat
 * after it: highlighting nothing over the opening letters is a true answer,
 * and highlighting ayah 1 through ayah 2 is a wrong label.
 */
function recoveredToKeep(
  run: DroppedRun,
  measured: Map<number, { startSeconds: number; endSeconds: number | null }>,
  surah: number,
): "all" | "none" | number[] {
  let cutThrough = 0;
  for (const ayah of run.ayat) {
    const at = measured.get(ayah);
    const next = measured.get(ayah + 1);
    if (!at) return "none";
    const end = next?.startSeconds ?? at.endSeconds;
    if (end === undefined || end === null || end <= at.startSeconds) return "none";
    const seconds = end - at.startSeconds;
    const letters = ayahLetters(surah, ayah);
    const pace = letters / seconds;
    if (LETTER_AYAT.has(`${surah}:${ayah}`)) {
      if (seconds < letters * MIN_SECONDS_PER_OPENING_LETTER) cutThrough = ayah;
      continue;
    }
    if (pace > run.pace * MAX_PACE_RATIO || pace < run.pace / MAX_PACE_RATIO) return "none";
  }
  if (cutThrough === 0) return "all";
  return run.ayat.filter((a) => a > cutThrough);
}

/** Words in a surah's first ayah, without the Basmala the edition prepends. */
function openingAyahWords(surah: number): number {
  const first = loadBySurah().get(surah)?.find((a) => a.ayah === 1);
  return first ? arabicWords(ayahOwnText(surah, 1, first.text)).length : Infinity;
}

export type AlignOutcome =
  | {
      ok: true;
      firstAyah: number;
      lastAyah: number;
      matched: number;
      coverage: number;
      method: TimingMethod;
    }
  | { ok: false; reason: string };

export type AlignOptions = {
  /**
   * Keep the ayat a stored timeline already names and only re-measure when.
   *
   * The two halves of alignment cost very differently and go stale
   * differently. *Which* ayat a recording holds is whisper over the whole
   * file — a quarter of the recording's length on a fast laptop — and for
   * most of the library that answer was right the first time. *When* each
   * starts and ends is the CTC pass, measured at 0.08x. So when only the
   * second half has changed, paying for the first again is most of a
   * backfill spent re-deriving what the row already says.
   *
   * It cannot repair a timeline that names the wrong ayat; that is the full
   * alignment's question. A track with nothing stored falls through to the
   * full alignment, and where forced alignment isn't available this refuses
   * rather than rewriting the row with nothing new in it.
   */
  refineOnly?: boolean;
  /**
   * Replace a timeline mp3quran published for its own recording. Off by
   * default: published timings are the reciter's own and better than anything
   * measured here, and a version bump or a --force run used to put all 1,009
   * of them back in scope and rewrite them as forced — or as whisper where
   * forced alignment wasn't available.
   */
  overwritePublished?: boolean;
  /**
   * Store the new timeline only if it holds an ayah more than once — a reciter
   * going back — and otherwise leave the row as it is.
   *
   * For mp3quran's published timelines, which list each ayah once: they are
   * the better timing wherever there is nothing to repeat, and the one thing
   * measured here adds is lighting an ayah each time it is recited. Asked for
   * Ahmad Al-Ajmy in Nov 2026, whose recitations go back over ayat (his
   * Al-Ma'arij measured 17 repeats).
   */
  onlyIfRepeats?: boolean;
};

type Located = {
  surahNumber: number;
  firstAyah: number;
  lastAyah: number;
  coverage: number;
  timings: AyahTiming[];
};

/**
 * Puts the audio on local disk whatever it is, and says how to clean up.
 *
 * Three cases, and they are genuinely different: a file this app stored (R2 or
 * local disk, reached by key), a recitation streamed from mp3quran (an ordinary
 * URL — most of the library), and a local path handed straight in by the
 * backfill script.
 */
export type LocalCopy =
  | { filePath: string; cleanup: () => Promise<void> }
  | { reason: string };

/** Exported for `pnpm breaks:check`, which needs the same file the same way. */
export async function localCopy(url: string): Promise<LocalCopy> {
  const key = storageKeyFor(url);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-align-"));
  const filePath = path.join(dir, "audio.mp3");
  const cleanup = () => fs.rm(dir, { recursive: true, force: true }).catch(() => {});

  if (key) {
    if (await downloadToFile(key, filePath)) return { filePath, cleanup };
    await cleanup();
    return { reason: `couldn't read ${key} from storage` };
  }

  if (/^https?:\/\//.test(url)) {
    const fetched = await fetchToFile(url, filePath);
    if (fetched.ok) return { filePath, cleanup };
    await cleanup();
    return { reason: fetched.reason };
  }

  await cleanup();
  return { reason: `not a fetchable audio source (${url})` };
}

/**
 * Aligns a track and writes `ayahTimings`, or explains why it didn't.
 *
 * Refuses rather than storing a poor alignment. A timeline that has lost the
 * recitation scrolls the reader to the wrong place with every appearance of
 * knowing where it is, which is this feature's version of a wrong label — and
 * the standing rule is that blank beats a confident guess. `MIN_ALIGNMENT_COVERAGE`
 * carries the measurements behind the bar.
 */
export async function alignTrack(
  trackId: string,
  options: AlignOptions = {},
): Promise<AlignOutcome> {
  const track = await withRetry("reading the track", () =>
    prisma.track.findUnique({
      where: { id: trackId },
      select: {
        surahNumber: true,
        audioUrl: true,
        originalAudioUrl: true,
        title: true,
        durationSeconds: true,
        ayahTimings: true,
        ayahStart: true,
        ayahEnd: true,
        editMap: true,
      },
    }),
  );
  if (!track) return { ok: false, reason: "no such track" };
  const storedMethod = (track.ayahTimings as { method?: unknown } | null)?.method;
  if (storedMethod === "published" && !options.overwritePublished) {
    return { ok: false, reason: "published timeline kept (pass --include-published to replace it)" };
  }
  if (!track.surahNumber) {
    // Alignment is only safe *because* the surah is given: it turns "which
    // passage is this" into "how far into this surah are we", and that is the
    // whole reason the cursor can't wander into another surah's near-identical
    // telling of the same story. Without a surah there is nothing to align to.
    return { ok: false, reason: "no surah on the track" };
  }
  if (!(await whisperAvailable())) {
    return { ok: false, reason: "whisper isn't available here" };
  }

  // A stored timeline is only reusable for the surah the track is filed under
  // now: retagging a track leaves the old surah's ayat in the column.
  const stored = options.refineOnly ? parseAyahTimeline(track.ayahTimings) : null;
  const reusable = stored && stored.surahNumber === track.surahNumber ? stored : null;
  if (reusable && !forcedAlignAvailable()) {
    return { ok: false, reason: "nothing to refine with — FORCED_ALIGN_PYTHON isn't set" };
  }

  // The original, not the render: every stored offset is in the original's
  // frame, and re-aligning against a render would put the timeline in a frame
  // that the next edit invalidates.
  const source = track.originalAudioUrl ?? track.audioUrl;
  const copy = await localCopy(source);
  // The reason travels with the refusal: "couldn't fetch the audio" sent
  // whoever read it to a log, and during the Sep 2026 backfill that log said
  // "transcription failed" about a download that had quietly stopped halfway.
  if ("reason" in copy) return { ok: false, reason: copy.reason };

  try {
    let located: Located;
    // The alignment transcript's first line: a second witness to the Basmala
    // (`basmalaHeard`). None on a reused timeline, which transcribes nothing.
    let alignmentFirstLine: string | null = null;

    if (reusable) {
      located = {
        surahNumber: reusable.surahNumber,
        firstAyah: reusable.firstAyah,
        lastAyah: reusable.lastAyah,
        coverage: reusable.coverage,
        // The Basmala line is re-decided below, from the audio, like any
        // other run — a stored one is not carried over on trust.
        timings: reusable.timings.filter((t) => t.ayah > 0),
      };
    } else {
      // skipOpeningFormula because a surah recording opens with a Basmala the
      // corpus doesn't carry and the detection model doesn't transcribe, and
      // audio nothing accounts for pulls the whole first window of timestamps
      // early — see openingFormulaSeconds.
      const segments = await transcribeWithTimestamps(copy.filePath, {
        fine: true,
        skipOpeningFormula: true,
      });
      if (!segments) return { ok: false, reason: "transcription failed" };
      alignmentFirstLine = segments[0]?.text ?? null;

      const aligned = alignAyat(segments, track.surahNumber, {
        startAyah: track.ayahStart,
      });
      if (!aligned) return { ok: false, reason: "nothing matched the surah" };
      located = aligned;
    }

    if (located.coverage < MIN_ALIGNMENT_COVERAGE) {
      return {
        ok: false,
        reason: `coverage ${located.coverage.toFixed(3)} is below ${MIN_ALIGNMENT_COVERAGE}`,
      };
    }

    // A pause between ayat is in the waveform whether or not the decoder
    // noticed it, and it is a measurement rather than a by-product of
    // decoding — so where one sits near an estimated start, it is the better
    // answer. Short minimum: the gap between two ayat is a breath, not the
    // 0.8s the trimmer looks for.
    const silences = await findSilences(copy.filePath, { minSilenceSeconds: 0.25 });
    // Not on a reused timeline: its starts were already snapped once, and a
    // second snap can only walk a start to a *different* pause.
    let timings =
      silences && !reusable ? snapToPauses(located.timings, silences) : located.timings;
    let method: TimingMethod = "whisper";
    // What the timeline ends up opening on, which is whisper's answer unless
    // forced alignment recovers an ayah whisper dropped — see below.
    let openedAtAyah = located.firstAyah;
    // And closing on, unless it recovers the closing ayah — see below.
    let closedAtAyah = located.lastAyah;

    // Whisper has said which ayat these are; a CTC model now says exactly
    // when.
    if (forcedAlignAvailable()) {
      // Best effort: a decode that fails leaves the model's starts as they were.
      const env = await loudnessEnvelope(copy.filePath).catch(() => null);
      // The Basmala only if the reciter actually said it. Forced alignment
      // must consume every line it is given, so an absent one doesn't go
      // unplaced — it gets squeezed in ahead of ayah 1 and steals the opening.
      // Measured on the Ash-Shu'ara recording, which opens straight on the
      // muqatta'at: the formula was placed at 0.00s and ayah 1 at 1.22s, about
      // a quarter of the time saying it takes.
      //
      // `openingFormulaSeconds` is the check that already exists for this and
      // it answers 0 when there is none — it asks the *general* small model
      // rather than the fine-tune, precisely because the fine-tune is biased
      // toward emitting Qur'anic text and the Basmala is the one utterance it
      // reliably won't emit. Only worth asking where the recording opens on
      // the surah: a track starting at ayah 50 has no formula in front of it.
      //
      // Whether it was said, not where it ends: forced alignment measures
      // where, and a Basmala whisper stretched to the end of its window is
      // still one (see `openingFormula`).
      const opening =
        located.firstAyah <= 1 + MAX_DROPPED_OPENING_AYAT
          ? await openingFormula(copy.filePath)
          : { heard: false, endsAt: 0, opensOnFormula: false };
      // On a refine there is no transcript; a Basmala the stored timeline
      // already carries stands in for the fine-tune's reading.
      const formulaHeard = basmalaHeard(
        opening,
        alignmentFirstLine,
        !!reusable?.timings.some((t) => t.ayah === 0),
      );
      // Heard on the second witness only: what forced alignment measures of
      // it is checked below before it is believed.
      const formulaOnSecondWitness = formulaHeard && !opening.heard;
      let useFormula = formulaHeard;

      // The closing ayah whisper never wrote down. Ahmad's An-Nazi'at, filed
      // 79:20-33 (Dec 16 2026): whisper split 79:33's last word in two
      // ("ولأن آمكم"), no line of it matched three words in a row, and the
      // timeline stopped at 32 over three seconds of a whole ayah. Asked only
      // where the track is filed through exactly the next ayah, and handed
      // over only where the measured words show it said whole, ending inside
      // the audio as kept (`recitedWhole`): an ayah the clip ends inside, or
      // one cut away, stays dark.
      let closing: { ayah: number; startSeconds: number } | null = null;
      if (
        !reusable &&
        track.ayahEnd !== null &&
        track.ayahEnd === located.lastAyah + 1 &&
        measuredWordsAvailable()
      ) {
        const duration = await probeDuration(copy.filePath).catch(() => 0);
        const lines = duration > 0 ? await measureWords(copy.filePath, Math.ceil(duration)) : null;
        if (lines) {
          const map = parseEditMap(track.editMap);
          const ranges = keepRanges(
            { ...map, segments: map.segments.length ? map.segments : wholeTrack(duration) },
            duration,
          );
          const heardNow = (t: number) => ranges.some((r) => t >= r.start && t < r.end);
          const verdict = recitedWhole(
            wordsForCheckFromLines(lines),
            located.surahNumber,
            track.ayahEnd,
            env,
            heardNow,
          );
          console.warn(`  closing ayah ${track.ayahEnd}: ${verdict.detail}`);
          if (verdict.whole && verdict.startSeconds !== undefined) {
            closing = { ayah: track.ayahEnd, startSeconds: verdict.startSeconds };
          }
        }
      }

      // The opening ayah whisper never wrote down. `located` is whisper's
      // account of which ayat are here, and whisper drops a one-word opening
      // whole: "alif laam meem" is three letters drawn out over six seconds,
      // which reads to it as nothing. So a recording that plainly starts at
      // the top of the surah came back starting at ayah 2, ayah 1 was never
      // handed to forced alignment, and following along began a line late —
      // on Al-Baqarah, on every surah that opens on the muqatta'at.
      //
      // Asked for only where its absence is whisper's doing rather than the
      // reciter's: the track is filed from the surah's start, ayah 2 was
      // found, and ayah 1 is short enough to have been dropped. Al-Fatihah is
      // the one surah whose first ayah *is* the Basmala, said under the
      // breath as often as aloud, so there it needs the same evidence the
      // formula does everywhere else.
      const first = timings[0];
      const filedFromTheTop = track.ayahStart === null || track.ayahStart === 1;
      const droppedOpening =
        filedFromTheTop &&
        first !== undefined &&
        first.ayah === 2 &&
        (located.surahNumber === 1
          ? formulaHeard
          : openingAyahWords(located.surahNumber) <= MAX_DROPPED_OPENING_WORDS);
      // A longer run of opening ayat whisper never wrote down — see
      // `droppedOpeningRun`. Tried only where the single-ayah rule above
      // doesn't already answer.
      const droppedRun =
        !droppedOpening && filedFromTheTop && first !== undefined
          ? droppedOpeningRun(located.surahNumber, timings, opening.endsAt)
          : null;

      const recoveredAyat = droppedOpening ? [1] : droppedRun ? droppedRun.ayat : [];
      const lineSeeds = timings.map((t) => ({ ayah: t.ayah, startSeconds: t.startSeconds }));
      const linesFor = (recover: boolean) =>
        !recover
          ? lineSeeds
          : droppedOpening
            ? [
                // Seeded just ahead of ayah 2: it is the last thing said before it.
                { ayah: 1, startSeconds: Math.max(0, first.startSeconds - OPENING_SEED_SECONDS) },
                ...lineSeeds,
              ]
            : [...droppedRun!.seeds, ...lineSeeds];

      const align = (recover: boolean) => {
        const hasOpening =
          (located.firstAyah === 1 || (recover && recoveredAyat.length > 0)) &&
          located.surahNumber !== 1 &&
          useFormula;
        const basmala = hasOpening ? basmalaText(located.surahNumber) : null;
        return forcedAlign(
          copy.filePath,
          {
            surahNumber: located.surahNumber,
            basmala,
            lines: [
              ...(basmala ? [{ ayah: 0 }] : []),
              ...linesFor(recover),
              ...(closing ? [closing] : []),
            ],
          },
          track.durationSeconds,
        ).then((measured) => ({ measured, basmala }));
      };

      let recover = recoveredAyat.length > 0;
      let kept = recoveredAyat;
      let { measured, basmala } = await align(recover);
      // A Basmala on the second witness alone must come back at a pace this
      // reciter recites at (MAX_PACE_RATIO of the median, the recovered
      // run's test): forced alignment places every line it is given, and a
      // formula squeezed into a breath is text that wasn't there. Measured on
      // Al-Bayyinah: 1.70s, ayah 1 at 6.02s.
      if (measured && basmala && formulaOnSecondWitness) {
        const at = measured.get(0);
        const next = [...measured.entries()].filter(([a]) => a > 0).sort((x, y) => x[1].startSeconds - y[1].startSeconds)[0];
        const median = medianPace(located.surahNumber, timings);
        const seconds = at && next ? next[1].startSeconds - at.startSeconds : 0;
        if (!measuredPaceFits(arabicWords(basmala).join("").length, seconds, median, MAX_PACE_RATIO)) {
          console.warn(`  withdrew the Basmala: measured over ${seconds.toFixed(2)}s, not this reciter's pace`);
          useFormula = false;
          ({ measured, basmala } = await align(recover));
        }
      }

      // A run handed over on the strength of the gap is checked against what
      // was measured — see `recoveredToKeep`.
      if (measured && droppedRun) {
        const keep = recoveredToKeep(droppedRun, measured, located.surahNumber);
        if (keep === "none") {
          console.warn(
            `  withdrew recovered ayat ${droppedRun.ayat.join(",")}: measured pace not this reciter's`,
          );
          recover = false;
          kept = [];
          ({ measured, basmala } = await align(false));
        } else if (keep !== "all") {
          console.warn(
            `  kept recovered ayat ${keep.join(",") || "none"}: opening letters measured too short`,
          );
          kept = keep;
          // Nothing before the first ayah kept is vouched for, the Basmala
          // excepted: it was heard, and placed ahead of everything.
          for (const ayah of droppedRun.ayat) if (!keep.includes(ayah)) measured.delete(ayah);
        }
      }

      // The closing ayah, held to the same pace test: measured outside it,
      // it was text laid over something else, and it goes back to dark.
      let closingKept = false;
      if (measured && closing) {
        const at = measured.get(closing.ayah);
        const median = medianPace(located.surahNumber, timings);
        const seconds = at && at.endSeconds !== null ? at.endSeconds - at.startSeconds : 0;
        closingKept = measuredPaceFits(ayahLetters(located.surahNumber, closing.ayah), seconds, median, MAX_PACE_RATIO);
        if (!closingKept) {
          console.warn(`  withdrew closing ayah ${closing.ayah}: measured pace not this reciter's`);
          measured.delete(closing.ayah);
        }
      }

      if (measured) {
        const placeholder = (ayah: number) => {
          const at = measured.get(ayah);
          return at
            ? [{ ayah, startSeconds: at.startSeconds, endSeconds: at.startSeconds, confidence: 1 }]
            : [];
        };
        const recovered = recover ? kept.flatMap(placeholder) : [];
        if (recovered.length > 0) openedAtAyah = recovered[0].ayah;
        // A timeline that recites an ayah more than once (lib/ayah-align.ts,
        // passes) is read back by line rather than by ayah. The lines that
        // were whisper's timings are the last of the spec, after the Basmala
        // and any recovered opening, so they are the tail of `byLine`.
        const head = [...(basmala ? placeholder(0) : []), ...recovered];
        // The closing ayah's line is the spec's last, after whisper's.
        const tail = closing && closingKept ? placeholder(closing.ayah) : [];
        if (tail.length > 0) closedAtAyah = tail[0].ayah;
        const closingLines = closing ? 1 : 0;
        const repeats = new Set(timings.map((t) => t.ayah)).size < timings.length;
        const whisperLinesEnd = measured.byLine.length - closingLines;
        timings = withMeasuredTimes(
          [...head, ...timings, ...tail],
          measured,
          silences ?? [],
          repeats
            ? [
                ...head.map((t) => measured.get(t.ayah)),
                ...measured.byLine.slice(whisperLinesEnd - timings.length, whisperLinesEnd),
                ...tail.map((t) => measured.get(t.ayah)),
              ]
            : undefined,
          env ? (start, notBefore) => startAtOnset(env, start, notBefore) : undefined,
        );
        // Then onto the voice, both ways (snapStartsToVoice in
        // lib/audio-onset.ts). startAtOnset above only ever moves a start
        // earlier, by a rule `pnpm timings:bench` showed taking breaths and
        // the previous ayah's tail for a start; on this function's own output
        // the benchmark measured this step at right 85% -> 96%, early 124 ->
        // 16, late 7 -> 3. Applied to that output, which is what was measured.
        if (env) timings = snapStartsToVoice(timings, env).timings;
        method = "forced";
      }
    }

    // A refinement that measured nothing has nothing to write: the row would
    // come back as it was, restamped as current, and the backfill would then
    // skip it for good.
    if (reusable && method !== "forced") {
      return { ok: false, reason: "forced alignment didn't run — see the log above" };
    }

    if (options.onlyIfRepeats) {
      const said = timings.filter((t) => t.ayah > 0).map((t) => t.ayah);
      if (new Set(said).size === said.length) {
        return { ok: false, reason: "no ayah repeated; the stored timeline stands" };
      }
      // A repeat measured only by whisper's times is not worth giving up a
      // published timeline for.
      if (method !== "forced") {
        return { ok: false, reason: "repeats found but not measured; the stored timeline stands" };
      }
    }

    // Which of the gaps these timings leave are breaks (lib/break-check.ts),
    // measured now while the file is here. Best effort, and its own failure:
    // a timeline with no verdict simply skips nothing, and `pnpm breaks:check`
    // picks it up. The gaps belong to *these* timings, which is why a fresh
    // timeline never inherits the old one's breaks.
    const checked = breakCheckAvailable()
      ? await checkBreaks(copy.filePath, timings, located.surahNumber).catch(() => null)
      : null;

    // Where the sleep timer may stop (lib/sleep-stops.ts), measured now for
    // the same reason. Best effort: none measured means the timer plays the
    // recitation to its end, and `pnpm sleep:stops` picks it up.
    const stops = await sleepStopsFor(copy.filePath, timings, located.surahNumber).catch(() => null);

    // When each word starts, for word-by-word follow-along (lib/word-light.ts),
    // measured against *these* timings as served, the passes just heard merged
    // in (`wordEntries`). Best effort:
    // none measured means every ayah lights whole, and `pnpm words:measure`
    // picks it up.
    const [words] = wordTimesAvailable()
      ? await measureWordTimes([
          {
            audioPath: copy.filePath,
            surahNumber: located.surahNumber,
            timings: wordEntries(timings, checked?.passes ?? null),
          },
        ]).catch(() => [null])
      : [null];

    await withRetry("storing the timings", () =>
      prisma.track.update({
        where: { id: trackId },
        data: {
          ayahTimings: {
            version: AYAH_TIMELINE_VERSION,
            method,
            surahNumber: located.surahNumber,
            firstAyah: openedAtAyah,
            lastAyah: closedAtAyah,
            coverage: located.coverage,
            timings,
            ...(checked
              ? {
                  breaks: checked.breaks,
                  breaksCheck: BREAK_CHECK_VERSION,
                  readAlong: checked.readAlong,
                  passes: checked.passes,
                }
              : {}),
            ...(stops ? { sleepStops: stops, sleepStopsCheck: SLEEP_STOPS_VERSION } : {}),
            ...(words ? storedWords(words) : {}),
          },
        },
      }),
    );

    return {
      ok: true,
      firstAyah: located.firstAyah,
      lastAyah: closedAtAyah,
      matched: located.timings.filter((t) => t.confidence === 1).length,
      coverage: located.coverage,
      method,
    };
  } finally {
    await copy.cleanup();
  }
}
