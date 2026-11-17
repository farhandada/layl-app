import { prisma } from "@/lib/prisma";
import { canonicalSourceUrl, sourceKey, sourceKeyNeedle } from "@/lib/source-url";

/**
 * The first track (by where it starts in the source) that came from the same
 * video as `url`, however either link was spelled.
 *
 * New links are stored canonical (lib/source-url.ts), but every one stored
 * before Nov 2026 kept the tracking tag it was pasted with, and rewriting
 * them is a production write for no other gain. So this narrows by the
 * video's id with `contains` and lets `sourceKey` decide.
 */
export async function findTrackFromSource(url: string) {
  const canonical = canonicalSourceUrl(url);
  const key = sourceKey(canonical);
  const exact = await prisma.track.findFirst({
    where: { sourceUrl: canonical },
    select: { id: true, title: true },
    orderBy: { sourceStartSeconds: "asc" },
  });
  if (exact || !key) return exact;

  const candidates = await prisma.track.findMany({
    where: { sourceUrl: { contains: sourceKeyNeedle(key) } },
    select: { id: true, title: true, sourceUrl: true },
    orderBy: { sourceStartSeconds: "asc" },
    take: 20,
  });
  const hit = candidates.find((t) => t.sourceUrl && sourceKey(t.sourceUrl) === key);
  return hit ? { id: hit.id, title: hit.title } : null;
}
