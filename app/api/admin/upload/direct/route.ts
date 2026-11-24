import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { shouldQueueWork } from "@/lib/detect-audio";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import {
  accountForStagedObject,
  deleteObject,
  directUploadAvailable,
  presignPut,
  StorageQuotaExceededError,
} from "@/lib/storage";
import { AUDIO_TYPES } from "@/lib/upload-pipeline";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  ALLOWED_UPLOAD_VIDEO_EXTENSIONS,
  MAX_UPLOAD_BYTES,
} from "@/lib/upload-limits";
import { readUploadOptions } from "@/lib/upload-options";
import { queueStagedUpload, UploadQueueError } from "@/lib/upload-queue";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * An upload that goes phone → R2 without passing through this VM.
 *
 * Two calls around one PUT. `sign` checks what can be checked from the name
 * and size and hands back a presigned URL; the phone PUTs the file there with
 * a progress bar; `queue` counts what arrived against the quota and queues it
 * for the worker exactly as the multipart route does.
 *
 * `sign` answers `{ direct: false }` wherever this doesn't apply — local disk
 * in development, or a server that runs uploads inline rather than queueing
 * them — and the form falls back to the multipart route. It also falls back
 * if the PUT itself fails, which is what a bucket without a CORS rule for
 * this origin looks like from the browser: so this can ship before the rule
 * is set, and the old path carries everything until it is.
 *
 * Video is staged as video. The multipart route extracts the audio on the VM
 * before staging; here there is no VM in the path to do it, so the worker
 * extracts it after download (scripts/import-worker.ts).
 */

const SIGN_LIMIT = 30;
const SIGN_WINDOW_SECONDS = 60 * 10;

const ALLOWED = new Set<string>([
  ...ALLOWED_UPLOAD_EXTENSIONS,
  ...ALLOWED_UPLOAD_VIDEO_EXTENSIONS,
]);
const VIDEO_TYPES: Record<string, string> = {
  ".mov": "video/quicktime",
  ".mp4": "video/mp4",
  ".m4v": "video/x-m4v",
};
const STAGED_KEY = /^staging\/[0-9a-f-]{36}\.(mp3|m4a|aac|ogg|opus|wav|mov|mp4|m4v)$/;

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    if (body.step === "sign") return await sign(req, body);
    if (body.step === "queue") return await queue(body);
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return NextResponse.json({ error: err.message }, { status: 507 });
    }
    if (err instanceof UploadQueueError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
  return NextResponse.json({ error: "Unknown step" }, { status: 400 });
}

async function sign(req: Request, body: Record<string, unknown>) {
  if (!directUploadAvailable() || !(await shouldQueueWork())) {
    return NextResponse.json({ direct: false });
  }

  const limit = rateLimit(clientKey(req), SIGN_LIMIT, SIGN_WINDOW_SECONDS);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many uploads. Try again in a few minutes." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  const name = String(body.name ?? "");
  const size = Number(body.size);
  const ext = path.extname(name).toLowerCase();
  if (!ALLOWED.has(ext)) {
    return NextResponse.json({ error: `Can't take a ${ext ? ext.slice(1).toUpperCase() : "file with no extension"} file. Use MP3, M4A, AAC, OGG, OPUS or WAV, or a MOV or MP4 video. From Voice Memos, Share then Save to Files gives an M4A.` }, { status: 400 });
  }
  if (!Number.isInteger(size) || size <= 0) {
    return NextResponse.json({ error: "Choose an audio file" }, { status: 400 });
  }
  if (size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024}MB).` },
      { status: 413 },
    );
  }

  const key = `staging/${randomUUID()}${ext}`;
  const contentType = AUDIO_TYPES[ext] ?? VIDEO_TYPES[ext] ?? "application/octet-stream";
  const url = await presignPut(key, size, contentType);
  return NextResponse.json({ direct: true, key, url, contentType });
}

/**
 * Queue calls still running, by staged key.
 *
 * The check for an existing job below covers a retry that arrives after the
 * first call finished; this covers one that arrives while it is still running
 * — both would pass the check, reserve the bytes twice and file the
 * recitation twice. A unique index on `ImportJob.uploadKey` would be the
 * database's answer, but its migration fails the container's start if
 * production already holds a duplicate, and this app is one process on one
 * VM, so waiting in memory for the first call is enough.
 */
const queuing = new Map<string, Promise<NextResponse>>();

async function queue(body: Record<string, unknown>) {
  const key = String(body.key ?? "");
  if (!STAGED_KEY.test(key)) {
    return NextResponse.json({ error: "Invalid upload" }, { status: 400 });
  }

  const prior = queuing.get(key);
  const run = (async () => {
    if (prior) await prior.catch(() => {});
    return queueOnce(key, body);
  })();
  queuing.set(key, run);
  try {
    return await run;
  } finally {
    if (queuing.get(key) === run) queuing.delete(key);
  }
}

async function queueOnce(key: string, body: Record<string, unknown>) {
  // Asked again for a file already queued: the phone retries this step when
  // the first answer is lost to a dropped connection, and the first may well
  // have landed. Answer with that job rather than reserving the bytes twice
  // and filing the recitation twice.
  const already = await prisma.importJob.findFirst({ where: { uploadKey: key } });
  if (already) return NextResponse.json({ queued: true, job: already }, { status: 202 });

  // Counted before anything can turn it away: deleteObject releases the
  // bytes it removes, and releasing bytes never reserved — a refusal over
  // the options came first — drifted the quota low.
  const size = await accountForStagedObject(key);
  if (size === null) {
    return NextResponse.json(
      { error: "The file didn't finish uploading — try again." },
      { status: 400 },
    );
  }

  const options = (body.options ?? {}) as Record<string, unknown>;
  const read = readUploadOptions((k) => options[k]);
  if (!read.ok) {
    await deleteObject(key).catch(() => {});
    return NextResponse.json({ error: read.error }, { status: 400 });
  }

  const job = await queueStagedUpload(key, String(body.name ?? "") || path.basename(key), {
    ...read.options,
    ext: path.extname(key),
  });
  return NextResponse.json({ queued: true, job }, { status: 202 });
}
