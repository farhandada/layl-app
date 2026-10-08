import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { shouldQueueWork } from "@/lib/detect-audio";
import { AUDIO_TYPES, runUploadPipeline } from "@/lib/upload-pipeline";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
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
      { error: `Unsupported file type "${incomingExt || "unknown"}".` },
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

  const surahNumberRaw = String(form.get("surahNumber") ?? "").trim();
  const surahNumber = surahNumberRaw ? Number(surahNumberRaw) : null;
  if (
    surahNumber !== null &&
    (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114)
  ) {
    return NextResponse.json(
      { error: "Surah number must be between 1 and 114." },
      { status: 400 },
    );
  }

  const parseAyah = (key: string): number | null => {
    const raw = String(form.get(key) ?? "").trim();
    if (!raw) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 286 ? n : null;
  };
  const { ayahStart, ayahEnd } = normalizeAyahRange(
    parseAyah("ayahStart"),
    parseAyah("ayahEnd"),
  );

  /**
   * Every Al-Fatihah opening to cut out, as offsets in the uploaded file.
   *
   * Same contract as the import route: the Add form ran detection before this
   * was submitted, so it sends the ranges rather than making the server
   * transcribe the whole recording again to rediscover them. A Taraweeh
   * recording says Fatihah once per rakah, not once, hence a list.
   */
  const excludeRaw = String(form.get("excludeRanges") ?? "").trim();
  let excluding: { startSeconds: number; endSeconds: number }[] | null = null;
  if (excludeRaw) {
    try {
      const parsed = JSON.parse(excludeRaw) as unknown;
      if (Array.isArray(parsed)) {
        const ranges = parsed
          .map((r) => {
            const start = Number((r as Record<string, unknown>)?.startSeconds);
            const end = Number((r as Record<string, unknown>)?.endSeconds);
            return Number.isFinite(start) && Number.isFinite(end) && end > start
              ? { startSeconds: start, endSeconds: end }
              : null;
          })
          .filter((r): r is { startSeconds: number; endSeconds: number } => r !== null);
        if (ranges.length > 0) excluding = ranges;
      }
    } catch {
      // A malformed range means no cut rather than a failed upload.
    }
  }

  const splitOnUpload = String(form.get("splitOnUpload") ?? "") === "true";
  const combineRaw = String(form.get("combineContinuations") ?? "");
  const combineContinuations = combineRaw ? combineRaw === "true" : true;
  const trimSilenceRaw = String(form.get("trimSilence") ?? "");
  const trimSilence = trimSilenceRaw ? trimSilenceRaw === "true" : true;
  // Defaults true when absent, matching the schema: an older client that
  // doesn't send the field gets the behaviour it had before there was one.
  const analyzeAudioRaw = String(form.get("analyzeAudio") ?? "");
  const analyzeAudio = analyzeAudioRaw ? analyzeAudioRaw === "true" : true;

  const parsedBody = {
    title: title || undefined,
    reciterId: String(form.get("reciterId") ?? "").trim() || undefined,
    reciterName: String(form.get("reciterName") ?? "").trim() || undefined,
    surahName: String(form.get("surahName") ?? "").trim() || null,
    surahNumber,
    ayahStart,
    ayahEnd,
    excludeRanges: excluding,
    splitOnUpload,
    combineContinuations,
    trimSilence,
    analyzeAudio,
    ext,
  };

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

    const job = await prisma.importJob.create({
      data: {
        uploadKey,
        uploadName: file.name,
        reciterId: parsedBody.reciterId ?? null,
        reciterName: parsedBody.reciterName ?? null,
        options: parsedBody,
      },
    });

    // 202: taken, not done.
    return NextResponse.json({ queued: true, job }, { status: 202 });
  }

  const result = await runUploadPipeline(buffer, parsedBody);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(result);
}
