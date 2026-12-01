/**
 * Takes an ayah only partly recited off either end of a stored recitation,
 * and files it under the whole ayat that are left (lib/partial-ayat.ts says
 * why and how they are found).
 *
 * Run by the worker after every import or upload, before alignment, and by
 * `pnpm partial-ayat` over the library. Every cut goes through the cut gate
 * (`cutsThatKeepAyatWhole`) like any other unasked cut, allowed to take only
 * the partial ayah's own words; a refused cut is not made. It is an ordinary
 * edit: the original is kept and the editor can undo it.
 *
 * A clip with no whole ayah in it is taken out of the library into Needs
 * tagging. Node only, and only where words can be measured (`FORCED_ALIGN_PYTHON`):
 * without measured words nothing is cut.
 */
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderEdit } from "@/lib/audio-edit";
import { loudnessEnvelope } from "@/lib/audio-onset";
import { probeDuration } from "@/lib/audio-trim";
import { localCopy } from "@/lib/align-track";
import { wordsForCheckFromLines } from "@/lib/cut-check";
import { cutsThatKeepAyatWhole } from "@/lib/cut-gate";
import {
  excludeWhere,
  keepRanges,
  normalizeSegments,
  parseEditMap,
  splitAt,
  wholeTrack,
  type EditMap,
  type Segment,
} from "@/lib/edit-map";
import { measureWords, measuredWordsAvailable } from "@/lib/measured-words";
import { findPartialAyat, heardWhole, type PartialAyat, type PartialEdge } from "@/lib/partial-ayat";
import { DETECTION_MODEL, transcribeClip } from "@/lib/detect-audio";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { prisma } from "@/lib/prisma";
import { loadBySurah } from "@/lib/quran-corpus";
import { clearResumePoints } from "@/lib/resume-points";
import { deleteObject, putObject, storageKeyFor } from "@/lib/storage";

const execFileAsync = promisify(execFile);

export type TrimOutcome =
  | { kind: "whole"; note?: string }
  | { kind: "skipped"; reason: string }
  | { kind: "noWholeAyah"; found: PartialAyat }
  | {
      kind: "trimmed" | "wouldTrim";
      head: PartialEdge | null;
      tail: PartialEdge | null;
      refused: string[];
      range: { ayahStart: number | null; ayahEnd: number | null };
      wasRange: { ayahStart: number | null; ayahEnd: number | null };
    };

/** A label that names a different stretch than the audio is a question for the owner, not a cut. */
function labelAgrees(edge: PartialEdge, filed: number | null): boolean {
  return filed === null || filed === edge.ayah || filed === edge.keptAyah;
}

