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
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept media, API calls, or any ranged request.
  if (url.pathname.startsWith("/api/")) return;
  if (request.headers.has("range")) return;
  if (request.destination === "audio" || request.destination === "video") return;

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

  // Pages: network first, falling back to whatever we last saw.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match("/"))),
    );
  }
});
