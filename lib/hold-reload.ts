/**
 * A recitation is never stopped by the app reloading itself under it.
 *
 * The owner, Nov 30 2026: "the audio is tripping with some actions when I
 * press on the circles". Their audio log had each trip as
 *
 *   23:00:19.8  app hidden
 *   23:00:23.1  open  session auto/?      ← a new document: the page reloaded
 *
 * three times in 26 seconds while another session deployed, and no "pause"
 * anywhere: the audio element was torn down with the page. Next turns an
 * in-app navigation into a full page load when the server answers with
 * anything but its payload (Caddy's 502 for the minute a deploy takes) and
 * when the server is a newer build than the page (every first fetch after a
 * deploy) — `doMpaNavigation` in next/dist/.../fetch-server-response.js.
 * Circles showed it first because a circle's board is fetched on every tap;
 * the tabs are fetched ahead of time and answered from the router's cache.
 * Reproduced in WebKit (`pnpm test:phone reload`): a 502 on the tap to a
 * circle reloaded the page and the recitation was gone.
 *
 * So while any `<audio>` is sounding, a full page load the app didn't ask for
 * is cancelled (the Navigation API's `navigate` event, iOS 26.2 and later);
 * the screen stays where it was and the recitation plays on. Kept apart:
 * - a load a finger started (`userInitiated`), and loads this app makes on
 *   purpose (sign-out, deleting your data), which go through `leaveTo`;
 * - same-document navigations, which is every ordinary tap.
 * The router is then put back on the screen it shows (see below).
 * Once something was held, the page is on an old build or a dead connection,
 * so it reloads itself the next time it is hidden with nothing playing,
 * where no one sees it.
 */

type NavigateEventLike = Event & {
  navigationType: string;
  cancelable: boolean;
  userInitiated?: boolean;
  destination: { sameDocument: boolean; url: string };
};

let leaving = false;

/** A full page load on purpose (signing out), never held back. */
export function leaveTo(url: string): void {
  leaving = true;
  window.location.replace(url);
}

function sounding(): boolean {
  for (const el of document.querySelectorAll("audio")) {
    if (!el.paused && !el.ended && !el.dataset.priming) return true;
  }
  return false;
}

/** Whether a navigation would reload the page under a playing recitation. */
export function shouldHold(e: { navigationType: string; cancelable: boolean; userInitiated?: boolean; sameDocument: boolean; sameOrigin: boolean }, playing: boolean, leavingOnPurpose: boolean): boolean {
  if (!playing || leavingOnPurpose || !e.cancelable || e.sameDocument || e.userInitiated) return false;
  if (e.navigationType === "traverse") return false;
  return e.sameOrigin;
}

/** Installs the hold; `onHeld` is told each time a reload was kept back. */
export function holdReloadWhilePlaying(onHeld: () => void): () => void {
  const nav = (window as Window & { navigation?: EventTarget }).navigation;
  if (!nav) return () => {};
  let held = false;
  const onNavigate = (event: Event) => {
    const e = event as NavigateEventLike;
    let sameOrigin = false;
    try {
      sameOrigin = new URL(e.destination.url).origin === window.location.origin;
    } catch {
      // An address that doesn't parse isn't one of ours.
    }
    const hold = shouldHold(
      { navigationType: e.navigationType, cancelable: e.cancelable, userInitiated: e.userInitiated, sameDocument: e.destination.sameDocument, sameOrigin },
      sounding(),
      leaving,
    );
    if (!hold) return;
    e.preventDefault();
    held = true;
    // Next asks for the load while rendering (app-router.js), then marks it
    // under way and suspends the router for good, expecting the page to go.
    // Left so, a second tap on the same screen did nothing and no later tap
    // went anywhere (seen in WebKit). Next's own way back from a load that
    // didn't happen is the bfcache `pageshow`: it clears the mark and
    // restores the router to the page on screen. A tick later, so neither
    // that nor the toast lands inside the render that asked.
    setTimeout(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      onHeld();
    }, 0);
  };
  const onVisible = () => {
    if (held && document.hidden && !sounding()) {
      held = false;
      window.location.reload();
    }
  };
  nav.addEventListener("navigate", onNavigate);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    nav.removeEventListener("navigate", onNavigate);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
