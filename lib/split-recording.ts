/**
 * Cutting one recording into a track per surah.
 *
 * Shared by the link importer and the file uploader, which both offer "split
 * into separate tracks" over whatever multi-surah recording they're given.
 *
 * Splitting used to mean "cut the file at N-1 points into N contiguous
 * pieces," which only works when every piece is a straight run of the source.
 * That stopped being true once Al-Fatihah is dropped from every rakah rather
 * than just the front of the file, and once a surah picked back up in a later
 * rakah gets stitched into the section that started it: a piece can now be
 * two or more disjoint stretches of the original. `renderEdit` already knows
 * how to slice out several stretches and concatenate them (that's what an
 * ordinary edit does), so pieces are built by handing it an `EditMap` rather
 * than by re-deriving a second, contiguous-only cutting scheme.
 *
 * Node runtime only.
 */
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderEdit } from "@/lib/audio-edit";
import { snapCuts } from "@/lib/audio-split";
import { measureLoudness } from "@/lib/audio-loudness";
import {
  MIN_SECTION_CONFIDENCE,
  SECTION_FLOOR_SECONDS,
  findSections,
  groupContinuations,
  type SurahGroup,
  type SurahSection,
} from "@/lib/detect-boundaries";
import { transcribeWithTimestamps, type TranscriptSegment } from "@/lib/detect-audio";
import type { EditMap, Segment } from "@/lib/edit-map";
import { deleteObject, putObject, storageKeyFor } from "@/lib/storage";

export type SplitPiece = {
  /**
   * Null for a stretch the audio couldn't identify confidently enough to
   * trust — real Taraweeh recordings routinely have a few of these (measured:
   * 5 of 18 raw sections on one real 40-minute recording). The stretch is
   * still cut out and kept as its own piece rather than silently dropped or
   * folded into a neighbour it might not belong to; it just isn't given a
   * guessed label. Blank beats a confident guess, but blank still beats
   * losing the audio entirely.
   */
  group: SurahGroup | null;
  confidence: number;
  audioUrl: string;
  /** Measured per piece: a Fatihah lead-in is often quieter than the surah. */
  loudnessLufs: number | null;
  truePeakDb: number | null;
  durationSeconds: number;
  /** Where this piece starts in the source. Null end means it runs off the
   *  final section, i.e. to the end of the recording. */
  startSeconds: number;
  endSeconds: number | null;
};

export type SplitAttempt = {
  pieces: SplitPiece[] | null;
  /** Why no split happened, for the response and the log. */
  reason: string | null;
};

const NO_SPLIT = (reason: string): SplitAttempt => ({ pieces: null, reason });

/** What one piece is built from: either a trusted group, or one unsure raw
 *  section kept on its own rather than trusted enough to group with anything. */
type BuildTask = {
  group: SurahGroup | null;
  sections: SurahSection[];
  confidence: number;
  /** For the dev log only — never written as the track's actual label when
   *  `group` is null. */
  label: string;
};

/**
 * Works out where the surahs change and cuts the recording there.
 *
 * Bails out entirely only when there's nothing to anchor a split around at
 * all: an untranscribable file, a transcript that matches nothing in the
 * corpus, or a recording that turns out to be a single piece. A stretch the
 * corpus matcher isn't confident about doesn't cancel the whole split — it
 * becomes its own unlabelled, needs-review piece instead, the same way any
 * other low-confidence detection in this app is surfaced for a human to
 * confirm rather than guessed at or thrown away.
 *
 * `combine: false` keeps every rakah as its own piece even when one surah
 * runs straight from one into the next — for when that's wanted on purpose.
 *
 * `transcribeAudio` and `sliceAudio` are deliberately separate buffers rather
 * than one. Whisper needs a 16 kHz mono WAV regardless of what it's handed,
 * so transcribing the mp3 that's about to be stored — itself already one
 * lossy generation from the source — means transcribing a *second* lossy
 * generation, which measurably costs accuracy on this hard an ASR task
 * (measured: 13 confidently-identified sections dropped to 3 on the same
 * 40-minute recording). `transcribeAudio` should be the least-encoded copy
 * available; `sliceAudio` has to be real, cuttable audio, since it's what the
 * pieces are actually built from. The two must already be on the same
 * timeline — same duration, nothing trimmed or cut out of either — or a cut
 * point read off one lands in the wrong place in the other.
 */
