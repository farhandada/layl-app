import PlayerProvider from "@/components/player-provider";
import PlayerBar from "@/components/player-bar";
import ToastProvider from "@/components/toast-provider";
import StreakCelebration from "@/components/streak-celebration";
import RefreshOnOpen from "@/components/refresh-on-open";
import HoldReload from "@/components/hold-reload";
import HeldScreen from "@/components/held-screen";
import KeyboardWatch from "@/components/keyboard-watch";
import InstallPromptCatcher from "@/components/install-prompt-catcher";
import TimeZoneCookie from "@/components/time-zone-cookie";
import TravelZone from "@/components/travel-zone";
import GapSkipLoader from "@/components/gap-skip-loader";
import DiscoverWarm from "@/components/discover-warm";
import DiscoverHost from "@/components/discover-host";
import ScrollTopOnPush from "@/components/scroll-top-on-push";
import JuzNote from "@/components/juz-note";
import PolicyNote from "@/components/policy-note";
import UsageWatch from "@/components/usage-watch";
import { BottomNav, Sidebar } from "@/components/nav";
import { RoleProvider } from "@/components/role-provider";
import { currentProfile } from "@/lib/account";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { role, name, accountId, avatar } = await currentProfile();
  return (
    <RoleProvider role={role} name={name} accountId={accountId} avatar={avatar}>
    <PlayerProvider>
      {/* Inside the player provider so a toast can sit above the player bar. */}
      <ToastProvider>
        {/* Inside the toast provider so it can raise one; see streak-toast.tsx. */}
        <StreakCelebration />

        {/* Here rather than per page: every screen in this group is served
            from the worker's cache on a cold open, so every one of them wants
            the data behind it brought up to date. */}
        <RefreshOnOpen />
        {/* A deploy or a dropped connection must not reload the page under
            a playing recitation (lib/hold-reload.ts). */}
        <HoldReload />
        <HeldScreen />
        <KeyboardWatch />
        <InstallPromptCatcher />
        <TimeZoneCookie />
        <TravelZone />
        <GapSkipLoader />
        <DiscoverWarm />
        <DiscoverHost />
        <ScrollTopOnPush />
        <UsageWatch />
        <PolicyNote />
        <JuzNote />

        <div className="flex min-h-dvh">
          <Sidebar />
          {/*
            The status bar is drawn over the page, not above it — the web app
            is `black-translucent` and the viewport is `viewport-fit: cover`,
            which is what lets the background run to the very top of the
            screen. The cost is that the first line of every page starts
            underneath the clock unless the inset is paid back here. One place
            rather than eight: every page in this group sits in this main.

            Bottom padding clears the fixed player + nav stack, and has to
            include the home-indicator strip the stack now extends into.
          */}
          <main className="min-w-0 flex-1 pt-safe pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:pb-32">
            {children}
          </main>
        </div>

        {/*
          The other half of the status-bar trade above: at rest the inset is
          paid back by `pt-safe`, but scrolled, a page's titles ran on up under
          the clock and the Dynamic Island in the home-screen app (Impeccable's
          critique of Home, Nov 2026). A strip the height of the inset, fading
          out downward like the one over the tab bar. Zero tall in a Safari tab,
          where the status bar isn't drawn over the page. Below the sheets
          (z-50 and up), which cover the whole screen and bring their own.
        */}
        {/* data-top-fade: a page whose picture runs behind the clock switches
            this off while it is at its top (components/top-fade-at-rest.tsx). */}
        <div
          data-top-fade
          className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[calc(env(safe-area-inset-top)*1.6)] bg-gradient-to-b from-bg from-60% to-bg/0 transition-opacity duration-200"
        />

        {/*
          The background belongs to this wrapper rather than to the two bars
          inside it. `pb-safe` adds the home-indicator strip to the stack, and
          when the bars carried their own background that strip was left
          transparent — so the page kept scrolling visibly through the bottom
          of the screen, under the tab bar. Backing the wrapper means the
          stack is opaque all the way down to the edge of the glass.
        */}
        <div
          data-bottom-stack
          className="fixed inset-x-0 bottom-0 z-40 bg-surface/95 pb-safe backdrop-blur-lg"
        >
          {/* Content fades out into the page rather than sliding under a
              hard line, the way the tab bar reads in Spotify. It fades to
              `bg/0` rather than `transparent` — the same colour at zero
              alpha, so there's no grey midpoint to interpolate through. */}
          {/* Not on Discover (globals.css takes it off there): the feed is
              full screen and has its progress line in exactly this strip. */}
          <div data-stack-fade className="pointer-events-none absolute inset-x-0 bottom-full h-8 bg-gradient-to-t from-bg to-bg/0" />
          <PlayerBar />
          <BottomNav />
        </div>
      </ToastProvider>
    </PlayerProvider>
    </RoleProvider>
  );
}
