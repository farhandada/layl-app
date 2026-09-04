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
import { alignAyat, MIN_ALIGNMENT_COVERAGE } from "@/lib/ayah-align";
import { transcribeWithTimestamps, whisperAvailable } from "@/lib/detect-audio";
import { prisma } from "@/lib/prisma";
import { downloadToFile, storageKeyFor } from "@/lib/storage";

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
  | { ok: true; firstAyah: number; lastAyah: number; matched: number; coverage: number }
  | { ok: false; reason: string };

/**
 * Puts the audio on local disk whatever it is, and says how to clean up.
 *
 * Three cases, and they are genuinely different: a file this app stored (R2 or
 * local disk, reached by key), a recitation streamed from mp3quran (an ordinary
 * URL — most of the library), and a local path handed straight in by the
 * backfill script.
 */
async function localCopy(
  url: string,
): Promise<{ filePath: string; cleanup: () => Promise<void> } | null> {
  const key = storageKeyFor(url);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-align-"));
  const filePath = path.join(dir, "audio.mp3");
  const cleanup = () => fs.rm(dir, { recursive: true, force: true }).catch(() => {});

  if (key) {
    if (await downloadToFile(key, filePath)) return { filePath, cleanup };
    await cleanup();
    return null;
  }

  if (/^https?:\/\//.test(url)) {
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      await cleanup();
      return null;
    }
    // Streamed, not buffered, to match downloadToFile. A whole-surah Al-Baqarah
    // from mp3quran is 2.7 hours and well over 100MB, and arrayBuffer() holds
    // all of it in memory at once — which a backfill walking the entire library
    // would do 1,100 times over.
    const { createWriteStream } = await import("node:fs");
    const { Readable } = await import("node:stream");
    const { pipeline } = await import("node:stream/promises");
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      createWriteStream(filePath),
    );
    return { filePath, cleanup };
  }

  await cleanup();
  return null;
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
export async function alignTrack(trackId: string): Promise<AlignOutcome> {
  const track = await withRetry("reading the track", () =>
    prisma.track.findUnique({
      where: { id: trackId },
      select: {
        surahNumber: true,
        audioUrl: true,
        originalAudioUrl: true,
        title: true,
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

  // The original, not the render: every stored offset is in the original's
  // frame, and re-aligning against a render would put the timeline in a frame
  // that the next edit invalidates.
  const source = track.originalAudioUrl ?? track.audioUrl;
  const copy = await localCopy(source);
  if (!copy) return { ok: false, reason: `couldn't fetch the audio (${source})` };

  try {
    const segments = await transcribeWithTimestamps(copy.filePath, { fine: true });
    if (!segments) return { ok: false, reason: "transcription failed" };

    const aligned = alignAyat(segments, track.surahNumber);
    if (!aligned) return { ok: false, reason: "nothing matched the surah" };

    if (aligned.coverage < MIN_ALIGNMENT_COVERAGE) {
      return {
        ok: false,
        reason: `coverage ${aligned.coverage.toFixed(3)} is below ${MIN_ALIGNMENT_COVERAGE}`,
      };
    }

    await withRetry("storing the timings", () =>
      prisma.track.update({
      where: { id: trackId },
      data: {
        ayahTimings: {
          version: 1,
          surahNumber: aligned.surahNumber,
          firstAyah: aligned.firstAyah,
          lastAyah: aligned.lastAyah,
          coverage: aligned.coverage,
          timings: aligned.timings,
        },
      },
      }),
    );

    return {
      ok: true,
      firstAyah: aligned.firstAyah,
      lastAyah: aligned.lastAyah,
      matched: aligned.timings.filter((t) => t.confidence === 1).length,
      coverage: aligned.coverage,
    };
  } finally {
    await copy.cleanup();
  }
}