export async function splitRecording(
  transcribeAudio: Buffer,
  sliceAudio: Buffer,
  durationSeconds: number,
  {
    combine = true,
    transcript: given,
  }: {
    combine?: boolean;
    /**
     * A transcript of the same audio, when the caller already has one.
     *
     * The import pipeline needs the whole-file transcript for its own reasons —
     * the ayah range and the review decision both read it — so handing it over
     * here is what stops the recording being transcribed twice. It must be of
     * `transcribeAudio` and on the same timeline, since every cut below is an
     * offset into it.
     */
    transcript?: TranscriptSegment[] | null;
  } = {},
): Promise<SplitAttempt> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-autosplit-"));
  // No extension: this may be whatever container the source used, and ffmpeg
  // probes content rather than trusting the name.
  const transcribePath = path.join(dir, "transcribe-source");
  const audioPath = path.join(dir, "audio.mp3");
  // Pieces already stored, so a split abandoned partway can take them back:
  // the caller then stores the whole recording instead, and the earlier
  // pieces sat in R2 with no row, counted against the quota.
  const stored: string[] = [];
  const abandon = async (reason: string): Promise<SplitAttempt> => {
    for (const url of stored) {
      const key = storageKeyFor(url);
      if (key) await deleteObject(key).catch(() => {});
    }
    return NO_SPLIT(reason);
  };

  try {
    await Promise.all([
      fs.writeFile(transcribePath, transcribeAudio),
      fs.writeFile(audioPath, sliceAudio),
    ]);

    const transcript = given ?? (await transcribeWithTimestamps(transcribePath));
    if (!transcript) return NO_SPLIT("couldn't transcribe the recording");

    // Small floor, not the function's default: a Fatihah recited between
    // rakahs needs to survive as its own section so it can be dropped
    // explicitly by groupContinuations. The default folds a short section
    // into whatever follows and then, when that happens to be the same surah
    // as what came before, silently extends the earlier section's boundary
    // over it — the right move for a spurious same-take artifact, the wrong
    // one for an actual rakah boundary. See SECTION_FLOOR_SECONDS.
    const sections = findSections(transcript, {
      minSectionSeconds: SECTION_FLOOR_SECONDS,
    });
    if (sections.length === 0) {
      return NO_SPLIT("the recitation didn't match the corpus");
    }

    const trusted = sections.filter((s) => s.confidence >= MIN_SECTION_CONFIDENCE);
    const unsure = sections.filter((s) => s.confidence < MIN_SECTION_CONFIDENCE);

    // Nothing to anchor a split around — nothing here is a bar the audio
    // cleared, so this isn't "several surahs", it's "we don't know what this
    // recording is".
    if (trusted.length === 0) {
      return NO_SPLIT(
        `nothing above ${MIN_SECTION_CONFIDENCE} confidence to split around`,
      );
    }

    const groups = groupContinuations(trusted, { combine });

    // groupContinuations only ever returns an empty list for an empty input,
    // and `trusted` was just checked above, so groups.length is always >= 1
    // here. One group and nothing unsure beside it is the "genuinely one
    // piece" case, whether that's one surah or Fatihah on its own.
    if (groups.length === 1 && unsure.length === 0) {
      return NO_SPLIT("only one surah found — nothing to split");
    }

    const tasks: BuildTask[] = [
      ...groups.map((g) => ({
        group: g,
        sections: g.sections,
        confidence: g.confidence,
        label: g.surahName,
      })),
      ...unsure.map((s) => ({
        group: null,
        sections: [s],
        confidence: s.confidence,
        label: `${s.surahName} (unconfirmed, ${s.confidence.toFixed(2)})`,
      })),
    ].sort((a, b) => a.sections[0].startSeconds - b.sections[0].startSeconds);

    // Land every cut on the pause the reciter leaves around it rather than
    // exactly where the transcript's timestamp says — melodic recitation
    // means that timestamp lands a little early or late more often than not.
    // Collected from every raw section, trusted or not, so a boundary next to
    // an unsure stretch still gets snapped like any other cut.
    const boundaries = [
      ...new Set(
        sections.flatMap((s) =>
          s.endSeconds === null ? [s.startSeconds] : [s.startSeconds, s.endSeconds],
        ),
      ),
    ].filter((t) => t > 0 && t < durationSeconds);
    const snapped = await snapCuts(audioPath, boundaries);
    const snapAt = new Map(boundaries.map((t, i) => [t, snapped[i].atSeconds]));
    const at = (t: number) => snapAt.get(t) ?? t;

    const pieces: SplitPiece[] = [];
    for (const [i, task] of tasks.entries()) {
      const segments: Segment[] = task.sections.map((s) => ({
        start: at(s.startSeconds),
        end: s.endSeconds === null ? durationSeconds : at(s.endSeconds),
        keep: true,
      }));

      const editMap: EditMap = {
        version: 2,
        segments,
        sourceDurationSeconds: durationSeconds,
      };

      const outputPath = path.join(dir, `piece-${i}.mp3`);
      const rendered = await renderEdit(
        audioPath,
        outputPath,
        editMap,
        durationSeconds,
        dir,
      );
      if (!rendered) {
        return await abandon(`${task.label} left nothing after cutting`);
      }

      const reading = await measureLoudness(outputPath);
      console.log(
        `loudness: ${task.label} (split piece) — ` +
          (reading === null
            ? "unmeasured"
            : `${reading.lufs} LUFS, peak ${reading.truePeakDb ?? "?"} dBTP`),
      );

      const pieceSeconds = rendered.ranges.reduce(
        (total, r) => total + (r.end - r.start),
        0,
      );
      const lastSection = task.sections[task.sections.length - 1];

      pieces.push({
        group: task.group,
        confidence: task.confidence,
        loudnessLufs: reading?.lufs ?? null,
        truePeakDb: reading?.truePeakDb ?? null,
        audioUrl: await putObject(
          `audio/${randomUUID()}.mp3`,
          await fs.readFile(outputPath),
          "audio/mpeg",
        ).then((url) => {
          stored.push(url);
          return url;
        }),
        durationSeconds: Math.round(pieceSeconds),
        startSeconds: segments[0].start,
        endSeconds: lastSection.endSeconds === null ? null : segments[segments.length - 1].end,
      });
    }

    return { pieces, reason: null };
  } catch (err) {
    console.error("auto-split failed", err);
    return await abandon("splitting failed");
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