export async function trimPartialAyat(
  trackId: string,
  options: { dryRun?: boolean } = {},
): Promise<TrimOutcome> {
  if (!measuredWordsAvailable()) return { kind: "skipped", reason: "words can't be measured here" };
  const track = await prisma.track.findUnique({
    where: { id: trackId },
    select: {
      surahNumber: true, ayahStart: true, ayahEnd: true, audioUrl: true,
      originalAudioUrl: true, editMap: true,
    },
  });
  if (!track) return { kind: "skipped", reason: "no such track" };
  if (!track.surahNumber) return { kind: "skipped", reason: "no surah on the track" };
  const surah = track.surahNumber;
  const sourceUrl = track.originalAudioUrl ?? track.audioUrl;
  if (!storageKeyFor(sourceUrl)) return { kind: "skipped", reason: "not stored here" };

  const copy = await localCopy(sourceUrl);
  if ("reason" in copy) return { kind: "skipped", reason: copy.reason };
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "partial-ayat-"));
  try {
    const sourceDuration = await probeDuration(copy.filePath);
    if (!(sourceDuration > 0)) return { kind: "skipped", reason: "couldn't read the length" };
    const lines = await measureWords(copy.filePath, Math.ceil(sourceDuration));
    if (!lines) return { kind: "skipped", reason: "measuring words failed" };
    const env = await loudnessEnvelope(copy.filePath).catch(() => null);
    const words = wordsForCheckFromLines(lines);

    const map = parseEditMap(track.editMap);
    const segments: Segment[] = map.segments.length ? map.segments : wholeTrack(sourceDuration);
    const ranges = keepRanges({ ...map, segments }, sourceDuration);
    const kept = (t: number) => ranges.some((r) => t >= r.start && t < r.end);

    const found = findPartialAyat(words, surah, env, kept);
    // A clip holding no whole ayah is refused (the owner's pick): taken out
    // of the library into Needs tagging, where the owner deletes it, rather
    // than deleted unseen.
    if (found.noWholeAyah) {
      if (!options.dryRun) {
        await prisma.track.update({ where: { id: trackId }, data: { publishedAt: null, needsReview: true } });
      }
      return { kind: "noWholeAyah", found };
    }
    let head = found.head;
    let tail = found.tail;
    const refused: string[] = [...found.unsure];
    if (head && !labelAgrees(head, track.ayahStart)) {
      refused.push(`head: filed from ${track.ayahStart}, audio opens on ${surah}:${head.ayah}`);
      head = null;
    }
    if (tail && !labelAgrees(tail, track.ayahEnd)) {
      refused.push(`tail: filed to ${track.ayahEnd}, audio ends on ${surah}:${tail.ayah}`);
      tail = null;
    }
    if (!head && !tail) return { kind: "whole", note: refused.join("; ") || undefined };

    // The cuts, clipped to what is heard now: a head cut starts where the
    // kept audio does, a tail cut ends where it does.
    const firstKept = ranges[0]?.start ?? 0;
    const lastKept = ranges[ranges.length - 1]?.end ?? sourceDuration;
    const planned = [
      head && { startSeconds: firstKept, endSeconds: head.endSeconds, edge: "head" as const, ayah: head.ayah },
      tail && { startSeconds: tail.startSeconds, endSeconds: lastKept, edge: "tail" as const, ayah: tail.ayah },
    ].filter((c): c is NonNullable<typeof c> => !!c && c.endSeconds > c.startSeconds);
    const gated = await cutsThatKeepAyatWhole(
      copy.filePath,
      planned,
      lines,
      env ?? new Float64Array(0),
      surah,
      sourceDuration,
      planned.map((c) => ({ surah, ayah: c.ayah })),
    );
    for (const r of gated.refused) refused.push(`${r.cut.startSeconds.toFixed(2)}-${r.cut.endSeconds.toFixed(2)}s refused: ${r.why}`);
    const passed = (edge: "head" | "tail") =>
      planned.some((c) => c.edge === edge && gated.cuts.some((g) => g.startSeconds === c.startSeconds && g.endSeconds === c.endSeconds));
    if (head && !passed("head")) head = null;
    if (tail && !passed("tail")) tail = null;
    // Heard last: whisper's Qur'an model over what each cut would take. If
    // that is the whole ayah, it was recited whole and is not cut. Hearing
    // that fails refuses, as at the gate.
    for (const c of planned) {
      const edge = c.edge === "head" ? head : tail;
      if (!edge) continue;
      let verdict: { whole: boolean; similarity: number } | null = null;
      try {
        const wav = path.join(workDir, `${c.edge}.wav`);
        await execFileAsync(process.env.FFMPEG_PATH || "ffmpeg", [
          "-y", "-loglevel", "error", "-ss", String(c.startSeconds), "-t", String(Math.min(c.endSeconds, sourceDuration) - c.startSeconds),
          "-i", copy.filePath, "-ar", "16000", "-ac", "1", wav,
        ], { timeout: 120_000 });
        verdict = heardWhole(await transcribeClip(wav, DETECTION_MODEL), surah, edge.ayah);
      } catch (err) {
        refused.push(`${c.edge}: couldn't hear the cut (${String(err).slice(0, 120)})`);
      }
      if (!verdict || verdict.whole) {
        if (verdict) refused.push(`${c.edge}: the cut holds all of ${surah}:${edge.ayah} as heard (${verdict.similarity.toFixed(2)})`);
        if (c.edge === "head") head = null;
        else tail = null;
      }
    }
    if (!head && !tail) return { kind: "whole", note: refused.join("; ") };

    const count = loadBySurah().get(surah)?.length ?? null;
    const wasRange = { ayahStart: track.ayahStart, ayahEnd: track.ayahEnd };
    const range = {
      ayahStart: head ? head.keptAyah : track.ayahStart,
      ayahEnd: tail ? tail.keptAyah : (track.ayahEnd ?? (head ? count : null)),
    };
    if (options.dryRun) return { kind: "wouldTrim", head, tail, refused, range, wasRange };

    let next = segments;
    for (const c of planned.filter((c) => (c.edge === "head" ? head : tail))) {
      next = splitAt(splitAt(next, c.startSeconds), c.endSeconds);
      next = excludeWhere(next, (s) => s.start >= c.startSeconds - 0.001 && s.end <= c.endSeconds + 0.001);
    }
    const newMap: EditMap = {
      version: 2,
      segments: normalizeSegments(next, sourceDuration),
      sourceDurationSeconds: sourceDuration,
    };
    const outputPath = path.join(workDir, "edited.mp3");
    const rendered = await renderEdit(copy.filePath, outputPath, newMap, sourceDuration, workDir);
    if (!rendered) return { kind: "skipped", reason: "nothing left to keep" };
    const audioUrl = await putObject(`audio/${randomUUID()}.mp3`, await fs.readFile(outputPath), "audio/mpeg");
    const superseded = track.originalAudioUrl ? storageKeyFor(track.audioUrl) : null;
    await prisma.track.update({
      where: { id: trackId },
      data: {
        audioUrl,
        originalAudioUrl: sourceUrl,
        editMap: newMap,
        durationSeconds: Math.round(await probeDuration(outputPath)),
        trimOffsetSeconds: rendered.ranges[0]?.start || null,
        ayahStart: range.ayahStart,
        ayahEnd: range.ayahEnd,
      },
    });
    await clearResumePoints(trackId);
    if (superseded) await deleteObject(superseded).catch((err) => console.error(`failed to delete ${superseded}`, err));
    return { kind: "trimmed", head, tail, refused, range, wasRange };
  } finally {
    await copy.cleanup();
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
