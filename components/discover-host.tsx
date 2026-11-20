"use client";

import { usePathname } from "next/navigation";
import DiscoverFeed from "@/components/discover-feed";

/** Where the feed lives. The tab bar reads it to know a tap is for here. */
export const DISCOVER_PATH = "/discover";

/**
 * Draws Discover from the layout, whenever the address is its own — not as
 * a page that has to be fetched.
 *
 * Opening the tab used to be a navigation, and every screen in this app is
 * rendered on request: the tap asked the server for the page and the feed
 * appeared when it answered. Measured with the server held back two
 * seconds: 2,341 ms from the tap to the feed, and `/discover?_rsc` the one
 * thing asked for. On the owner's phone that was "2-3 seconds to open" (Nov
 * 2026). The feed needs nothing from the server to be drawn — its passages
 * and their audio are already on the phone (lib/clip-audio.ts) — so the tab
 * changes the address itself (`history.pushState`, which Next's router
 * follows) and this draws the feed the same instant.
 *
 * The page under it stays as it was, behind the feed, and is what "back"
 * returns to. A reload on /discover still works: the route exists and
 * renders nothing, and this draws the feed over it.
 */
export default function DiscoverHost() {
  return usePathname() === DISCOVER_PATH ? <DiscoverFeed /> : null;
}
