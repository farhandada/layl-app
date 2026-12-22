/**
 * Covers public/sw.js — the one file here that ships to the phone and that
 * nothing else exercises.
 *
 * It earns a test because its failures are all quiet ones. A worker that
 * caches the login redirect pins the login screen at the address of the page
 * you asked for; a worker that serves a cache hit and forgets to revalidate
 * leaves the phone on data that never moves again; a worker that throws inside
 * `fetch` falls back to the browser's own error page. None of that announces
 * itself, and a worker already installed on a phone outlives the deploy that
 * introduced it.
 *
 * The worker is loaded into a VM context with stand-ins for the handful of
 * globals it touches, so what runs here is the shipped file rather than a copy
 * of its logic.
 */
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

type Body = string;

type FakeResponse = {
  ok: boolean;
  status: number;
  redirected: boolean;
  body: Body;
  headers: Headers;
  text: () => Promise<Body>;
  blob: () => Promise<Blob>;
  clone: () => FakeResponse;
};

/**
 * A response's body as text, whether it is one of these fakes or a real
 * Response the worker built itself (a picture it keeps, sw.js storedPicture).
 */
async function bodyOf(res: FakeResponse | Response): Promise<string> {
  return typeof res.body === "string" ? res.body : res.clone().text();
}

function response(
  body: Body,
  {
    ok = true,
    redirected = false,
    status = 200,
    type = "image/jpeg",
  }: { ok?: boolean; redirected?: boolean; status?: number; type?: string } = {},
): FakeResponse {
  return {
    ok,
    status,
    redirected,
    body,
    headers: new Headers({ "content-type": type }),
    text: async () => body,
    blob: async () => new Blob([body], { type }),
    clone: () => response(body, { ok, redirected, status, type }),
  };
}

type FetchEvent = {
  request: {
    url: string;
    method: string;
    mode: string;
    destination: string;
    headers: { has: (name: string) => boolean };
  };
  respondWith: (p: Promise<FakeResponse>) => void;
  waitUntil: (p: Promise<unknown>) => void;
};

/**
 * The build cache's name, as sw.js derives it from the `?v=` on its own URL.
 * Spelled out here because two things below turn on the distinction between
 * this and the media cache: what `activate` is allowed to delete, and which
 * name a photo lands in.
 */
const BUILD_CACHE = "recitations-abc";
const MEDIA_CACHE = "recitations-media";

