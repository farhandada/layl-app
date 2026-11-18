import { prisma } from "@/lib/prisma";

/**
 * How long a claim may go without a result before it is called abandoned.
 *
 * Longer than the Actions drainer's own 45-minute `timeout-minutes`. At 30 it
 * was shorter, so a job still legitimately running on Actions could be taken
 * by the Mac's drainer. And a stale claim used to be re-run, so a job that
 * always outlived its timeout was claimed and killed forever, showing
 * "Fetching now…" with no Remove button. Now it is failed with a reason, and
 * Retry on the phone re-queues it.
 */
/**
 * Past the worker's own 100-minute timeout (.github/workflows/import-worker.yml),
 * so a job still being worked on is never called abandoned under it.
 */
export const STALE_CLAIM_MINUTES = 110;

/**
 * Fails every claim older than STALE_CLAIM_MINUTES, saying why.
 *
 * Run by the worker before it claims, and — since Nov 2026 — by the Add
 * screen's own poll. Until then only a *later* worker run did it, and with the
 * cron 4 to 10 hours apart a runner killed mid-job left the row on
 * "Listening and filing it now…" with no buttons, and everything queued
 * behind it waiting, for that long.
 */
export async function failAbandoned(): Promise<number> {
  const staleCutoff = new Date(Date.now() - STALE_CLAIM_MINUTES * 60_000);
  const { count } = await prisma.importJob.updateMany({
    where: { status: "claimed", claimedAt: { lt: staleCutoff } },
    data: {
      status: "failed",
      error:
        `A worker started this but stopped without finishing (over ${STALE_CLAIM_MINUTES} ` +
        "minutes with no result) — usually the machine going to sleep. Retry to queue it again.",
    },
  });
  return count;
}
