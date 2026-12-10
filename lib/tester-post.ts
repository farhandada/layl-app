/**
 * A tester's recitation goes into the library on its own when every check
 * passes, and waits for the owner when any doesn't (the owner, Dec 10 2026:
 * "why don't we actually have things post when it's like it's good to go?").
 *
 * Queued work is otherwise drafted (scripts/import-worker.ts, Aug 14 2026):
 * three unattended imports in a row named the wrong surah, one at 0.9. That
 * was before the Qur'an-tuned model (Aug 17) and before the matcher placed a
 * transcript as one sequence (Nov 16); on the 81 clips of
 * `pnpm test:detect-clips` it is now 80 ranges right, 1 applied and wrong.
 * So this posts only what the pipeline itself was sure of, and everything it
 * flagged keeps its draft for the owner:
 *
 *  - the recitation gate passed (it is a track at all, so it did);
 *  - one recitation came of it: a split recording is several surahs;
 *  - the surah and both ends of the range were heard from the audio (or read
 *    off burned-in captions) at or over AUTO_APPLY_CONFIDENCE, never parsed
 *    from a title, which is a guess;
 *  - nothing set needsReview (low confidence, several surahs, an ayah only
 *    partly recited with none whole, a range too long for the time);
 *  - the reciter is one the library shows, or one this very import made:
 *    a profile kept off the library (hidden by the owner) is not put back
 *    by a stranger naming it.
 *
 * Pure decision in `mayPostUnattended`; the database in `postIfClean`, which
 * the worker calls after the timeline is measured (the partial-ayat trim can
 * still send a recitation to Needs tagging then). No "server-only": the
 * worker imports it.
 */
import { prisma } from "@/lib/prisma";
import { WORKER_KEY_HEADER, workerKey } from "@/lib/worker-key";
import { AUTO_APPLY_CONFIDENCE } from "@/lib/detect-chain";
import { takenDown } from "@/lib/rights-requests";

export type PostCheck = { post: true } | { post: false; why: string };

type Finished = {
  needsReview: boolean;
  surahNumber: number | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  detectionMethod: string | null;
  detectionConfidence: number | null;
  publishedAt: Date | null;
};

const HEARD = new Set(["audio", "ocr"]);

export function mayPostUnattended(
  track: Finished,
  pieces: number,
  reciter: { listed: boolean; madeByThisImport: boolean },
): PostCheck {
  if (track.publishedAt) return { post: false, why: "already published" };
  if (pieces !== 1) return { post: false, why: `${pieces} recitations came of it` };
  if (track.needsReview) return { post: false, why: "flagged for review" };
  if (track.surahNumber == null || track.ayahStart == null || track.ayahEnd == null) {
    return { post: false, why: "no surah and range" };
  }
  if (!track.detectionMethod || !HEARD.has(track.detectionMethod)) {
    return { post: false, why: `labelled by ${track.detectionMethod ?? "nothing"}, not heard` };
  }
  if (track.detectionConfidence == null || track.detectionConfidence < AUTO_APPLY_CONFIDENCE) {
    return { post: false, why: `confidence ${track.detectionConfidence ?? "none"}` };
  }
  if (!reciter.listed && !reciter.madeByThisImport) return { post: false, why: "reciter not in the library" };
  return { post: true };
}

/**
 * After a job: if a tester sent it with a reciter, post its recitation when
 * clean. Null when the job was not a tester's (the owner's own import keeps
 * its draft as before). Never throws: the import itself is done.
 */
export async function postIfClean(
  job: { id: string; sourceUrl: string | null; uploadKey: string | null },
  tracks: { id: string }[],
  now = new Date(),
): Promise<PostCheck | null> {
  const request = await prisma.linkRequest.findFirst({
    where: {
      status: "sent",
      approvedAt: { not: null },
      OR: [{ reciterId: { not: null } }, { reciterName: { not: null } }],
      ...(job.uploadKey ? { uploadKey: job.uploadKey } : { sourceUrl: job.sourceUrl ?? "" }),
    },
    select: { id: true },
  });
  if (!request) return null;
  if (tracks.length === 0) return { post: false, why: "no recitation" };

  const [track, queued] = await Promise.all([
    prisma.track.findUnique({
      where: { id: tracks[0].id },
      select: {
        id: true,
        sourceUrl: true,
        needsReview: true,
        surahNumber: true,
        ayahStart: true,
        ayahEnd: true,
        detectionMethod: true,
        detectionConfidence: true,
        publishedAt: true,
        reciter: {
          select: {
            createdAt: true,
            _count: { select: { tracks: { where: { publishedAt: { not: null }, id: { not: tracks[0].id } } } } },
          },
        },
      },
    }),
    prisma.importJob.findUnique({ where: { id: job.id }, select: { createdAt: true } }),
  ]);
  if (!track) return { post: false, why: "recitation gone" };

  const check = mayPostUnattended(track, tracks.length, {
    listed: track.reciter._count.tracks > 0,
    madeByThisImport: queued ? track.reciter.createdAt >= queued.createdAt : false,
  });
  if (!check.post) return check;

  // Never one its reciter or channel asked to have taken down
  // (lib/rights-requests.ts), even if a tester sends its link again.
  if (await takenDown({ id: track.id, sourceUrl: track.sourceUrl })) return { post: false, why: "taken down at its owner's request" };

  // Only a draft: the owner may have published or changed it meanwhile.
  const { count } = await prisma.track.updateMany({ where: { id: track.id, publishedAt: null }, data: { publishedAt: now } });
  if (count === 0) return { post: false, why: "already published" };
  if (job.uploadKey) await prisma.linkRequest.updateMany({ where: { uploadKey: job.uploadKey }, data: { trackId: track.id } });
  return check;
}

/**
 * Asks the site to tell whoever sent it: the Mac has no notification keys,
 * the server does (tellAdded). Only where the worker was told which site it
 * serves (LAYL_SITE_URL, set by scripts/import-worker-agent.sh), so a run
 * against the local database never pokes production. Best effort.
 */
export async function askSiteToTell(): Promise<void> {
  const site = process.env.LAYL_SITE_URL;
  if (!site) return;
  try {
    const key = workerKey();
    if (!key) return;
    const res = await fetch(`${site.replace(/\/$/, "")}/api/worker/published`, {
      method: "POST",
      headers: { [WORKER_KEY_HEADER]: key },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn(`[tester-post] the site wouldn't tell: ${res.status}`);
  } catch (err) {
    console.warn(`[tester-post] couldn't ask the site to tell: ${(err as Error).message}`);
  }
}
