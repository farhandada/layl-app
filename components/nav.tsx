"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import PrefetchLink from "@/components/prefetch-link";
import { startFromTap } from "@/lib/clip-audio";
import { leaving, note } from "@/lib/clip-diag";
import { DISCOVER_PATH } from "@/components/discover-host";
import { scrollBehavior } from "@/lib/motion";
import { arrived, chooseTab, useChosenTab } from "@/lib/tab-intent";
import Mark from "@/components/mark";
import TabIcon from "@/components/tab-icons";
import { useCanEdit } from "@/components/role-provider";
import SignOutButton from "@/components/sign-out-button";

const LINKS = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/search", label: "Search", icon: "search" },
  // In the middle, where Instagram keeps Reels: the swipe feed of short
  // passages (the owner's pick, Nov 2026).
  { href: "/discover", label: "Discover", icon: "discover" },
  { href: "/library", label: "Library", icon: "library" },
  { href: "/admin", label: "Add", icon: "add" },
] as const;

/** Where a tester's Add tab goes: app/(app)/add, where they send a link. */
const TESTER_ADD_PATH = "/add";

/**
 * The tabs this person gets. Everyone has the same five in the same places;
 * only the owner's Add adds anything. A tester had four until Nov 21 2026,
 * when the owner asked for Add to show for them too, as coming soon; since
 * Dec 8 2026 it is where they send a link for the owner to import. Their
 * tab never points at /admin: proxy.ts would only send them Home from it.
 */
function useLinks() {
  const canEdit = useCanEdit();
  return canEdit
    ? LINKS
    : LINKS.map((l) => (l.href === "/admin" ? { ...l, href: TESTER_ADD_PATH } : l));
}

/**
 * Lit from the tap, not from the address: the tab a finger chose is lit
 * at once, though the page arrives a beat later (lib/tab-intent.ts).
 */
function useIsActive() {
  const pathname = usePathname();
  const chosen = useChosenTab();
  useEffect(() => arrived(), [pathname]);
  const at = chosen ?? pathname;
  return (href: string) => (href === "/" ? at === "/" : at.startsWith(href));
}

/**
 * Tapping the tab you're already on takes you to the top, the way Spotify's
 * tab bar does: from a sub-page it goes back to the tab's root, and from the
 * root itself it scrolls up rather than doing nothing.
 *
 * The scroll has to be handled here because the router won't: navigating to
 * the route you're already on is a no-op, so home stayed exactly where it was
 * halfway down the page.
 */
function useTabTap() {
  const pathname = usePathname();
  const router = useRouter();
  const canEdit = useCanEdit();

  return (href: string) => (e: React.MouseEvent) => {
    // Discover is not navigated to: its feed is already on the phone, so
    // the address is changed here and the layout draws it at once
    // (components/discover-host.tsx). The same tap starts its first passage,
    // which is also the gesture iOS wants for audio (lib/clip-audio.ts).
    if (href === DISCOVER_PATH) {
      e.preventDefault();
      if (pathname !== DISCOVER_PATH) {
        const started = startFromTap();
        note(`TAB tapped (${started ? "passage started in the tap" : "nothing ready to start"})`);
        window.history.pushState(null, "", DISCOVER_PATH);
      }
      return;
    }
    if (pathname !== href) {
      // A tap that opens a new tab or window leaves this one where it is.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      // The tab is lit, and leaving Discover the mini player starts to
      // open, in a frame drawn before the router is asked for the page.
      // Asked in the same task, the next page's render held the screen
      // until it was done and both arrived together, 200ms after the
      // finger: in the iPhone Simulator, Discover → Library showed six
      // still frames with Discover lit, then Library (Dec 5 2026). Two
      // frames on is one paint, 16-33ms of the navigation.
      e.preventDefault();
      if (pathname === DISCOVER_PATH) leaving(href, canEdit);
      chooseTab(href);
      requestAnimationFrame(() => requestAnimationFrame(() => router.push(href)));
      return;
    }

    e.preventDefault();
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };
}

export function BottomNav() {
  const isActive = useIsActive();
  const onTabTap = useTabTap();
  const links = useLinks();

  return (
    // No background of its own: the fixed wrapper in the app layout backs the
    // whole stack, so the strip over the home indicator is opaque too.
    <nav className="flex border-t border-border md:hidden">
      {links.map(({ href, label, icon }) => {
        const active = isActive(href);
        return (
          <PrefetchLink
            key={href}
            href={href}
            onClick={onTabTap(href)}
            aria-current={active ? "page" : undefined}
            // Sized to an iOS tab bar — a 22px glyph and an 11px label over
            // ~49pt — rather than the smaller stack this started as. The
            // glyph sits in a 24px box, as drawn in the owner's pick.
            className={`flex min-h-[49px] flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] transition ${
              active ? "text-accent" : "text-muted"
            }`}
          >
            <span className="flex h-6 items-center"><TabIcon id={icon} on={active} size={22} /></span>
            {label}
          </PrefetchLink>
        );
      })}
    </nav>
  );
}

export function Sidebar() {
  const isActive = useIsActive();
  const onTabTap = useTabTap();
  const links = useLinks();

  return (
    // The left safe-area inset is added to the sidebar's padding and width:
    // a phone held sideways in Safari is wide enough for this sidebar, and
    // the camera cut-out sat over the logo and the nav labels (seen in the
    // Simulator). Zero everywhere else, so desktops are unchanged.
    <aside className="sticky top-0 hidden h-dvh w-[calc(14rem+env(safe-area-inset-left,0px))] shrink-0 flex-col gap-1 border-r border-border bg-surface py-6 pr-3 pl-[calc(0.75rem+env(safe-area-inset-left,0px))] md:flex">
      <Link href="/" className="mb-6 flex items-center gap-2 px-3">
        <Mark className="h-5 w-5 text-accent" />
        <span className="font-semibold tracking-tight">Layl</span>
      </Link>

      {links.map(({ href, label, icon }) => {
        const active = isActive(href);
        return (
          <PrefetchLink
            key={href}
            href={href}
            onClick={onTabTap(href)}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
              active
                ? "bg-surface-2 text-text"
                : "text-muted hover:bg-surface-2/60 hover:text-text"
            }`}
          >
            <TabIcon id={icon} on={active} size={18} />
            {label}
          </PrefetchLink>
        );
      })}

      <div className="mt-auto">
        <SignOutButton className="w-full rounded-lg px-3 py-2 text-left text-sm text-muted transition hover:text-text" />
      </div>
    </aside>
  );
}
