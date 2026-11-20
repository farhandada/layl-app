import DiscoverFeed from "@/components/discover-feed";

/**
 * Discover, the middle tab: a swipe feed of short passages
 * (components/discover-feed.tsx).
 *
 * Nothing is fetched here, on purpose. The feed's passages and their audio
 * are held by the browser (lib/clip-audio.ts) and are usually already there
 * when the tab is tapped; a server round trip in front of the screen was the
 * wait between the tap and the first sound.
 */
export default function DiscoverPage() {
  return <DiscoverFeed />;
}
