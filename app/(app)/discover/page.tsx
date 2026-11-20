import DiscoverFeed from "@/components/discover-feed";
import { getClipFeed } from "@/lib/clip-feed";

export const dynamic = "force-dynamic";

/**
 * Discover, the middle tab: a swipe feed of short passages
 * (components/discover-feed.tsx). `?t=<track>&a=<ayah>` opens it on one
 * passage, which is how Home's preview row hands a tap over.
 */
export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string; a?: string }>;
}) {
  const { t, a } = await searchParams;
  const ayah = Number(a);
  const clips = await getClipFeed({
    first: t ? { trackId: t, ayah: Number.isInteger(ayah) && ayah > 0 ? ayah : 1 } : undefined,
  });
  // Keyed on the passage asked for, so tapping a second preview from Home
  // starts the feed over on it rather than keeping the first one's state.
  return <DiscoverFeed key={`${t ?? ""}:${a ?? ""}`} initial={clips} />;
}
