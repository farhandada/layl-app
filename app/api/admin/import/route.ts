import { NextResponse } from "next/server";
import { whisperAvailable } from "@/lib/detect-audio";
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

  // Whisper decides where this runs. Without it the recitation gate can't be
  // asked, and an import that can't be checked is refused rather than waved
  // through — so on a server that has no whisper, every import would be a
  // refusal. The deployed instance is exactly that server: 512MB of RAM
  // against a measured 383MB for the smallest model worth using, beside Next
  // itself, which Render kills the moment it's allocated.
  //
  // Queueing instead of refusing keeps the phone useful. The worker on a
  // machine that *can* transcribe drains it, running the identical pipeline —
  // the same reason the queue exists for links Render's IP can't download.
  if (!(await whisperAvailable())) {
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
