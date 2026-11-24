import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { QueuedImportBody } from "@/lib/import-pipeline";
import { queueImport } from "@/lib/import-queue";
import { prisma } from "@/lib/prisma";
import { deleteObject, getObject, objectSize } from "@/lib/storage";
import { kickWorker } from "@/lib/kick-worker";
import { failAbandoned } from "@/lib/abandoned-jobs";
import { clientKey, rateLimit } from "@/lib/rate-limit";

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
 * detection and download alike — from the deployed instance's datacenter IP.
 *
 * Everything checkable without touching the source runs here, the same as
 * the direct import route, so a doomed request fails on the phone instantly
 * instead of after the worker eventually gets to it.
 */
export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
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

  const result = await queueImport(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, job: result.job });
}

/**
 * Recent queue state, for the Add screen's list of what's pending, failed or
 * just finished.
 *
 * A finished job carries what it made, so the list can say "Added" with a tap
 * through to the track — or "Waiting for you" when it landed as a draft —
 * rather than the row silently vanishing, which is all it used to do. Done
 * rows older than a day are left out: by then they've been seen or don't
 * matter, and they'd bury what's still outstanding.
 */
const DONE_SHOWN_FOR_MS = 24 * 60 * 60 * 1000;

export async function GET(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  // The phone's poll is what notices a dead claim now, not only the next
  // worker run — see lib/abandoned-jobs.ts. If one died with others queued
  // behind it, a fresh run is started for them.
  if ((await failAbandoned()) > 0) {
    const waiting = await prisma.importJob.count({ where: { status: "queued" } });
    if (waiting > 0) await kickWorker();
  }

  const jobs = await prisma.importJob.findMany({
    where: {
      OR: [
        { status: { not: "done" } },
        { updatedAt: { gte: new Date(Date.now() - DONE_SHOWN_FOR_MS) } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  const trackIds = jobs.map((j) => j.trackId).filter((id): id is string => Boolean(id));
  const tracks = trackIds.length
    ? await prisma.track.findMany({
        where: { id: { in: trackIds } },
        select: {
          id: true,
          title: true,
          reciterId: true,
          publishedAt: true,
          needsReview: true,
          originalAudioUrl: true,
        },
      })
    : [];
  const byId = new Map(tracks.map((t) => [t.id, t]));

  // Whether Retry can do anything. A link always can; an upload only while
  // its staged file is kept — the worker deletes it after a refusal (not
  // recitation, too long, unreadable), and offering Retry there led straight
  // to "upload it again". One HEAD per failed upload, of which there are few.
  const retryable = new Map<string, boolean>();
  await Promise.all(
    jobs
      .filter((j) => j.status === "failed")
      .map(async (j) => {
        retryable.set(j.id, j.uploadKey ? (await objectSize(j.uploadKey).catch(() => null)) !== null : true);
      }),
  );

  return NextResponse.json({
    jobs: jobs.map((j) => {
      const track = j.trackId ? byId.get(j.trackId) : undefined;
      return {
        ...j,
        retryable: retryable.get(j.id) ?? false,
        track: track
          ? {
              title: track.title,
              reciterId: track.reciterId,
              draft: track.publishedAt === null,
              needsReview: track.needsReview,
              // An original is kept only once something was cut, by the
              // import's own cleanup or by hand — worth a look either way.
              cut: track.originalAudioUrl !== null,
            }
          : null,
      };
    }),
  });
}

/**
 * Puts a failed job back in the queue.
 *
 * A link can always be retried — the link is the job. An upload only while its
 * staged file is still there: the worker keeps it after a failure that says
 * nothing about the audio and deletes it after a refusal, so a refused upload
 * answers "upload it again" here rather than queueing a job doomed to read
 * "no longer in storage" in an hour's time.
 */
export async function PATCH(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const job = await prisma.importJob.findUnique({ where: { id } });
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (job.status !== "failed") {
    return NextResponse.json({ error: "Only a failed import can be retried." }, { status: 409 });
  }
  if (job.uploadKey) {
    const staged = await getObject(job.uploadKey).catch(() => null);
    if (!staged) {
      return NextResponse.json(
        { error: "The uploaded file wasn't kept after this failure — upload it again." },
        { status: 410 },
      );
    }
    await staged.stream.cancel().catch(() => {});
  }

  const updated = await prisma.importJob.update({
    where: { id },
    data: { status: "queued", error: null, claimedAt: null },
  });
  await kickWorker();
  return NextResponse.json({ ok: true, job: updated });
}

/**
 * Drops a job no worker is on — a queued mistake, or a failure the user won't
 * retry — and its staged upload with it. Leaving that object behind kept it
 * counted against the storage quota with nothing pointing at it.
 */
export async function DELETE(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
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

  // Conditional on the status read above still holding: a worker claiming
  // the job in between used to have its row and staged file deleted mid-run.
  const removed = await prisma.importJob.deleteMany({
    where: { id, status: { not: "claimed" } },
  });
  if (removed.count === 0) {
    return NextResponse.json(
      { error: "A worker just started on this one — wait for it to finish." },
      { status: 409 },
    );
  }
  if (job.uploadKey) {
    await deleteObject(job.uploadKey).catch((err) => {
      console.error(`[import-jobs] could not delete staged file ${job.uploadKey}`, err);
    });
  }
  return NextResponse.json({ ok: true });
}
