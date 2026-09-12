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
  clone: () => FakeResponse;
};

function response(
  body: Body,
  {
    ok = true,
    redirected = false,
    status = 200,
  }: { ok?: boolean; redirected?: boolean; status?: number } = {},
): FakeResponse {
  return {
    ok,
    status,
    redirected,
    body,
    clone: () => response(body, { ok, redirected, status }),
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
  netFails = false,
  existingCaches,
}: {
  cached?: FakeResponse;
  /** Seeded into the media cache, keyed by path. */
  cachedMedia?: Record<string, FakeResponse>;
  netResponse?: FakeResponse;
  netFails?: boolean;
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

  const calls = {
    fetches: 0,
    cached: [] as Body[],
    /** Which cache each put went to, in order. */
    putTo: [] as string[],
    deleted: [] as string[],
  };

  const cacheFor = (name: string) => ({
    put: async (req: { url: string }, res: FakeResponse) => {
      calls.cached.push(res.body);
      calls.putTo.push(name);
      storeFor(name).set(new URL(req.url).pathname, res);
    },
    match: async (req: string | { url: string }) =>
      storeFor(name).get(typeof req === "string" ? req : new URL(req.url).pathname),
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
      skipWaiting: () => {},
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
    fetch: async () => {
      calls.fetches++;
      if (netFails) throw new Error("offline");
      return netResponse;
    },
    URL,
    Promise,
    console,
  };
  context.globalThis = context;
  createContext(context);
  runInContext(readFileSync("public/sw.js", "utf8"), context);

  return { listeners, calls };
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
    check("a cached photo is served from the cache", (await event.responded()!).body, "PHOTO");
    await settle();
    check("a cached photo costs no request", calls.fetches, 0);
  }

  // First sight of one: fetched, and kept.
  {
    const { listeners, calls } = load({ netResponse: response("PHOTO") });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    check("an uncached photo falls through to the network", (await event.responded()!).body, "PHOTO");
    await event.settled();
    check("an uncached photo is cached", calls.cached[0], "PHOTO");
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
    check("a missing photo is still served", (await event.responded()!).body, "Not found");
    await event.settled();
    check("a missing photo is never cached", calls.cached.length, 0);
  }

  {
    const { listeners, calls } = load({ netResponse: response("LOGIN", { redirected: true }) });
    const event = imageLoad("https://app.test/api/files/reciters/a.jpg");
    listeners.fetch(event);
    await event.responded();
    await event.settled();
    check("a redirected photo is never cached", calls.cached.length, 0);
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
    for (let i = 0; i < 60; i++) {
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

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
