/**
 * Minimal service worker: enough for installability and fast static assets,
 * and staying out of the way of audio except where it is asked by name —
 * `/offline-audio` (a saved copy) and `/level-audio` (a recitation levelled to
 * the library's loudness, lib/levelled-audio.ts).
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
// The Arabic font with them: Home is drawn with it, and it has a fixed
// address so that every build's cache starts with it already in.
const PRECACHE = ["/icons/icon-192.png", "/icons/icon-512.png", "/fonts/amiri-arabic.woff2"];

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
 * bytes rather than count. Since Dec 4 2026 every stored picture comes
 * through here (lib/picture-src.ts), not only the 18 stored before Nov 29:
 * measured that day, the library's 302 bucket pictures were 18.0MB, mean
 * 60KB, p95 126KB. 400 holds all of them with room to grow, about 24MB at
 * that mean, well inside an iOS origin's budget. At the old 60, Home and one
 * reciter page already turned the cache over.
 */
const MEDIA_MAX_ENTRIES = 400;

/**
 * Recitations saved for offline listening (lib/downloads.ts). Like
 * MEDIA_CACHE, not named after a build: a deploy must never throw away what
 * someone chose to download. Never trimmed here either — only the person
 * removes a download.
 */
const DOWNLOADS = "layl-downloads";

/**
 * Levelling, in the bytes (lib/mp3-gain.ts; this copy is generated from it by
 * scripts/build-mp3-gain.ts). iOS ignores `HTMLMediaElement.volume` and a Web
 * Audio gain goes silent when the phone locks, so the one place left to make
 * every recitation the same loudness is the audio itself, as it passes
 * through here. Each frame's global_gain moves by whole 1.5 dB steps: no
 * decode, no re-encode, the original times a constant.
 */
importScripts("/mp3-gain.js");

/**
 * Where a recitation's address redirected to. mp3quran answers server8.… with
 * a 301 to its CDN, and an iPhone drops the Range header across a redirect
 * (lib/clip-fetch.ts, `moved`): asking the CDN directly keeps it.
 */
const moved = new Map();

/**
 * `body` levelled by `steps`, with its first `skip` bytes dropped and at most
 * `take` passed on — the padded read cut back to the bytes asked for
 * (Mp3Gain.paddedRange).
 */
function levelledBody(body, steps, skip, take) {
  const gain = new self.Mp3Gain.Mp3GainStream(steps);
  const reader = body.getReader();
  let toSkip = skip;
  let left = take;
  const emit = (controller, bytes) => {
    if (left <= 0 || bytes.length === 0) return;
    let b = bytes;
    if (toSkip > 0) {
      const n = Math.min(toSkip, b.length);
      toSkip -= n;
      b = b.subarray(n);
    }
    if (b.length > left) b = b.subarray(0, left);
    left -= b.length;
    if (b.length) controller.enqueue(b);
  };
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        emit(controller, gain.end());
        controller.close();
        return;
      }
      emit(controller, gain.push(new Uint8Array(value)));
      if (left <= 0) {
        controller.close();
        reader.cancel().catch(() => {});
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });
}

/**
 * A recitation from wherever it lives, levelled by `steps`, as the <audio>
 * element asks for it. The range asked for is read with RANGE_PAD either side
 * so every frame in it is levelled exactly as in the whole file
 * (`pnpm test:mp3-gain`), then cut back. Anything that goes wrong plays the
 * recitation as it is rather than not at all.
 */