function load({
  cached,
  cachedMedia,
  netResponse,
  netByPath,
  netFails = false,
  corsRefused = false,
  existingCaches,
  cachedIn,
}: {
  cached?: FakeResponse;
  /** Seeded into the media cache, keyed by path. */
  cachedMedia?: Record<string, FakeResponse>;
  netResponse?: FakeResponse;
  /** Answers by path, for a page and the assets it names; falls back to `netResponse`. */
  netByPath?: Record<string, FakeResponse>;
  netFails?: boolean;
  /** The bucket answers this origin no CORS headers: a cors fetch rejects. */
  corsRefused?: boolean;
  /** Seeded into any named cache — a previous build's, for the deploy cases. */
  cachedIn?: Record<string, Record<string, FakeResponse>>;
  /** Cache names already on the device, for the `activate` sweep. */
  existingCaches?: string[];
}) {
  // Keyed by cache name, then by path — the worker keeps pages and pictures in
  // separate caches on purpose, and a test that collapsed them could not tell
  // whether a deploy would wipe the photographs.
  const stores = new Map<string, Map<string, FakeResponse>>();
  const storeFor = (name: string) => {
    let s = stores.get(name);
    if (!s) stores.set(name, (s = new Map()));
    return s;
  };

  if (cached) storeFor(BUILD_CACHE).set("/", cached);
  for (const [path, res] of Object.entries(cachedMedia ?? {})) {
    storeFor(MEDIA_CACHE).set(path, res);
  }

  for (const [name, entries] of Object.entries(cachedIn ?? {})) {
    for (const [path, res] of Object.entries(entries)) storeFor(name).set(path, res);
  }

  // The worker addresses a cache both by Request and by bare path.
  const pathOf = (req: string | { url: string }) =>
    typeof req === "string" ? req : new URL(req.url).pathname;

  const calls = {
    fetches: 0,
    /** Paths asked of the network, in order. */
    fetched: [] as string[],
    /** The mode each was asked in: the init's, else the request's own. */
    modes: [] as string[],
    skippedWaiting: 0,
    cached: [] as Body[],
    /** Which cache each put went to, in order. */
    putTo: [] as string[],
    deleted: [] as string[],
  };

  const cacheFor = (name: string) => ({
    put: async (req: string | { url: string }, res: FakeResponse) => {
      calls.cached.push(await bodyOf(res));
      calls.putTo.push(name);
      storeFor(name).set(pathOf(req), res);
    },
    match: async (req: string | { url: string }) => storeFor(name).get(pathOf(req)),
    // Insertion-ordered, which is what the worker's trim relies on.
    keys: async () =>
      [...storeFor(name).keys()].map((path) => ({ url: `https://app.test${path}` })),
    delete: async (req: string | { url: string }) => {
      const path = typeof req === "string" ? req : new URL(req.url).pathname;
      calls.deleted.push(path);
      return storeFor(name).delete(path);
    },
    addAll: async () => {},
  });

  const listeners: Record<string, (event: FetchEvent) => void> = {};

  const context: Record<string, unknown> = {
    self: {
      location: { href: "https://app.test/sw.js?v=abc", origin: "https://app.test" },
      addEventListener: (type: string, fn: (event: FetchEvent) => void) => {
        listeners[type] = fn;
      },
      skipWaiting: () => {
        calls.skippedWaiting++;
      },
      clients: { claim: () => {} },
    },
    caches: {
      open: async (name: string) => cacheFor(name),
      // Top-level match searches every cache, the way the real one does.
      match: async (req: string | { url: string }) => {
        const path = typeof req === "string" ? req : new URL(req.url).pathname;
        for (const s of stores.values()) {
          const hit = s.get(path);
          if (hit) return hit;
        }
        return undefined;
      },
      keys: async () => existingCaches ?? [],
      delete: async (name: string) => {
        calls.deleted.push(name);
        return stores.delete(name);
      },
    },
    fetch: async (req: string | { url: string; mode?: string }, init?: { mode?: string }) => {
      calls.fetches++;
      calls.fetched.push(pathOf(req));
      const mode = init?.mode ?? (typeof req === "string" ? "cors" : (req.mode ?? "cors"));
      calls.modes.push(mode);
      if (netFails) throw new Error("offline");
      if (corsRefused && mode === "cors") throw new TypeError("Load failed");
      return netByPath?.[pathOf(req)] ?? netResponse;
    },
    Set,
    URL,
    Promise,
    console,
    // The real Response, for the offline page the worker builds itself.
    Response,
  };
  // The worker loads the levelling code with importScripts (public/mp3-gain.js).
  context.importScripts = (path: string) => runInContext(readFileSync(`public${path}`, "utf8"), context);
  context.globalThis = context;
  createContext(context);
  runInContext(readFileSync("public/sw.js", "utf8"), context);

  return { listeners, calls, has: (name: string, path: string) => storeFor(name).has(path) };
}

function pageLoad(url: string) {
  let responded: Promise<FakeResponse> | undefined;
  const event: FetchEvent & { responded: () => Promise<FakeResponse> } = {
    request: {
      url,
      method: "GET",
      mode: "navigate",
      destination: "document",
      headers: { has: () => false },
    },
    respondWith: (p) => {
      responded = p;
    },
    waitUntil: () => {},
    responded: () => responded!,
  };
  return event;
}

