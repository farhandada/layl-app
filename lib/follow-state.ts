/**
 * Who this phone has followed or unfollowed since the app was opened, so
 * every Follow button agrees with the last tap whatever screen drew it.
 *
 * Screens here come back from the router's cache without asking the server
 * (`staleTimes`, see CLAUDE.md "A screen is painted from what we already
 * have"), so a page drawn before a follow still says Follow after it. Until
 * Nov 22 2026 Library side-stepped that by re-fetching itself on every
 * follow, which moved the reciter out from under the button — the owner:
 * "you press follow … the follow button goes away". Now a follow is written
 * here, each button reads it before what its page was drawn with, and the
 * button stays where it was, as Instagram's and Spotify's do.
 *
 * In memory only: a fresh load asks the server, which is right by then.
 */
import { useSyncExternalStore } from "react";

const changed = new Map<string, boolean>();
const listeners = new Set<() => void>();
let version = 0;

export function setFollowed(reciterId: string, following: boolean): void {
  changed.set(reciterId, following);
  version++;
  for (const l of listeners) l();
}

/** The last tap on this reciter since the app opened, if there was one. */
export function followedNow(reciterId: string): boolean | undefined {
  return changed.get(reciterId);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `drawn` is what the page was rendered with; a tap since outranks it. */
export function useFollowed(reciterId: string, drawn: boolean): boolean {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  return changed.get(reciterId) ?? drawn;
}

/**
 * Follow or unfollow: shown at once, written to the server, and put back
 * with `onFail` if the server says no.
 */
export function writeFollow(reciterId: string, following: boolean, onFail: () => void): Promise<Response | void> {
  setFollowed(reciterId, following);
  return fetch("/api/follows", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reciterId, follow: following }),
  })
    .then((res) => {
      if (!res.ok) throw new Error(`follow answered ${res.status}`);
      return res;
    })
    .catch(() => {
      setFollowed(reciterId, !following);
      onFail();
    });
}
