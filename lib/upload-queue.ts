/**
 * Queueing an upload whose bytes are already in storage.
 *
 * Shared by the multipart route (the VM staged the file itself) and the direct
 * route (the phone PUT it to R2), so both reach the worker in the same shape —
 * the same reason lib/import-queue.ts exists for links.
 */
import type { ImportJob } from "@/app/generated/prisma/client";
import { kickWorker } from "@/lib/kick-worker";
import { prisma } from "@/lib/prisma";
import { reciterIsResolvable } from "@/lib/reciter-resolve";
import { deleteObject } from "@/lib/storage";
import type { UploadBody } from "@/lib/upload-pipeline";

export class UploadQueueError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * Creates the job for a staged file and starts the worker.
 *
 * The reciter is checked here, before the job exists, as `queueImport` does
 * for a link: a queued upload used to skip it, so a reciter that couldn't be
 * resolved was only found out by the worker, after the wait. On refusal the
 * staged file is deleted — nothing will ever point at it.
 */
export async function queueStagedUpload(
  uploadKey: string,
  uploadName: string,
  body: UploadBody,
): Promise<ImportJob> {
  if (!(await reciterIsResolvable(body.reciterId, body.reciterName))) {
    await deleteObject(uploadKey).catch(() => {});
    throw new UploadQueueError("Pick an existing reciter or enter a new name.", 400);
  }

  let job: ImportJob;
  try {
    job = await prisma.importJob.create({
      data: {
        uploadKey,
        uploadName,
        reciterId: body.reciterId ?? null,
        reciterName: body.reciterName ?? null,
        options: body,
      },
    });
  } catch (err) {
    await deleteObject(uploadKey).catch(() => {});
    throw err;
  }

  await kickWorker();
  return job;
}