/** An <img> asking for a photo or a cover — see the media branch in sw.js. */
function imageLoad(url: string) {
  let responded: Promise<FakeResponse> | undefined;
  const waits: Promise<unknown>[] = [];
  const event: FetchEvent & {
    responded: () => Promise<FakeResponse> | undefined;
    settled: () => Promise<unknown>;
  } = {
    request: {
      url,
      method: "GET",
      mode: "no-cors",
      destination: "image",
      headers: { has: () => false },
    },
    respondWith: (p) => {
      responded = p;
    },
    waitUntil: (p) => {
      waits.push(p);
    },
    responded: () => responded,
    settled: () => Promise.all(waits),
  };
  return event;
}

/** Long enough for a revalidation that was never awaited to have landed. */
const settle = () => new Promise((r) => setTimeout(r, 20));

let failures = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}` +
      (ok ? "" : `\n        got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`),
  );
}

async function main() {
  // The whole point of the change: a page already seen is drawn from the cache
  // without waiting for the network, and is *still* brought up to date.
  {
    const { listeners, calls } = load({ cached: response("OLD"), netResponse: response("NEW") });
    const event = pageLoad("https://app.test/");
    listeners.fetch(event);
    check("a cache hit is served without waiting", (await event.responded()).body, "OLD");
    await settle();
    check("a cache hit still revalidates", calls.fetches, 1);
    check("revalidating rewrites the cache", calls.cached[0], "NEW");
  }

  // First ever open of a page: nothing to serve but the network.
  {
    const { listeners, calls } = load({ netResponse: response("NEW") });
    const event = pageLoad("https://app.test/");
    listeners.fetch(event);
    check("a cache miss falls through to the network", (await event.responded()).body, "NEW");
    await settle();
    check("a cache miss caches what it got", calls.cached[0], "NEW");
  }

  // proxy.ts sends a session-less page request to /login. The Cache API refuses
  // a redirected response outright, and caching one under the requested URL
  // would strand the login screen there.
  {
    const { listeners, calls } = load({ netResponse: response("LOGIN", { redirected: true }) });
    const event = pageLoad("https://app.test/library");
    listeners.fetch(event);
    check("the login redirect is still served", (await event.responded()).body, "LOGIN");
    check("the login redirect is never cached", calls.cached.length, 0);
  }

  // A failed revalidation must not surface as a failed page load.
  {
    const { listeners } = load({ cached: response("OLD"), netFails: true });
    const event = pageLoad("https://app.test/");
    listeners.fetch(event);
    check("offline still serves the cached page", (await event.responded()).body, "OLD");
    await settle();
  }

  // Offline on a screen that was never saved. This served the cached Home at
  // the screen's address, which the app could not render, so it came up blank
  // under the tab bar (seen in the Simulator on a playlist). Home keeps its
  // cached copy; other screens get the offline page.
  {
    const { listeners } = load({ cached: response("HOME"), netFails: true });
    const home = pageLoad("https://app.test/");
    listeners.fetch(home);
    check("offline Home still serves cached Home", (await home.responded()).body, "HOME");
  }
  {
    const { listeners } = load({ netFails: true });
    const event = pageLoad("https://app.test/library/abc");
    listeners.fetch(event);
    const res = (await event.responded()) as unknown as Response;
    const html = await res.text();
    check("an unsaved screen offline says so", html.includes("You're offline"), true);
    check("and offers the way back to Home", html.includes('href="/"'), true);
    check("and is not Home's markup at another address", res.status, 503);
  }
  // A first open of Home that can't reach the site has no cached Home
  // either. It answered undefined, and Safari showed "FetchEvent.respondWith
  // received an error: Returned response is null" (a tester in India, Dec 12
  // 2026). It gets the offline page.
  {
    const { listeners } = load({ netFails: true });
    const home = pageLoad("https://app.test/");
    listeners.fetch(home);
    const res = (await home.responded()) as unknown as Response | undefined;
    check("a first open of Home offline is answered", res != null, true);
    check("with the offline page", res ? (await res.text()).includes("You're offline") : false, true);
  }

  /*
   * Carrying the screen across a deploy. The build cache is named after the
   * build, so a new worker starts with an empty one — and until Nov 2026 it
   * stayed empty until a page load filled it, which made the open after every
   * deploy a cold one: the document and every script from the network, with
   * nothing drawn meanwhile. These cases are the two halves of the fix and the
   * ways each could quietly do harm instead.
   */
  const OLD_BUILD = "recitations-oldbuild";
  const PAGE = '<link href="/_next/static/chunks/app.css"><script src="/_next/static/chunks/same.js"></script>' +
    '<script src="/_next/static/chunks/changed.js"></script>' +
    // The same address again inside the inlined RSC payload, escaped — it must
    // be read as one file, not as a second one ending in a backslash.
    '<script>self.__next_f.push([1,"[\\"/_next/static/chunks/changed.js\\"]"])</script>';
  const assets = {
    "/_next/static/chunks/app.css": response("CSS"),
    "/_next/static/chunks/same.js": response("SAME FROM NETWORK"),
    "/_next/static/chunks/changed.js": response("CHANGED"),
  };
  const install = async (listeners: Record<string, (e: never) => void>) => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.install({ waitUntil: (p: Promise<unknown>) => (done = p) } as never);
    await done;
  };

  // A new build's worker fills its own cache before it takes over.
  {
    const { listeners, calls, has } = load({
      netByPath: { "/": response(PAGE), ...assets },
      cachedIn: { [OLD_BUILD]: { "/_next/static/chunks/same.js": response("SAME") } },
    });
    await install(listeners);
    check("installing caches the home screen", has(BUILD_CACHE, "/"), true);
    check("and the stylesheet it names", has(BUILD_CACHE, "/_next/static/chunks/app.css"), true);
    check("and a script this deploy changed", has(BUILD_CACHE, "/_next/static/chunks/changed.js"), true);
    check("and one it did not", has(BUILD_CACHE, "/_next/static/chunks/same.js"), true);
    check(
      "an unchanged script is copied, not downloaded again",
      calls.fetched.includes("/_next/static/chunks/same.js"),
      false,
    );
    check("an escaped address is one file, fetched once", calls.fetched.filter((p) => p.includes("changed")).length, 1);
    check("nothing is fetched that the page did not name", calls.fetched.length, 3);
    check("the worker still takes over", calls.skippedWaiting, 1);
  }

  // Signed out, the home screen is a redirect to /login. Keeping that would pin
  // the login screen at "/" — and the worker must install regardless.
  {
    const { listeners, calls, has } = load({
      netByPath: { "/": response("LOGIN", { redirected: true }) },
    });
    await install(listeners);
    check("installing signed out caches no page", has(BUILD_CACHE, "/"), false);
    check("installing signed out fetches nothing else", calls.fetched.length, 1);
    check("installing signed out still installs", calls.skippedWaiting, 1);
  }

  {
    const { listeners, calls, has } = load({ netFails: true });
    await install(listeners);
    check("installing offline caches no page", has(BUILD_CACHE, "/"), false);
    check("installing offline still installs", calls.skippedWaiting, 1);
  }

  // One asset the server cannot produce costs that asset and nothing else.
  {
    const { listeners, has } = load({
      netByPath: {
        "/": response(PAGE),
        ...assets,
        "/_next/static/chunks/changed.js": response("Not found", { ok: false, status: 404 }),
      },
    });
    await install(listeners);
    check("a missing asset is never cached", has(BUILD_CACHE, "/_next/static/chunks/changed.js"), false);
    check("a missing asset does not cost the others", has(BUILD_CACHE, "/_next/static/chunks/app.css"), true);
    check("a missing asset does not cost the page", has(BUILD_CACHE, "/"), true);
  }

  // The open straight after a deploy, under the *old* worker: the old page is
  // served, and the new build's page comes back behind it naming scripts this
  // phone has never had. They are fetched then, behind a drawn screen.
  {
    const { listeners, calls, has } = load({
      cached: response("OLD PAGE"),
      netByPath: { "/": response(PAGE), ...assets },
      cachedIn: { [BUILD_CACHE]: { "/_next/static/chunks/same.js": response("SAME") } },
    });
    const event = pageLoad("https://app.test/");
    listeners.fetch(event);
    check("after a deploy the old page is still served at once", (await event.responded()).body, "OLD PAGE");
    await settle();
    check("the new page replaces it", has(BUILD_CACHE, "/") && calls.cached.includes(PAGE), true);
    check("the new build's script arrives with it", has(BUILD_CACHE, "/_next/static/chunks/changed.js"), true);
    check("a script already here is not fetched again", calls.fetched.includes("/_next/static/chunks/same.js"), false);
  }

  // The ordinary open, with no deploy in between: everything the page names is
  // already here, so revalidating must cost the one request it always did.
  {
    const { listeners, calls } = load({
      cached: response(PAGE),
      netByPath: { "/": response(PAGE), ...assets },
      cachedIn: { [BUILD_CACHE]: assets },
    });
    const event = pageLoad("https://app.test/");
    listeners.fetch(event);
    await event.responded();
    await settle();
    check("an ordinary open costs one request", calls.fetches, 1);
  }

  // A page not in the cache is about to ask for its own assets; fetching them
  // here as well would download every script twice.
  {
    const { listeners, calls } = load({ netByPath: { "/": response(PAGE), ...assets } });
    const event = pageLoad("https://app.test/");
    listeners.fetch(event);
    await event.responded();
    await settle();
    check("an uncached page's assets are left to the page", calls.fetches, 1);
  }

  // Audio and API traffic stay on the network — see the header of sw.js.
  {
    const { listeners } = load({ cached: response("OLD"), netResponse: response("NEW") });
    let responded: unknown = undefined;
    listeners.fetch({
      request: {
        url: "https://app.test/api/plays",
        method: "GET",
        mode: "cors",
        destination: "",
        headers: { has: () => false },
      },
      respondWith: (p) => {
        responded = p;
      },
      waitUntil: () => {},
    });
    check("api requests are left alone", responded, undefined);
  }

  {
    const { listeners } = load({ netResponse: response("NEW") });
    let responded: unknown = undefined;
    listeners.fetch({
      request: {
        url: "https://app.test/api/files/x.mp3",
        method: "GET",
        mode: "cors",
        destination: "audio",
        headers: { has: (n: string) => n === "range" },
      },
      respondWith: (p) => {
        responded = p;
      },
      waitUntil: () => {},
    });
    check("ranged audio requests are left alone", responded, undefined);
  }

  /*
   * Photos and cover art. Home opens with nine of these and they are the
   * largest thing it downloads — several times the JavaScript — so the cost of
   * getting this branch wrong is the whole reason it exists.
   */

  // The win: a photo already on the device costs no request at all.
  {
    const { listeners, calls } = load({
      cachedMedia: { "/api/files/reciters/a.jpg": response("PHOTO") },
      netResponse: response("FROM NETWORK"),
    });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    check("a cached photo is served from the cache", await bodyOf(await event.responded()!), "PHOTO");
    await settle();
    check("a cached photo costs no request", calls.fetches, 0);
  }

  // First sight of one: fetched, and kept.
  {
    const { listeners, calls } = load({ netResponse: response("PHOTO") });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    check("an uncached photo falls through to the network", await bodyOf(await event.responded()!), "PHOTO");
    await event.settled();
    check("an uncached photo is cached", calls.cached[0], "PHOTO");
  }

  /*
   * Every stored picture is asked for at /api/files since Dec 4 2026
   * (lib/picture-src.ts): a tester's phone refused the bucket's host to the
   * page and let this worker reach it. The files route answers a 308 to the
   * bucket. Asked as the <img> asks (no-cors) the answer across that redirect
   * is opaque, status 0, never kept; so the worker asks in cors mode and
   * keeps what came back through the redirect. The old worker kept nothing
   * that had been redirected, so each of these was asked for on every open.
   */
  {
    const { listeners, calls } = load({ netResponse: response("FROM BUCKET", { redirected: true }) });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    check("a picture is fetched by the worker from the bucket", await bodyOf(await event.responded()!), "FROM BUCKET");
    await event.settled();
    check("asked in cors mode, so it can be kept", calls.modes[0], "cors");
    check("a picture that came through the bucket redirect is kept", calls.cached[0], "FROM BUCKET");
  }

  // A bucket that doesn't allow this origin (localhost): still drawn, as the
  // <img> asked, uncached.
  {
    const { listeners, calls } = load({ netResponse: response("OPAQUE"), corsRefused: true });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    check("a picture the bucket refuses cors for is still drawn", await bodyOf(await event.responded()!), "OPAQUE");
    await event.settled();
    check("asked again as the page asked it", calls.modes[1], "no-cors");
    check("and not kept", calls.cached.length, 0);
  }

  /*
   * Which cache it lands in is the load-bearing part. Naming it after the
   * build — the way the page cache is named — would throw every photograph
   * away on each deploy and re-download bytes that cannot have changed, since
   * a re-upload is a new uuid rather than a new body at the old one.
   */
  {
    const { listeners, calls } = load({ netResponse: response("PHOTO") });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    await event.responded();
    await event.settled();
    check("photos go to the build-independent cache", calls.putTo[0], MEDIA_CACHE);
  }

  /*
   * Discover's night scenes go there too (Dec 12 2026). Kept in the build's
   * cache, every deploy emptied them, and the first Discover after one drew
   * its slide before the picture had come down again: the owner saw
   * "another background for a sec". Their address names what they are as
   * drawn (`?v=`), so keeping them past a deploy can't keep a stale one.
   */
  {
    const { listeners, calls } = load({ netResponse: response("SCENE") });
    const event = imageLoad("https://app.test/discover-scenes/water-1.webp?v=12f7ca5c");
    listeners.fetch(event);
    check("a night scene is fetched once", await bodyOf(await event.responded()!), "SCENE");
    await event.settled();
    check("and kept where a deploy doesn't reach", calls.putTo[0], MEDIA_CACHE);
  }
  {
    const { listeners, calls } = load({
      cachedMedia: { "/discover-scenes/water-1.webp": response("SCENE") },
      netResponse: response("FROM NETWORK"),
    });
    const event = imageLoad("https://app.test/discover-scenes/water-1.webp?v=12f7ca5c");
    listeners.fetch(event);
    check("a kept night scene is drawn from the phone", await bodyOf(await event.responded()!), "SCENE");
    await settle();
    check("and costs no request", calls.fetches, 0);
  }

  // Signed out, the scene's address answers the sign-in page (proxy.ts),
  // followed to a 200. Kept, it would stand in for the scene past every
  // deploy, where the build's cache used to drop it with the next one.
  {
    const { listeners, calls } = load({ netResponse: response("LOGIN", { redirected: true, type: "text/html; charset=utf-8" }) });
    const event = imageLoad("https://app.test/discover-scenes/water-1.webp?v=12f7ca5c");
    listeners.fetch(event);
    await event.responded();
    await event.settled();
    check("a sign-in page in place of a scene is never kept", calls.cached.length, 0);
  }

  // The other half of that: the deploy sweep has to spare it.
  {
    const { listeners, calls } = load({
      netResponse: response("x"),
      existingCaches: [BUILD_CACHE, MEDIA_CACHE, "recitations-oldbuild"],
    });
    listeners.activate({ waitUntil: (p: Promise<unknown>) => void p } as never);
    await settle();
    check("a deploy drops the previous build's cache", calls.deleted.includes("recitations-oldbuild"), true);
    check("a deploy keeps the photo cache", calls.deleted.includes(MEDIA_CACHE), false);
    check("a deploy keeps its own cache", calls.deleted.includes(BUILD_CACHE), false);
  }

  // A 404 or a session-less redirect to /login would otherwise be stored under
  // the photo's own URL and outlive the thing that caused it.
  {
    const { listeners, calls } = load({ netResponse: response("Not found", { ok: false, status: 404 }) });
    const event = imageLoad("https://app.test/api/files/reciters/gone.jpg");
    listeners.fetch(event);
    check("a missing photo is still served", await bodyOf(await event.responded()!), "Not found");
    await event.settled();
    check("a missing photo is never cached", calls.cached.length, 0);
  }

  {
    const { listeners, calls } = load({ netResponse: response("LOGIN", { redirected: true, type: "text/html; charset=utf-8" }) });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    await event.responded();
    await event.settled();
    check("a sign-in page in place of a photo is never cached", calls.cached.length, 0);
  }

  /*
   * Recitations share the /api/files/ prefix with the pictures, and a 206 is
   * not storable in the Cache API — putting one there is what breaks seeking
   * on iOS. `destination` is what separates them, so it is worth a check of
   * its own that a non-image under the same prefix is left alone even when it
   * arrives without a Range header (iOS probes with a plain GET first).
   */
  {
    const { listeners } = load({ netResponse: response("MP3") });
    let responded: unknown = undefined;
    listeners.fetch({
      request: {
        url: "https://app.test/api/files/audio/x.mp3",
        method: "GET",
        mode: "cors",
        destination: "audio",
        headers: { has: () => false },
      },
      respondWith: (p) => {
        responded = p;
      },
      waitUntil: () => {},
    });
    check("unranged audio is still left alone", responded, undefined);
  }

  // The cache is bounded, or a long-lived install grows without limit.
  {
    const seeded: Record<string, FakeResponse> = {};
    for (let i = 0; i < 400; i++) {
      seeded[`/api/files/reciters/old-${i}.jpg`] = response(`OLD${i}`);
    }
    const { listeners, calls } = load({ cachedMedia: seeded, netResponse: response("NEW") });
    const event = imageLoad("https://app.test/api/files/reciters/new.jpg");
    listeners.fetch(event);
    await event.responded();
    await event.settled();
    check(
      "a full photo cache evicts the oldest entry",
      calls.deleted[0],
      "/api/files/reciters/old-0.jpg",
    );
    check("and evicts only what it has to", calls.deleted.length, 1);
  }

  /*
   * The two audio addresses take a URL and answer with what is there. Until
   * Nov 29 2026 the worker took any http(s) one, page loads included, so a
   * link could put another site's page under this site's address. Each case
   * here is one the old worker answered.
   */
  {
    let lastFetched: string[] = [];
    const audioAsk = (url: string, mode = "cors") => {
      const { listeners, calls } = load({ netResponse: response("X") });
      lastFetched = calls.fetched;
      let responded: unknown = undefined;
      listeners.fetch({
        request: { url, method: "GET", mode, destination: mode === "navigate" ? "document" : "audio", headers: { has: () => false } },
        respondWith: (p) => {
          responded = p;
        },
        waitUntil: () => {},
      });
      return responded !== undefined;
    };
    const u = (target: string) => encodeURIComponent(target);
    check("a foreign site is not fetched as levelled audio", audioAsk(`https://app.test/level-audio?u=${u("https://evil.example/x.html")}&g=0`), false);
    check("a foreign site is not redirected to from offline audio", audioAsk(`https://app.test/offline-audio?u=${u("https://evil.example/login")}`), false);
    check("a lookalike host is refused", audioAsk(`https://app.test/level-audio?u=${u("https://mp3quran.net.evil.example/a.mp3")}&g=0`), false);
    // Opened as a page it is an ordinary page load: the worker asks the
    // server for /level-audio itself, whose route allowlists, and never
    // fetches the target.
    audioAsk(`https://app.test/level-audio?u=${u("https://server8.mp3quran.net/a/001.mp3")}&g=0`, "navigate");
    await settle();
    check("a page load of an audio address is left to the server", lastFetched.some((f) => f.includes("mp3quran.net/a/001")), false);
    check("mp3quran is still levelled", audioAsk(`https://app.test/level-audio?u=${u("https://server8.mp3quran.net/a/001.mp3")}&g=2`), true);
    check("the bucket is still levelled", audioAsk(`https://app.test/level-audio?u=${u("https://pub-abc.r2.dev/audio/x.mp3")}&g=0`), true);
    // A mushaf streamed from archive.org (lib/streamed-audio.ts, Dec 1 2026).
    check("archive.org is levelled", audioAsk(`https://app.test/level-audio?u=${u("https://archive.org/download/AbdulMajidRahman/067Al-mulk.mp3")}&g=2`), true);
    check("an archive.org lookalike is refused", audioAsk(`https://app.test/level-audio?u=${u("https://archive.org.evil.example/a.mp3")}&g=0`), false);
    check("this site's own files still play offline", audioAsk(`https://app.test/offline-audio?u=${u("https://app.test/api/files/audio/x.mp3")}`), true);
  }

  // Settings → Testers lists sign-in codes behind a 15-minute unlock; a kept
  // copy would outlive it.
  {
    for (const path of ["/account/testers", "/account/timings", "/admin", "/admin/import", "/c/K7QM-2XPA", "/join/K7QM-2XPA", "/g/K7QM-2XPA"]) {
      const { listeners } = load({ netResponse: response("PAGE") });
      const event = pageLoad(`https://app.test${path}`);
      listeners.fetch(event);
      check(`${path} is not answered from the page cache`, event.responded(), undefined);
    }
    const { listeners } = load({ netResponse: response("PAGE") });
    const event = pageLoad("https://app.test/account");
    listeners.fetch(event);
    check("/account itself still is", event.responded() !== undefined, true);
  }

  // Library and Downloaded for a phone with something downloaded (Dec 22 2026):
  // with no signal both said "You're offline".
  {
    const flight = (body: string) => response(body, { type: "text/x-component" });
    const kept = "/library/downloaded?kept-tap=1";
    const tap = (path: string, extra: string[] = []) => {
      const event = pageLoad(`https://app.test${path}`);
      event.request.mode = "cors";
      event.request.destination = "";
      event.request.headers = { has: (n: string) => ["RSC", ...extra].includes(n) };
      return event;
    };
    const message = async (l: Record<string, (e: FetchEvent) => void>) => {
      const waits: Promise<unknown>[] = [];
      l.message({ data: "keep-screens", waitUntil: (p: Promise<unknown>) => waits.push(p) } as unknown as FetchEvent);
      await Promise.all(waits);
    };
    const some = { "layl-downloads": { "/a.mp3": response("AUDIO") } };
    const asked = load({ cachedIn: some, netResponse: flight("SCREEN") });
    await message(asked.listeners);
    check("Downloaded is kept as a page", asked.has(BUILD_CACHE, "/library/downloaded"), true);
    check("and as a tap asks for it", asked.has(BUILD_CACHE, kept), true);
    const before = asked.calls.fetches;
    await message(asked.listeners);
    check("asked again, nothing is fetched", asked.calls.fetches - before, 0);
    const none = load({ netResponse: flight("SCREEN") });
    await message(none.listeners);
    check("nothing downloaded, nothing fetched", none.calls.fetches, 0);

    const off = load({ netFails: true, cachedIn: { [BUILD_CACHE]: { [kept]: flight("KEPT") } } });
    const event = tap("/library/downloaded");
    off.listeners.fetch(event);
    check("a tap with no signal gets the kept one", (await event.responded()).body, "KEPT");
    const on = load({ netResponse: flight("FRESH"), cachedIn: { [BUILD_CACHE]: { [kept]: flight("KEPT") } } });
    const live = tap("/library/downloaded");
    on.listeners.fetch(live);
    check("with signal, the network's", (await live.responded()).body, "FRESH");
    const other = tap("/library/liked");
    off.listeners.fetch(other);
    check("another screen's tap is left alone", other.responded(), undefined);
    const friend = pageLoad("https://app.test/f/ABCD-EFGH");
    on.listeners.fetch(friend);
    check("a friend link is never kept", friend.responded(), undefined);
  }

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
