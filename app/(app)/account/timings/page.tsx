import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import TimingReview from "@/components/timing-review";
import { currentAccount } from "@/lib/account";
import { getMostPlayedTracks } from "@/lib/queries";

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
  const tracks = await getMostPlayedTracks(20);
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Check timings</h1>
      <TimingReview tracks={tracks} />
    </div>
  );
}
