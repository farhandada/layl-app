/**
 * Drops every page the service worker has kept, leaving scripts, icons and
 * audio alone.
 *
 * The worker paints a page from its cache before the network answers
 * (public/sw.js), and that cache is keyed by address, not by who was signed
 * in. So after a sign-in or sign-out the first screens shown were the
 * previous person's: found in the iOS Simulator in Nov 2026, where a tester
 * who had just signed in was shown the owner's Home with the Add tab and
 * hearts — and opening /admin painted the owner's Add screen, because the
 * cached copy beat the server's redirect. The server refused anything done
 * from it; the phone still should not have drawn it.
 *
 * Best effort and quick: a phone without the Cache API, or a cache that
 * can't be opened, just keeps what it has.
 */
export async function forgetCachedPages(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        // The media cache holds audio, which is the same for everyone.
        .filter((name) => name.startsWith("recitations-") && name !== "recitations-media")
        .map(async (name) => {
          const cache = await caches.open(name);
          const requests = await cache.keys();
          await Promise.all(
            requests
              .filter((request) => isPage(new URL(request.url)))
              .map((request) => cache.delete(request)),
          );
        }),
    );
  } catch {
    // Nothing to do: the next open revalidates behind the paint anyway.
  }
}

function isPage(url: URL): boolean {
  if (url.origin !== location.origin) return false;
  const path = url.pathname;
  if (path.startsWith("/_next/") || path.startsWith("/api/") || path.startsWith("/icons/")) {
    return false;
  }
  // Anything with an extension is a file, not a screen.
  return !/\.[a-z0-9]+$/i.test(path);
}
