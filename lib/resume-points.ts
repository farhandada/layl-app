import { prisma } from "@/lib/prisma";

/**
 * Forgets every account's place in a recitation: an edit moves the audio
 * under it. Writes only; nobody's place is read (CLAUDE.md, the owner reads
 * no one's listening).
 */
export async function clearResumePoints(trackId: string): Promise<void> {
  await prisma.trackState.updateMany({
    // A place goes back to the start (0), never to null: null means heard
    // to the end, and the reciter page's Continue would skip it.
    where: { trackId, resumePositionSeconds: { not: null } },
    data: { resumePositionSeconds: 0 },
  });
}
