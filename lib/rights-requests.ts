/**
 * "Is this yours?" (the owner's pick, Dec 10 2026): a reciter, or the channel
 * or masjid that posted a recording, asks for the credit to be changed or the
 * recitation taken down. Sent from the public page (app/claim) or from
 * Credits; read under Requests on Add (components/rights-requests.tsx).
 *
 * A reciter or a masjid has no Layl invite, which is why the form is public.
 * Public means a stranger can send it, so the route takes one small insert
 * and nothing else: the body is checked and the sender rate limited before
 * any query, and the link they typed is matched to recitations only when the
 * owner opens Requests (`matchRequest`).
 */
import { prisma } from "./prisma";
import { findTrackFromSource } from "./source-lookup";

export { ROLES, WANTS, ROLE_LABEL, WANTS_LABEL, RightsBody } from "./rights-form";

/**
 * What a "take down" marks, read by the two paths that publish: saving a
 * recitation's details (app/api/tracks/[id]) and a tester's auto-post
 * (lib/tester-post.ts). A source link covers every recitation cut from it.
 */
export function takenDownKey(track: { id: string; sourceUrl: string | null }): string {
  return track.sourceUrl ?? `track:${track.id}`;
}

export async function takenDown(track: { id: string; sourceUrl: string | null }): Promise<boolean> {
  const keys = [takenDownKey(track), `track:${track.id}`];
  return (await prisma.rightsRequest.count({ where: { takenDown: { in: keys } } })) > 0;
}

export type MatchedTrack = { id: string; title: string; reciterName: string; sourceUrl: string | null; published: boolean };

/** The recitations a request is about: the one Credits named, or every one cut from the link typed. */
export async function matchRequest(r: { link: string; trackId: string | null }): Promise<MatchedTrack[]> {
  const select = { id: true, title: true, sourceUrl: true, publishedAt: true, reciter: { select: { name: true } } } as const;
  let rows: { id: string; title: string; sourceUrl: string | null; publishedAt: Date | null; reciter: { name: string } }[] = [];
  if (r.trackId) {
    const one = await prisma.track.findUnique({ where: { id: r.trackId }, select });
    rows = one ? (one.sourceUrl ? await prisma.track.findMany({ where: { sourceUrl: one.sourceUrl }, select }) : [one]) : [];
  } else if (r.link) {
    // A Layl link names the recitation; anything else is their own video.
    const layl = r.link.match(/#track-([a-z0-9]+)|[?&]t(?:rack)?=([a-z0-9]+)/i);
    const viaLayl = layl ? await prisma.track.findUnique({ where: { id: layl[1] ?? layl[2] }, select }) : null;
    const found = viaLayl ?? (await findTrackFromSource(r.link.startsWith("http") ? r.link : `https://${r.link}`).catch(() => null));
    const first = found && (viaLayl ?? (await prisma.track.findUnique({ where: { id: found.id }, select })));
    if (first) rows = first.sourceUrl ? await prisma.track.findMany({ where: { sourceUrl: first.sourceUrl }, select }) : [first];
  }
  return rows.map((t) => ({ id: t.id, title: t.title, reciterName: t.reciter.name, sourceUrl: t.sourceUrl, published: t.publishedAt !== null }));
}

export type OpenRightsRequest = {
  id: string;
  createdAt: string;
  link: string;
  role: string;
  wants: string;
  account: string;
  email: string;
  tracks: MatchedTrack[];
};

/** What waits under Requests, newest first, each matched to its recitations. */
export async function openRightsRequests(): Promise<OpenRightsRequest[]> {
  const rows = await prisma.rightsRequest.findMany({ where: { doneAt: null }, orderBy: { createdAt: "desc" }, take: 30 });
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      link: r.link,
      role: r.role,
      wants: r.wants,
      account: r.account,
      email: r.email,
      tracks: await matchRequest(r),
    })),
  );
}

/**
 * Takes down every recitation a request matched: unpublished, not deleted.
 * The rows, files and timings stay, so it can be put back by hand, and the
 * marker (`takenDown`) keeps the two publishing paths from doing it by
 * accident. A copy someone already downloaded stays on their phone.
 */
export async function takeDown(id: string): Promise<{ count: number }> {
  const r = await prisma.rightsRequest.findUnique({ where: { id } });
  if (!r) return { count: 0 };
  const tracks = await matchRequest(r);
  if (tracks.length === 0) return { count: 0 };
  const key = takenDownKey(tracks[0]);
  const { count } = await prisma.$transaction(async (tx) => {
    const res = await tx.track.updateMany({ where: { id: { in: tracks.map((t) => t.id) } }, data: { publishedAt: null } });
    await tx.rightsRequest.update({ where: { id }, data: { takenDown: key, doneAt: new Date() } });
    return res;
  });
  return { count };
}
