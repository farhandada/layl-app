/**
 * What an import or upload has written so far, so a failure can take it back.
 *
 * Both pipelines resolve the reciter (an upsert, which can create one), then
 * store the cover, the audio and the original, and create the Track row last.
 * Anything that threw in between — a quota refusal on the third object, a
 * unique-key clash when the same link ran twice, a database blip — left the
 * stored objects counted against the quota with no row pointing at them, and
 * a newly typed reciter as an empty profile nothing ever prunes (pruning runs
 * on track delete). Each Retry leaked another copy. "A refused upload must
 * cost nothing but the refusal" (CLAUDE.md) holds for failures too, now.
 */
import { prisma } from "@/lib/prisma";
import { deleteObject, putObject, storageKeyFor } from "@/lib/storage";

export class PipelineRollback {
  private keys: string[] = [];
  private createdReciterId: string | null = null;

  /** putObject, remembered. */
  async put(key: string, body: Buffer, contentType: string): Promise<string> {
    const url = await putObject(key, body, contentType);
    this.remember(url);
    return url;
  }

  /** An object stored some other way (the split's pieces). */
  remember(url: string | null | undefined): void {
    const key = storageKeyFor(url ?? null);
    if (key) this.keys.push(key);
  }

  /** Only a reciter this run created is ever taken back. */
  reciter(resolved: { id: string; created: boolean }): void {
    if (resolved.created) this.createdReciterId = resolved.id;
  }

  /**
   * Deletes what was stored (releasing its quota) and the reciter this run
   * created, if it still has no recitation. Never throws: it runs on the way
   * out of a failure, and the original error is the one worth reporting.
   */
  async undo(): Promise<void> {
    for (const key of this.keys) {
      await deleteObject(key).catch((err) => {
        console.error(`rollback: failed to delete ${key}`, err);
      });
    }
    this.keys = [];
    if (this.createdReciterId) {
      // deleteMany with the condition in the query, so a recitation that
      // landed for this reciter meanwhile (another import) keeps it alive.
      await prisma.reciter
        .deleteMany({ where: { id: this.createdReciterId, tracks: { none: {} } } })
        .catch((err) => console.error("rollback: failed to remove reciter", err));
      this.createdReciterId = null;
    }
  }
}
