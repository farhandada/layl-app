/**
 * Putting a link in the queue for a worker to run, and the checks worth making
 * before it goes there.
 *
 * Extracted from app/api/admin/import-jobs/route.ts so the direct import route
 * can queue as well. It has two reasons to: the link may be one the deployed
 * IP isn't allowed to download, and — since Aug 2026 — the deployed instance may
 * be unable to run whisper at all, which makes *every* import a queued one
 * there. Two routes reaching the same queue by two different paths is exactly
 * how the dedupe rules and the reciter check drift apart, so there is one copy.
 *
 * Everything here is checkable without touching the source, which is the point:
 * a doomed request fails on the phone immediately rather than after the worker
 * eventually picks it up.
 */
import type { ImportJob } from "@/app/generated/prisma/client";
import { ExtractError, MAX_DURATION_SECONDS, validateSourceUrl } from "@/lib/extract";
import type { QueuedImportBody } from "@/lib/import-pipeline";
import { prisma } from "@/lib/prisma";
import { reciterIsResolvable } from "@/lib/reciter-resolve";
import { formatDuration } from "@/lib/upload-limits";
import { youtubePreview } from "@/lib/youtube-api";
import { kickWorker } from "@/lib/kick-worker";
import { findTrackFromSource } from "@/lib/source-lookup";
import { expandShareLink } from "@/lib/instagram-share";

export type QueueResult =
  | { ok: true; job: ImportJob }
  | { ok: false; error: string; status: number };

export async function queueImport(body: QueuedImportBody): Promise<QueueResult> {
  const { url, reciterId, reciterName, ...options } = body;

  let sourceUrl: string;
  try {
    sourceUrl = validateSourceUrl(await expandShareLink(url));
  } catch (err) {
    return {
      ok: false,
      error: err instanceof ExtractError ? err.message : "Invalid link",
      status: 400,
    };
  }

  const existingTrack = await findTrackFromSource(sourceUrl);
  if (existingTrack) {
    return { ok: false, error: "That link is already in your library.", status: 409 };
  }

  if (!(await reciterIsResolvable(reciterId, reciterName))) {
    return { ok: false, error: "Pick an existing reciter or enter a new name.", status: 400 };
  }

  const existingJob = await prisma.importJob.findUnique({
    where: { sourceUrl },
    select: { status: true },
  });
  if (existingJob && (existingJob.status === "queued" || existingJob.status === "claimed")) {
    return { ok: false, error: "That link is already queued.", status: 409 };
  }

  // The one thing worth reaching out for before queueing: it makes the job
  // legible on the phone immediately, and it is the only check here that can
  // catch an over-long video without a download. Never fatal — see
  // youtubePreview for why a missing preview isn't a reason to refuse.
  const preview = await youtubePreview(sourceUrl);

  if (preview?.durationSeconds && preview.durationSeconds > MAX_DURATION_SECONDS) {
    return {
      ok: false,
      error: `That video is ${formatDuration(preview.durationSeconds)} — longer than the ${formatDuration(
        MAX_DURATION_SECONDS,
      )} import limit.`,
      status: 400,
    };
  }

  // Spread rather than assigned, so a retry that couldn't reach the API keeps
  // the preview the first attempt managed to store instead of blanking it.
  const previewFields = preview
    ? {
        previewTitle: preview.title,
        previewChannel: preview.channel,
        previewThumbnailUrl: preview.thumbnailUrl,
        previewDurationSeconds: preview.durationSeconds,
      }
    : {};

  // A retry (existingJob.status === "failed") resets the same row rather than
  // adding a second one — sourceUrl is unique for exactly this reason.
  const job = await prisma.importJob.upsert({
    where: { sourceUrl },
    create: { sourceUrl, reciterId, reciterName, options, ...previewFields },
    update: {
      reciterId,
      reciterName,
      options,
      status: "queued",
      claimedAt: null,
      error: null,
      trackId: null,
      ...previewFields,
    },
  });

  await kickWorker();
  return { ok: true, job };
}
