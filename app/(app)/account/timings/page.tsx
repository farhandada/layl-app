import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import TimingReview from "@/components/timing-review";
import { currentAccount } from "@/lib/account";
import { getMostPlayedTracks, getTracksByIds } from "@/lib/queries";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Check timings · Layl" };

/**
 * Settings → Check timings: the owner hears each ayah exactly as the timeline
 * cuts it and says whether it starts right (TimingFeedback). Built Nov 2026
 * because "the highlight feels off" can't be fixed, and "Al-Isra 13 starts
 * late" can. Most-played first, since those are the ones read along with.
 */
export default async function TimingsPage() {
  if ((await currentAccount()).role !== "admin") notFound();
  const [tracks, flags] = await Promise.all([
    getMostPlayedTracks(20),
    // What a machine check flagged for a person to hear: TimingFeedback rows
    // with the verdict "check", written by `pnpm timings:flag`, replaced by
    // the owner's own verdict once judged.
    prisma.timingFeedback.findMany({ where: { verdict: "check" }, select: { trackId: true, ayah: true } }),
  ]);
  const toCheck = new Map<string, number[]>();
  for (const f of flags) toCheck.set(f.trackId, [...(toCheck.get(f.trackId) ?? []), f.ayah]);
  const flaggedTracks = await getTracksByIds([...toCheck.keys()]);
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Check timings</h1>
      <TimingReview
        tracks={tracks}
        toCheck={flaggedTracks.map((t) => ({ track: t, ayat: toCheck.get(t.id) ?? [] }))}
      />
    </div>
  );
}
