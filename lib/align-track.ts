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
  snapToPauses,
  withMeasuredTimes,
  MIN_ALIGNMENT_COVERAGE,
} from "@/lib/ayah-align";
import { forcedAlign, forcedAlignAvailable } from "@/lib/forced-align";
import { basmalaText } from "@/lib/quran-corpus";
import { findSilences } from "@/lib/audio-trim";
import {
  AYAH_TIMELINE_VERSION,
  parseAyahTimeline,
  type AyahTiming,
  type TimingMethod,
} from "@/lib/ayah-timeline";
import {
  openingFormulaSeconds,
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
type LocalCopy =
  | { filePath: string; cleanup: () => Promise<void> }
  | { reason: string };

async function localCopy(url: string): Promise<LocalCopy> {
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
      },
    }),
  );
  if (!track) return { ok: false, reason: "no such track" };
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

    // Whisper has said which ayat these are; a CTC model now says exactly
    // when.
    if (forcedAlignAvailable()) {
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
      const hasOpening =
        located.firstAyah === 1 && (await openingFormulaSeconds(copy.filePath)) > 0;
      const basmala = hasOpening ? basmalaText(located.surahNumber) : null;
      const measured = await forcedAlign(
        copy.filePath,
        {
          surahNumber: located.surahNumber,
          basmala,
          lines: [
            ...(basmala ? [{ ayah: 0 }] : []),
            ...timings.map((t) => ({ ayah: t.ayah, startSeconds: t.startSeconds })),
          ],
        },
        track.durationSeconds,
      );

      if (measured) {
        const opening = basmala ? measured.get(0) : undefined;
        const withBasmala = opening
          ? [
              {
                ayah: 0,
                startSeconds: opening.startSeconds,
                endSeconds: opening.startSeconds,
                confidence: 1,
              },
              ...timings,
            ]
          : timings;
        timings = withMeasuredTimes(withBasmala, measured, silences ?? []);
        method = "forced";
      }
    }

    // A refinement that measured nothing has nothing to write: the row would
    // come back as it was, restamped as current, and the backfill would then
    // skip it for good.
    if (reusable && method !== "forced") {
      return { ok: false, reason: "forced alignment didn't run — see the log above" };
    }

    await withRetry("storing the timings", () =>
      prisma.track.update({
        where: { id: trackId },
        data: {
          ayahTimings: {
            version: AYAH_TIMELINE_VERSION,
            method,
            surahNumber: located.surahNumber,
            firstAyah: located.firstAyah,
            lastAyah: located.lastAyah,
            coverage: located.coverage,
            timings,
          },
        },
      }),
    );

    return {
      ok: true,
      firstAyah: located.firstAyah,
      lastAyah: located.lastAyah,
      matched: located.timings.filter((t) => t.confidence === 1).length,
      coverage: located.coverage,
      method,
    };
  } finally {
    await copy.cleanup();
  }
}
