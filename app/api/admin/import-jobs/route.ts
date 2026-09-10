import { NextResponse } from "next/server";
import { QueuedImportBody } from "@/lib/import-pipeline";
import { queueImport } from "@/lib/import-queue";
import { prisma } from "@/lib/prisma";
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