async function levelledAudio(request, target, steps) {
  const wanted = request.headers.get("range");
  const plain = () => fetch(moved.get(target) || target, { headers: wanted ? { Range: wanted } : {} });
  try {
    const m = wanted && /bytes=(\d+)-(\d*)/.exec(wanted);
    // A suffix range ("the last N bytes") is too rare to level: as it is.
    if (wanted && !m) return plain();
    const from = m ? Number(m[1]) : 0;
    const askedTo = m && m[2] !== "" ? Number(m[2]) : null;
    const readFrom = Math.max(0, from - self.Mp3Gain.RANGE_PAD);
    const readTo = askedTo === null ? "" : askedTo + self.Mp3Gain.RANGE_PAD;
    const ask = (url) => fetch(url, { mode: "cors", headers: { Range: `bytes=${readFrom}-${readTo}` } });

    let res = await ask(moved.get(target) || target);
    if (res.status === 200 && res.redirected) {
      // The range was lost on the way: ask where it led.
      moved.set(target, res.url);
      res.body && res.body.cancel().catch(() => {});
      res = await ask(res.url);
    }
    if (!res.ok || !res.body) return plain();

    let size;
    let gotFrom = 0;
    if (res.status === 206) {
      const cr = /bytes (\d+)-(\d+)\/(\d+)/.exec(res.headers.get("content-range") || "");
      if (!cr) return plain();
      gotFrom = Number(cr[1]);
      size = Number(cr[3]);
    } else {
      size = Number(res.headers.get("content-length"));
      if (!size) return plain();
    }
    const to = askedTo === null ? size - 1 : Math.min(askedTo, size - 1);
    if (from >= size || from > to) {
      res.body.cancel().catch(() => {});
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const take = to - from + 1;
    const body = levelledBody(res.body, steps, from - gotFrom, take);
    const headers = {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(take),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    };
    if (!wanted) return new Response(body, { status: 200, headers });
    headers["Content-Range"] = `bytes ${from}-${to}/${size}`;
    return new Response(body, { status: 206, headers });
  } catch (err) {
    return plain();
  }
}

/**
 * A saved recitation, as the <audio> element asks for it: whole, or the byte
 * range in its Range header. The Cache API holds whole files and cannot store
 * a 206, which is why audio stayed out of this worker; answering a range by
 * slicing the stored body is what lets iOS seek in a downloaded file.
 */
async function savedAudio(request, url, steps) {
  const cache = await caches.open(DOWNLOADS);
  const hit = await cache.match(url);
  // Not saved (removed, or cleared by iOS): play it from where it lives.
  if (!hit) return steps ? levelledAudio(request, url, steps) : Response.redirect(url, 302);

  const blob = await hit.blob();
  const size = blob.size;
  const type = hit.headers.get("content-type") || "audio/mpeg";
  const range = request.headers.get("range");
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (!m) {
    return new Response(steps ? levelledBody(blob.stream(), steps, 0, size) : blob, {
      status: 200,
      headers: { "Content-Type": type, "Content-Length": String(size), "Accept-Ranges": "bytes" },
    });
  }
  let start = m[1] === "" ? NaN : Number(m[1]);
  let end = m[2] === "" ? size - 1 : Number(m[2]);
  // "bytes=-500" is the last 500 bytes.
  if (Number.isNaN(start)) {
    start = Math.max(0, size - end);
    end = size - 1;
  }
  end = Math.min(end, size - 1);
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  let body = blob.slice(start, end + 1);
  if (steps) {
    // Read padded, levelled, cut back: as levelledAudio does over the network.
    const p = self.Mp3Gain.paddedRange(start, end, size);
    body = levelledBody(blob.slice(p.readFrom, p.readTo + 1).stream(), steps, p.skip, p.take);
  }
  return new Response(body, {
    status: 206,
    headers: {
      "Content-Type": type,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
    },
  });
}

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

/**
 * A stored picture the cache doesn't have: fetched here, from the bucket, and
 * kept. The page asks for it at this site's /api/files address
 * (lib/picture-src.ts) because a phone may refuse the bucket's own host to
 * a page while letting this worker reach it, as one tester's did (Dec 4 2026:
 * no photos or covers anywhere, the audio from the same host playing).
 *
 * Asked in cors mode, not as the <img> asked (no-cors): the files route
 * answers a 308 to the bucket, and a no-cors fetch across that redirect comes
 * back opaque, status 0, which the test below refused to keep, so every
 * picture was asked for again on every open. The bucket allows this site's
 * names (`pnpm r2:cors`); where it doesn't (localhost), the no-cors fetch
 * still draws the picture, uncached.
 *
 * Kept as a fresh response, not the fetched one: that one says it was
 * redirected, and only a complete 200 is kept, since a 404 or a sign-in page
 * cached here would outlive what caused it.
 */
async function storedPicture(event, request, cache) {
  let res;
  try {
    res = await fetch(request.url, { mode: "cors", credentials: "same-origin" });
  } catch {
    return fetch(request);
  }
  if (!res.ok || res.status !== 200) return res;
  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) return res;
  const body = await res.blob();
  const keep = new Response(body, { status: 200, headers: { "Content-Type": type } });
  event.waitUntil(cache.put(request, keep.clone()).then(() => trimMedia(cache)));
  return keep;
}

/**
 * The one page a cold open ever asks for: the manifest's `start_url`, which is
 * where the home-screen icon lands.
 */
