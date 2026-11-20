/**
 * Discover's own, so the tab doesn't flash Home's skeleton (the group's
 * fallback) on the way to a screen that looks nothing like it. Dark and
 * nearly empty, which is what the feed is before its first passage draws.
 */
export default function DiscoverLoading() {
  return <div className="fixed inset-0 z-20 bg-bg" aria-busy="true" />;
}
