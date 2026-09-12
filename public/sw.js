/**
 * Minimal service worker: enough for installability and fast static assets,
 * deliberately staying out of the way of audio.
 *
 * Audio is served with HTTP Range requests, and partial (206) responses cannot
 * be stored in the Cache API — caching them breaks seeking on iOS. So media and
 * API traffic always go straight to the network.
 */

/**
 * Named after the build, which components/register-sw.tsx puts in this script's
 * own URL. Two things follow, and both are the point: a deploy registers a
 * different script URL so the browser installs a new worker, and the cleanup in
 * `activate` below then matches the previous build's cache and drops it.
 *
 * The name was a constant until Sep 2026, so that cleanup never matched
 * anything: entries are added per hashed URL and nothing ever removed one, and
 * the assets of every build the phone had ever installed accumulated in a
 * single cache with no upper bound.
 */
const BUILD = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = `recitations-${BUILD}`;
const PRECACHE = ["/icons/icon-192.png", "/icons/icon-512.png"];

/**
 * Reciter photos and cover art, kept apart from the build cache on purpose.
 *
 * Every one of these is stored under a fresh uuid key — a re-upload is a new
 * key, never a new body at the same one — so the name deliberately carries no
 * build id: the pictures outlive the deploy that first fetched them, and
 * naming this after the build would throw the lot away on every push to
 * re-download bytes that had not changed.
 *
 * Why it exists at all: the home screen opens with nine of these, and until
 * Sep 2026 the `/api/` bail-out below sent every one of them to the network on
 * every cold open. They carry `immutable, max-age=1y` from the route, but on
 * iOS the HTTP cache is small and evicted early, and a standalone web app
 * opened a few times a day kept losing them — so a phone re-downloaded ~560KB
 * of photographs to draw avatars it had already drawn, at `preload` priority,
 * ahead of the JavaScript the screen needs to become interactive. The Cache
 * API is not evicted on that schedule, which is the whole reason to keep them
 * here instead.
 */
const MEDIA_CACHE = "recitations-media";

/**
 * Entries to keep in it. Each is a photograph, so the bound is about total
 * bytes rather than count: a few hundred KB apiece puts 60 at roughly 20MB,
 * well inside an iOS origin's budget while covering a library many times the
 * size of the screens that open it.
 */
const MEDIA_MAX_ENTRIES = 60;

/**
 * Oldest-first trim. `cache.keys()` returns insertion order, so dropping from
 * the front discards what was added longest ago — not true LRU (a hit does not
 * move an entry back), but the wrong guess here costs one refetch of an
 * immutable file, and tracking real access order would mean a write to storage
 * on every image the app draws.
 */
async function trimMedia(cache) {
  const keys = await cache.keys();
  const excess = keys.length - MEDIA_MAX_ENTRIES;
  for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // MEDIA_CACHE is spared: it is not named after a build, and its contents
      // are immutable, so a deploy has nothing to invalidate in it.
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE && k !== MEDIA_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /*
   * Never intercept a ranged request or anything the page is loading as audio
   * or video. This is checked *before* the `/api/` bail-out below, because the
   * one carve-out from that bail-out shares a path prefix with the audio:
   * recitations and photographs are both served from /api/files/, and a 206 is
   * not storable in the Cache API — putting one there is what breaks seeking on
   * iOS. Order matters, so leave these two above the image check.
   */
  if (request.headers.has("range")) return;
  if (request.destination === "audio" || request.destination === "video") return;

  /*
   * Photos and cover art: cache-first, and permanently, because the key is the
   * identity of the file rather than a path that gets rewritten (see
   * MEDIA_CACHE). `destination === "image"` is what separates them from the
   * recitations beside them under the same prefix — an <img> asks for one,
   * nothing else here does.
   *
   * Cache-first rather than the pages' revalidate-behind pattern: there is no
   * newer version of a uuid to go and look for, so a background refetch would
   * spend the request it is meant to save.
   */
  if (url.pathname.startsWith("/api/files/") && request.destination === "image") {
    event.respondWith(
      caches.open(MEDIA_CACHE).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ||
            fetch(request).then((res) => {
              // Only a complete 200 — a 404 or a redirect to /login cached
              // here would outlive the session that caused it.
              if (res.ok && res.status === 200 && !res.redirected) {
                const copy = res.clone();
                event.waitUntil(
                  cache.put(request, copy).then(() => trimMedia(cache)),
                );
              }
              return res;
            }),
        ),
      ),
    );
    return;
  }

  // Everything else under /api/ is data, and always answered by the network.
  if (url.pathname.startsWith("/api/")) return;

  // Hashed build output and icons are immutable — serve from cache first.
  const isStatic =
    url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");

  if (isStatic) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(request, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  /**
   * Pages: serve the copy we already have straight away, and refresh it behind
   * the paint.
   *
   * This was network-first until Sep 2026, which meant a cold open had nothing
   * on screen until the whole round trip came back — the VM is a shared-core
   * e2-micro and Neon scales to zero after five minutes idle, so a phone opened
   * a few times a day pays a database cold start on nearly every one of them.
   * None of that work is needed to draw a screen that has not changed.
   *
   * The trade is that the page hydrates from data one open old, so it is only
   * half of the change: components/refresh-on-open.tsx pulls the current data
   * in behind the paint. Neither half is much use without the other.
   */
  if (request.mode === "navigate") {
    event.respondWith(
      caches.match(request).then((hit) => {
        const fresh = fetch(request)
          .then((res) => {
            /*
             * `redirected` is the load-bearing half of this test. The Cache API
             * refuses a redirected response outright, and the one redirect this
             * app issues is proxy.ts sending a session-less request to /login —
             * so without the check this both throws on every logged-out open
             * and, if it ever stopped throwing, would pin the login screen at
             * the address of the page you were actually asking for.
             */
            if (res.ok && !res.redirected) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(request, copy));
            }
            return res;
          })
          // Offline with nothing cached for this page: the app's own shell is
          // a better answer than the browser's error page.
          .catch(() => caches.match("/"));

        // Kept alive explicitly, because once a cache hit has been returned
        // nothing else is holding the worker open long enough to finish it.
        if (hit) event.waitUntil(fresh);
        return hit || fresh;
      }),
    );
  }
});
