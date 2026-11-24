import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { shouldQueueWork } from "@/lib/detect-audio";
import { queueImport } from "@/lib/import-queue";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import {
  ExtractError,
  ImportBody,
  ImportRejectedError,
  runImportPipeline,
  StorageQuotaExceededError,
} from "@/lib/import-pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Downloading + transcoding a long recitation takes a while.
export const maxDuration = 600;

/**
 * Tighter than uploads: an import spends a yt-dlp download and a transcode
 * per request, so this is the more expensive endpoint to have hammered.
 */
const IMPORT_LIMIT = 10;
const IMPORT_WINDOW_SECONDS = 60 * 10;

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const limit = rateLimit(clientKey(req), IMPORT_LIMIT, IMPORT_WINDOW_SECONDS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many imports. Try again in a few minutes." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  const parsed = ImportBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  // Whether this runs here or on the queue. Without whisper the recitation
  // gate can't be asked, and an import that can't be checked is refused rather
  // than waved through — so on a server with no whisper, every import would be
  // a refusal, and queueing keeps the phone useful instead.
  //
  // Queueing is also right where whisper *is* present but slow: the pipeline
  // takes minutes on a small shared vCPU, and an inline run holds the phone's
  // connection open for all of it. See shouldQueueWork.
  if (await shouldQueueWork()) {
    const queued = await queueImport(parsed.data);
    if (!queued.ok) {
      return NextResponse.json({ error: queued.error }, { status: queued.status });
    }
    // 202: taken, not done. The client says so rather than claiming a track
    // exists when what exists is a job.
    return NextResponse.json({ queued: true, job: queued.job }, { status: 202 });
  }

  try {
    const result = await runImportPipeline(parsed.data.url, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ImportRejectedError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof ExtractError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof StorageQuotaExceededError) {
      return NextResponse.json({ error: err.message }, { status: 507 });
    }
    console.error("import failed", err);
    return NextResponse.json({ error: "Import failed" }, { status: 500 });
  }
}
