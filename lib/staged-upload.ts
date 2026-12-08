/**
 * What a file put straight into storage may be, and whether one waiting
 * there still belongs to anything.
 *
 * Two routes sign such a PUT: the owner's upload (app/api/admin/upload/direct)
 * and a tester's sent file (app/api/link-requests/file). One copy of the
 * extension list, the key's shape and the content type, so neither drifts.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { AUDIO_TYPES } from "@/lib/upload-pipeline";
import { ALLOWED_UPLOAD_EXTENSIONS, ALLOWED_UPLOAD_VIDEO_EXTENSIONS } from "@/lib/upload-limits";

const ALLOWED = new Set<string>([...ALLOWED_UPLOAD_EXTENSIONS, ...ALLOWED_UPLOAD_VIDEO_EXTENSIONS]);
const VIDEO_TYPES: Record<string, string> = {
  ".mov": "video/quicktime",
  ".mp4": "video/mp4",
  ".m4v": "video/x-m4v",
};

export const STAGED_KEY = /^staging\/[0-9a-f-]{36}\.(mp3|m4a|aac|ogg|opus|wav|mov|mp4|m4v)$/;

/** The file's extension when it is one an upload may have, else null. */
export function stagedExtension(name: string): string | null {
  const ext = path.extname(name).toLowerCase();
  return ALLOWED.has(ext) ? ext : null;
}

export function newStagedKey(ext: string): string {
  return `staging/${randomUUID()}${ext}`;
}

export function stagedContentType(ext: string): string {
  return AUDIO_TYPES[ext] ?? VIDEO_TYPES[ext] ?? "application/octet-stream";
}

/**
 * Whether anything still answers for a staged object: a job, or a tester's
 * file waiting for the owner's tap. The worker's sweep deletes what nothing
 * answers for after a day (sweepUnaccountedStaging), and a tester's file
 * waits for the owner far longer than that with no job at all.
 */
export async function stagedKeyIsReferenced(key: string): Promise<boolean> {
  const [job, request] = await Promise.all([
    prisma.importJob.findFirst({ where: { uploadKey: key }, select: { id: true } }),
    prisma.linkRequest.findFirst({ where: { uploadKey: key, status: "sent" }, select: { id: true } }),
  ]);
  return Boolean(job || request);
}
