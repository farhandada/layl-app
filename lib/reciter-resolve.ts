/**
 * Turning the reciter fields of an import or upload into a reciter row.
 *
 * Shared by both intake routes rather than written twice: they had the same
 * upsert in two places, and the honorific below is exactly the kind of rule
 * that would have been added to one of them and not the other.
 */
import { honorificInFrontOf, isCanonicalHonorific, splitHonorific } from "@/lib/honorifics";
import { prisma } from "@/lib/prisma";

/**
 * Whether these fields name a reciter, without creating one.
 *
 * Split from the creation below so a request that is going to be refused —
 * a dead link, or a recording that turns out not to be recitation — doesn't
 * leave a reciter profile behind it. Creating on the way past is how the
 * database filled up with junk profiles in the first place, and one attached to
 * no tracks is invisible to the pruning in lib/reciter-cleanup.ts, which only
 * runs when a track is deleted.
 */
export async function reciterIsResolvable(
  id?: string,
  name?: string,
): Promise<boolean> {
  if (id) {
    const existing = await prisma.reciter.findUnique({
      where: { id },
      select: { id: true },
    });
    return existing !== null;
  }
  return Boolean(name);
}

/**
 * Creates the reciter if needed. Only called once the import will go through.
 *
 * The honorific is written on creation and never on update. An existing
 * reciter's title may have been chosen by hand on their page, and a caption is
 * not grounds to overwrite that — the import form offers the difference as a
 * tap instead. On creation there is nothing to overwrite, and the alternative
 * is the schema default, which is a guess of its own.
 *
 * `honorific` is what detection read out of the source and the user then
 * confirmed; it is checked against the canonical list rather than trusted,
 * since it arrives as a string in a request body. A value that isn't one falls
 * through to the name — silently, because this runs after the download and the
 * recitation check, and failing a finished import over a cosmetic field would
 * throw away the expensive part of the work.
 */
export async function resolveReciter(
  id?: string,
  name?: string,
  honorific?: string,
): Promise<{ id: string; created: boolean } | null> {
  if (id) {
    const found = await prisma.reciter.findUnique({ where: { id }, select: { id: true } });
    return found ? { id: found.id, created: false } : null;
  }
  if (name) {
    // A title typed into the name box belongs in the honorific field, the same
    // rule app/api/reciters/[id]/route.ts applies on edit. Doing it here as
    // well is what keeps "Sheikh Fulan" and "Fulan" from becoming two rows,
    // since the upsert keys on the name.
    const { name: clean } = splitHonorific(name);
    const title =
      honorific && isCanonicalHonorific(honorific)
        ? honorific
        : honorificInFrontOf(name);

    // Looked up first so the caller knows whether this run made the profile:
    // a failed import takes back only a reciter it created
    // (lib/pipeline-rollback.ts). Still an upsert after, for the race.
    const existing = await prisma.reciter.findUnique({
      where: { name: clean },
      select: { id: true },
    });
    if (existing) return { id: existing.id, created: false };

    const made = await prisma.reciter.upsert({
      where: { name: clean },
      create: { name: clean, ...(title ? { honorific: title } : {}) },
      update: {},
      select: { id: true },
    });
    return { id: made.id, created: true };
  }
  return null;
}
