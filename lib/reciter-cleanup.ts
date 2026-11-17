/**
 * Removing reciter profiles that no longer have any recitations.
 *
 * Reciter records are created automatically during import, so an empty one is
 * an artefact rather than something curated — deleting the last recitation by
 * someone should not leave their profile behind cluttering the grid. Hard
 * delete rather than archive for the same reason: there's nothing in an
 * auto-created profile worth preserving, and re-importing recreates it.
 *
 * A curated photo is the one exception, so a profile that has one is kept.
 */
import { prisma } from "@/lib/prisma";
import { deleteObject, storageKeyFor } from "@/lib/storage";

async function removeReciter(id: string, photoUrl: string | null): Promise<void> {
  // deleteMany, so a reciter another request already removed is not an error.
  const { count } = await prisma.reciter.deleteMany({ where: { id } });
  if (count === 0) return;

  // Only clean up an uploaded photo; a file dropped into public/reciters/ is
  // the user's and stays put.
  const key = storageKeyFor(photoUrl);
  if (key) {
    await deleteObject(key).catch((err) => {
      console.error(`failed to delete reciter photo ${key}`, err);
    });
  }
}

/**
 * Deletes the reciter if that was their last recitation.
 * Returns the name when one was removed, so callers can report it.
 */
export async function pruneReciterIfOrphaned(
  reciterId: string,
): Promise<string | null> {
  const reciter = await prisma.reciter.findUnique({
    where: { id: reciterId },
    select: {
      id: true,
      name: true,
      photoUrl: true,
      _count: { select: { tracks: true } },
    },
  });

  if (!reciter || reciter._count.tracks > 0) return null;

  await removeReciter(reciter.id, reciter.photoUrl);
  return reciter.name;
}

/** Every reciter with no recitations — for clearing out pre-existing ones. */
export async function findOrphanedReciters() {
  return prisma.reciter.findMany({
    where: { tracks: { none: {} } },
    select: { id: true, name: true, photoUrl: true },
    orderBy: { name: "asc" },
  });
}

/**
 * Removes all reciters with no recitations.
 * `dryRun` reports what would go without touching anything.
 */
export async function pruneAllOrphanedReciters({
  dryRun = false,
}: { dryRun?: boolean } = {}): Promise<string[]> {
  const orphans = await findOrphanedReciters();
  if (dryRun) return orphans.map((r) => r.name);

  for (const orphan of orphans) {
    await removeReciter(orphan.id, orphan.photoUrl);
  }
  return orphans.map((r) => r.name);
}
