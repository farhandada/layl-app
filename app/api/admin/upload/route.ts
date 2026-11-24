import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { shouldQueueWork } from "@/lib/detect-audio";
import { AUDIO_TYPES, runUploadPipeline } from "@/lib/upload-pipeline";
import { readUploadOptions } from "@/lib/upload-options";
import { queueStagedUpload, UploadQueueError } from "@/lib/upload-queue";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { putObject, StorageQuotaExceededError } from "@/lib/storage";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  ALLOWED_UPLOAD_VIDEO_EXTENSIONS,
  MAX_UPLOAD_BYTES,
} from "@/lib/upload-limits";
import { AudioExtractionError, extractAudioTrack } from "@/lib/video-audio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const ALLOWED_EXT = new Set<string>(ALLOWED_UPLOAD_EXTENSIONS);
const ALLOWED_VIDEO_EXT = new Set<string>(ALLOWED_UPLOAD_VIDEO_EXTENSIONS);

/** Uploads are slow and large; this is well above any human pace. */
const UPLOAD_LIMIT = 20;
const UPLOAD_WINDOW_SECONDS = 60 * 10;

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const limit = rateLimit(clientKey(req), UPLOAD_LIMIT, UPLOAD_WINDOW_SECONDS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many uploads. Try again in a few minutes." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    return await handleUpload(req);
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return NextResponse.json({ error: err.message }, { status: 507 });
    }
    throw err;
  }
}

async function handleUpload(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a file upload" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose an audio file" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024}MB).` },
      { status: 413 },
    );
  }

  const incomingExt = path.extname(file.name).toLowerCase();
  const isVideo = ALLOWED_VIDEO_EXT.has(incomingExt);
  if (!ALLOWED_EXT.has(incomingExt) && !isVideo) {
    return NextResponse.json(
      { error: `Can't take a ${incomingExt ? incomingExt.slice(1).toUpperCase() : "file with no extension"} file. Use MP3, M4A, AAC, OGG, OPUS or WAV, or a MOV or MP4 video. From Voice Memos, Share then Save to Files gives an M4A.` },
      { status: 400 },
    );
  }

  /**
   * Optional, as it is for a queued link. An upload with no title is one the
   * recitation itself names: lib/upload-pipeline.ts runs the detection chain
   * and files what it finds, or sends the track to Needs tagging saying
   * nothing. Required here until Oct 2026, which meant waiting on the form's
   * own detection before the file could even be sent.
   */
  const title = String(form.get("title") ?? "").trim();

  let buffer: Buffer = Buffer.from(await file.arrayBuffer());
  // A screen recording is the only way to capture recitation that plays back
  // in another app with no way to save the audio out of it. Extracted once,
  // here, before staging or the pipeline sees it, so both the inline path and
  // the queued worker only ever handle plain audio the same as any other
  // upload.
  let ext = incomingExt;
  if (isVideo) {
    try {
      buffer = await extractAudioTrack(buffer);
    } catch (err) {
      if (err instanceof AudioExtractionError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
    ext = ".m4a";
  }

  const read = readUploadOptions((key) => form.get(key));
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
  const parsedBody = { ...read.options, title: title || undefined, ext };

  // Whisper decides where this runs, exactly as it does for a link. Without it
  // the recitation gate can't be asked, and an upload that can't be checked
  // would have to be refused — so on the deployed instance every upload would
  // be a refusal. Staging the bytes and queueing them keeps the phone useful:
  // the worker, on a machine that can transcribe, does the checking and the
  // filing with the identical pipeline.
  //
  // The file goes to storage *before* the job row exists, so a job never points
  // at bytes that aren't there. The reverse order leaves the worker claiming
  // jobs it can't run.
  if (await shouldQueueWork()) {
    const uploadKey = `staging/${randomUUID()}${ext}`;
    await putObject(uploadKey, buffer, AUDIO_TYPES[ext] ?? "application/octet-stream");
    let job;
    try {
      job = await queueStagedUpload(uploadKey, file.name, parsedBody);
    } catch (err) {
      if (err instanceof UploadQueueError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
    // 202: taken, not done.
    return NextResponse.json({ queued: true, job }, { status: 202 });
  }

  const result = await runUploadPipeline(buffer, parsedBody);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(result);
}