const SHELL = "/";

/**
 * Every hashed asset a rendered page names — its stylesheet, its scripts, its
 * fonts. Read out of the HTML as text because a worker has no DOM to ask, and
 * the character class stops at a backslash as well as a quote because the same
 * addresses appear a second time inside the inlined RSC payload, escaped.
 *
 * Measured against the live Home in Nov 2026: 14 addresses, against 15 files
 * the page went on to load. The difference is chunks a script imports for
 * itself once it is running, which nothing in the HTML names — they arrive
 * after the screen is drawn and are cached by the ordinary route below.
 */
function assetsNamedIn(html) {
  return [...new Set(html.match(/\/_next\/static\/[^"'\\\s)<>]+/g) || [])];
}

/**
 * Puts whatever `html` needs in order to draw into `cache`, taking each file
 * from a cache that already has it before asking the network. Each asset
 * stands alone: one that fails is one the page fetches for itself later, and
 * must not cost the others.
 */
function keepAssetsOf(html, cache) {
  return Promise.all(
    assetsNamedIn(html).map((url) =>
      cache
        .match(url)
        .then(
          (mine) =>
            mine ||
            caches
              .match(url)
              .then((elsewhere) => elsewhere || fetch(url))
              .then((res) => {
                if (res.ok && res.status === 200) return cache.put(url, res);
              }),
        )
        .catch(() => {}),
    ),
  );
}

/**
 * Fills a new build's cache before that build's worker takes over.
 *
 * The cache is named after the build so that a deploy cannot serve one build's
 * page with another's scripts, and until Nov 2026 the price of that was paid
 * on the phone: `activate` dropped the previous cache and left this one empty,
 * so the open after every deploy fetched the page and all of its JavaScript
 * from a shared-core VM with nothing on screen meanwhile. Measured on the live
 * site from a desktop connection: 1260ms to the end of the document against
 * 8ms on the open after it, and 4-5 seconds on a phone. Nothing was wrong with
 * a warm open — it was that every deploy made the next one cold.
 *
 * So the page is fetched here, while the previous worker is still serving, and
 * the files it names come along with it — out of the previous build's cache
 * wherever the address has not changed, which for a small deploy is most of
 * them. The page goes in last: a cached page whose assets are missing paints
 * unstyled, which is worse than a page that is not cached.
 *
 * Best effort throughout. Signed out, the request is redirected to /login and
 * nothing is kept (see the navigation branch for why that must never be
 * cached); offline, it throws. Either way the worker still installs — refusing
 * to would leave the phone on the old build until the next open — and the
 * first page load fills the cache the way it always did.
 */
function warmShell(cache) {
  return fetch(SHELL, { credentials: "same-origin" })
    .then((res) => {
      if (!res.ok || res.redirected) return;
      return res
        .clone()
        .text()
        .then((html) => keepAssetsOf(html, cache))
        .then(() => cache.put(SHELL, res));
    })
    .catch(() => {});
}

/**
 * Library and Downloaded, for a phone with something downloaded: with no
 * signal is when they are wanted, and they said "You're offline" unless they
 * had been opened as a page of their own before (Dec 22 2026).
 *
 * Each is kept twice. As a page, for opening the app on it; and as what the
 * app's own router asks for on a tap (`RSC: 1`), since a tap it can't answer
 * becomes a full page load, which lib/hold-reload.ts refuses while a
 * recitation is sounding. Asked with no Next-Router-State-Tree, so it is the
 * whole screen and fits whichever one the tap was on.
 *
 * Kept with the build (its scripts are the build's) and dropped with the
 * other pages at sign-in and sign-out (lib/forget-pages.ts goes by path), so
 * it is asked for again on each open and after each download; what is
 * already here costs nothing.
 */
const OFFLINE_SCREENS = ["/library", "/library/downloaded"];
const tapKey = (path) => `${path}?kept-tap=1`;

async function keepScreens() {
  try {
    const saved = await (await caches.open(DOWNLOADS)).keys();
    if (saved.length === 0) return;
    const cache = await caches.open(CACHE);
    for (const path of OFFLINE_SCREENS) {
      if (!(await cache.match(path))) {
        const res = await fetch(path, { credentials: "same-origin" });
        if (res.ok && !res.redirected) {
          await keepAssetsOf(await res.clone().text(), cache);
          await cache.put(path, res);
        }
      }
      if (!(await cache.match(tapKey(path)))) {
        // `?_rsc`, or Next redirects there first, and a redirect isn't kept.
        const res = await fetch(`${path}?_rsc`, { credentials: "same-origin", headers: { RSC: "1" } });
        const type = res.headers.get("content-type") || "";
        if (res.ok && !res.redirected && type.startsWith("text/x-component")) await cache.put(tapKey(path), res);
      }
    }
  } catch {
    // No signal, or no room: tried again on the next open.
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "keep-screens") event.waitUntil(keepScreens());
});

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE).then(() => warmShell(cache)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // MEDIA_CACHE is spared: it is not named after a build, and its contents
      // are immutable, so a deploy has nothing to invalidate in it. DOWNLOADS
      // likewise: those are the person's, not the build's.
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE && k !== MEDIA_CACHE && k !== DOWNLOADS)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim())
      // A deploy starts an empty cache; not waited for by the open screen.
      .then(() => void keepScreens()),
  );
});

