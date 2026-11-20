/**
 * Discover's address. Nothing is rendered here: the feed is drawn by
 * components/discover-host.tsx from the layout, so that opening the tab
 * never waits on this page being fetched. This exists so the address is a
 * real one — a reload or a link to /discover lands in the app.
 */
export default function DiscoverPage() {
  return null;
}
