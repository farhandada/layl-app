import { NextResponse } from "next/server";
import { ExtractError, MAX_DURATION_SECONDS, validateSourceUrl } from "@/lib/extract";
import { QueuedImportBody } from "@/lib/import-pipeline";
import { prisma } from "@/lib/prisma";
import { reciterIsResolvable } from "@/lib/reciter-resolve";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { formatDuration } from "@/lib/upload-limits";
import { youtubePreview } from "@/lib/youtube-api";

/**
 * Queuing is a database write, not a download — cheap enough that uploads'
 * limit is a reasonable ceiling rather than imports' tighter one.
 */
const QUEUE_LIMIT = 20;
const QUEUE_WINDOW_SECONDS = 60 * 10;

/**
 * Adds a link to the queue a worker on a residential connection will drain.
 * See ImportJob in prisma/schema.prisma for why this exists instead of
 * running the import here: YouTube challenges every yt-dlp call — probe,
 * detection and download alike — from Render's datacenter IP.
 *
 * Everything checkable without touching the source runs here, the same as
 * the direct import route, so a doomed request fails on the phone instantly
 * instead of after the worker eventually gets to it.
 */
export async function POST(req: Request) {
  const limit = rateLimit(clientKey(req), QUEUE_LIMIT, QUEUE_WINDOW_SECONDS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many imports queued. Try again in a few minutes." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  const parsed = QueuedImportBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  const { url, reciterId, reciterName, ...options } = parsed.data;

  let sourceUrl: string;
  try {
    sourceUrl = validateSourceUrl(url);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof ExtractError ? err.message : "Invalid link" },
      { status: 400 },
    );
  }

  const existingTrack = await prisma.track.findFirst({
    where: { sourceUrl },
    select: { id: true },
  });
  if (existingTrack) {
    return NextResponse.json(
      { error: "That link is already in your library." },
      { status: 409 },
    );
  }

  if (!(await reciterIsResolvable(reciterId, reciterName))) {
    return NextResponse.json(
      { error: "Pick an existing reciter or enter a new name." },
      { status: 400 },
    );
  }

  const existingJob = await prisma.importJob.findUnique({
    where: { sourceUrl },
    select: { status: true },
  });
  if (existingJob && (existingJob.status === "queued" || existingJob.status === "claimed")) {
    return NextResponse.json({ error: "That link is already queued." }, { status: 409 });
  }

  // The one thing worth reaching out for before queueing: it makes the job
  // legible on the phone immediately, and it is the only check here that can
  // catch an over-long video without a download. Never fatal — see
  // youtubePreview for why a missing preview isn't a reason to refuse.
  const preview = await youtubePreview(sourceUrl);

  if (preview?.durationSeconds && preview.durationSeconds > MAX_DURATION_SECONDS) {
    return NextResponse.json(
      {
        error: `That video is ${formatDuration(preview.durationSeconds)} — longer than the ${formatDuration(
          MAX_DURATION_SECONDS,
        )} import limit.`,
      },
      { status: 400 },
    );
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

  return NextResponse.json({ ok: true, job });
}

/** Recent queue state, for the Add form to show what's pending or failed. */
export async function GET() {
  const jobs = await prisma.importJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json({ jobs });
}

/** Drops a job that hasn't been claimed yet — a queued mistake, or a failure the user won't retry. */
export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const job = await prisma.importJob.findUnique({ where: { id } });
  if (!job) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (job.status === "claimed") {
    return NextResponse.json(
      { error: "A worker is already fetching this one — wait for it to finish." },
      { status: 409 },
    );
  }

  await prisma.importJob.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