/**
 * What a screen that isn't saved on the phone shows when there's no network:
 * the app's own colours, a plain sentence, and a way back to Home — which is
 * saved, and from which the mini player and anything already played still
 * work. Self-contained, so it needs nothing from the network to draw.
 */
function offlinePage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#080d13"><title>Offline · Layl</title>
<style>
html,body{margin:0;height:100%;background:#080d13;color:#fafafa;font-family:-apple-system,system-ui,sans-serif}
main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;box-sizing:border-box}
h1{margin:0;font-size:24px;font-weight:700}
p{margin:0;color:#97a3b0;font-size:15px;line-height:1.45;max-width:280px}
a{margin-top:12px;display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 28px;border-radius:999px;background:#10b981;color:#04130d;font-weight:700;text-decoration:none}
</style></head><body><main>
<h1>You're offline</h1>
<p>This screen hasn't been saved on your phone yet. It'll open once you're back online.</p>
<a href="/">Go to Home</a>
</main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /*
   * The two audio addresses below take a URL in `u` and answer with what is
   * there. They are only ever asked for by the player and Discover, never
   * opened as a page, and only ever point at where recitations live. Until
   * Nov 29 2026 the worker checked neither: a link to
   * /level-audio?u=https://any.site/page.html&g=0 was answered with that
   * site's page under this site's address, and /offline-audio redirected
   * anywhere — the server routes behind them allowlist hosts, but the worker
   * answers first. A navigation now falls through to those routes, and the
   * worker fetches nothing but this site's files, the bucket and mp3quran.
   */
  const audioTarget = (raw) => {
    if (!raw || request.mode === "navigate") return null;
    let target;
    try {
      target = new URL(raw, self.location.origin);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(target.protocol)) return null;
    const ours = target.origin === self.location.origin && target.pathname.startsWith("/api/files/");
    const bucket = /\.r2\.dev$/i.test(target.hostname);
    // The hosts recitations stream from without a copy in R2; the same two as
    // lib/streamed-audio.ts, which this file can't import.
    const streamed = target.protocol === "https:" && /(^|\.)(mp3quran\.net|archive\.org)$/i.test(target.hostname);
    // The address as given, not as URL re-spells it: a download is saved
    // under exactly the string it was fetched with (lib/downloads.ts).
    return ours || bucket || streamed ? raw : null;
  };

  // A downloaded recitation, ranges included — the one audio request this
  // worker answers. Above the range bail-out below on purpose: everything
  // else stays out of the way of streaming, as it always has.
  if (url.pathname === "/offline-audio") {
    const target = audioTarget(url.searchParams.get("u"));
    if (target) {
      event.respondWith(savedAudio(request, target, Number(url.searchParams.get("g")) || 0));
      return;
    }
  }

  // A recitation, levelled (lib/levelled-audio.ts) — ranges included, like the
  // saved copies above and for the same reason.
  if (url.pathname === "/level-audio") {
    const target = audioTarget(url.searchParams.get("u"));
    const steps = Number(url.searchParams.get("g")) || 0;
    if (target) {
      event.respondWith(steps ? levelledAudio(request, target, steps) : fetch(target, { headers: request.headers.has("range") ? { Range: request.headers.get("range") } : {} }));
      return;
    }
  }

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
        cache.match(request).then((hit) => hit || storedPicture(event, request, cache)),
      ),
    );
    return;
  }

  // Everything else under /api/ is data, and always answered by the network.
  if (url.pathname.startsWith("/api/")) return;

  // Discover's night scenes (public/discover-scenes): kept across deploys,
  // with the photographs. Kept per build until Dec 12 2026, every deploy
  // emptied them, and the first Discover after it drew its slide before the
  // picture had come down again ("another background for a sec", the owner).
  // Their address carries what they are as drawn (`?v=`, lib/clip-scene.ts
  // `sceneUrl`), so a redraw is a new address, never a stale picture.
  if (url.pathname.startsWith("/discover-scenes/")) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ||
            fetch(request).then((res) => {
              // Only a picture: signed out, this address answers the sign-in
              // page, and kept here it would outlive every deploy.
              const type = res.headers.get("content-type") || "";
              if (res.ok && res.status === 200 && !res.redirected && type.startsWith("image/")) {
                const copy = res.clone();
                event.waitUntil(cache.put(request, copy).then(() => trimMedia(cache)));
              }
              return res;
            }),
        ),
      ),
    );
    return;
  }

  // Hashed build output and icons are immutable — serve from cache first.
  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/fonts/");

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
  /*
   * Owner screens are never kept. Settings → Testers lists every tester's
   * sign-in code behind a 15-minute unlock (lib/testers-lock.ts), and a kept
   * copy of it was painted before the network said the unlock had run out,
   * and sat in the Cache API until sign-out (Nov 29 2026 audit). These are
   * opened rarely and only by the owner, so the cold-open speed this cache
   * buys is worth nothing here.
   */
  if (
    request.mode === "navigate" &&
    // Nor an invite's page: kept, it came back on the next tap of the same
    // link as it was before joining, or before the circle filled.
    /^\/(admin|account\/(testers|timings|audio-log)|c|f|g|join)(\/|$)/.test(url.pathname)
  ) {
    return;
  }

  // A tap on one of the kept screens, answered by the network as ever and
  // from the phone only when that fails.
  if (request.headers.has("RSC") && OFFLINE_SCREENS.includes(url.pathname) && !request.headers.has("Next-Router-Prefetch")) {
    event.respondWith(
      fetch(request).catch(async (err) => {
        const kept = await caches.match(tapKey(url.pathname));
        if (kept) return kept;
        throw err;
      }),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      caches.match(request).then((hit) => {
        let kept;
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
              kept = caches.open(CACHE).then((cache) =>
                /*
                 * Only behind a cache hit does the page's assets get fetched
                 * with it. That is the open straight after a deploy: the old
                 * page is on screen with the old scripts, and what just came
                 * back is the new build's page naming scripts this phone has
                 * never had — so they are fetched now, behind a screen that is
                 * already drawn, rather than by the next open in front of a
                 * blank one. On a miss the document is about to ask for every
                 * one of them itself, and doing it here too would fetch them
                 * twice. With no deploy in between they are all already here
                 * and this costs no request at all.
                 */
                hit
                  ? copy
                      .clone()
                      .text()
                      .then((html) => keepAssetsOf(html, cache))
                      .then(() => cache.put(request, copy))
                  : cache.put(request, copy),
              );
            }
            return res;
          })
          // Offline with nothing cached for this page. It used to serve the
          // cached Home at this address, which the app cannot render as any
          // other screen — in the Simulator a playlist opened offline came up
          // blank under the tab bar, with nothing saying why. Home itself
          // still gets its cached copy; anything else gets a page that says
          // what happened and offers the screens that will open.
          // A first open with no network has no cached Home either, and
          // caches.match resolves undefined: Safari then shows "Returned
          // response is null" (a tester in India, Dec 12 2026). Fall through.
          .catch(() =>
            new URL(request.url).pathname === "/"
              ? caches.match("/").then((home) => home || offlinePage())
              : offlinePage(),
          );

        // Kept alive explicitly, because once a cache hit has been returned
        // nothing else is holding the worker open long enough to finish it.
        event.waitUntil(fresh.then(() => kept).catch(() => {}));
        return hit || fresh;
      }),
    );
  }
});

// Every notification (lib/push.ts). The server sends a title, a body, where
// to open and a tag — one per kind, so a weekly summary doesn't replace an
// unread streak reminder, and tomorrow's of a kind does replace today's; nothing here decides whether to remind — a push that arrives is
// shown, since iOS revokes push from a worker that receives one and shows
// nothing.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Layl", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || "layl",
      data: { url: data.url || "/" },
    }),
  );
});

// Tapping it opens the app, or brings it forward if it's already open.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if ("focus" in w) {
          w.navigate(url).catch(() => {});
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
