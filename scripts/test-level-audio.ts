/**
 * Does the service worker's `/level-audio` answer an <audio> element exactly?
 *
 *   pnpm test:level-audio
 *
 * Loads the real public/sw.js (and the public/mp3-gain.js it imports) into a
 * VM with the real Request, Response and streams, stands a fake host up in
 * place of `fetch` — one that honours Range on its CDN address and, like
 * mp3quran, answers its own address with a redirect that loses the Range on
 * an iPhone — and asks for the kinds of range an iPhone asks for. Every
 * answer must be the levelled whole file's same bytes, with the right status
 * and Content-Range; a host that fails must still play, unlevelled.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { createContext, runInContext } from "node:vm";
import { levelBuffer } from "@/lib/mp3-gain";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failures++;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "level-audio-"));
const file = path.join(dir, "a.mp3");
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=20,volume='0.2+0.6*abs(sin(t))':eval=frame",
  "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", file]);
const whole = new Uint8Array(readFileSync(file));
const SIZE = whole.length;
const ORIGIN_URL = "https://server8.mp3quran.net/x/a.mp3";
const CDN_URL = "https://cdn.mp3quran.net/audio/x/a.mp3";

const asked: string[] = [];
let hostDown = false;
async function fakeFetch(input: string | Request, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input.url;
  const headers = new Headers(init?.headers ?? (typeof input === "string" ? {} : input.headers));
  asked.push(`${url} ${headers.get("range") ?? ""}`);
  if (hostDown) throw new TypeError("network down");
  if (url === ORIGIN_URL) {
    // The redirect an iPhone follows without the Range: the whole file, 200.
    const res = new Response(whole.slice(), { status: 200, headers: { "Content-Length": String(SIZE) } });
    Object.defineProperty(res, "redirected", { value: true });
    Object.defineProperty(res, "url", { value: CDN_URL });
    return res;
  }
  if (url === CDN_URL) {
    const m = /bytes=(\d+)-(\d*)/.exec(headers.get("range") ?? "");
    if (!m) return new Response(whole.slice(), { status: 200, headers: { "Content-Length": String(SIZE) } });
    const from = Number(m[1]);
    const to = m[2] === "" ? SIZE - 1 : Math.min(Number(m[2]), SIZE - 1);
    return new Response(whole.slice(from, to + 1), {
      status: 206,
      headers: { "Content-Range": `bytes ${from}-${to}/${SIZE}`, "Content-Length": String(to - from + 1) },
    });
  }
  return new Response(null, { status: 404 });
}

const listeners: Record<string, (e: unknown) => void> = {};
const context: Record<string, unknown> = {
  self: {
    location: { href: "https://app.test/sw.js?v=t", origin: "https://app.test" },
    addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] = fn),
    skipWaiting: () => {},
    clients: { claim: () => {} },
  },
  caches: { open: async () => ({ match: async () => undefined }), match: async () => undefined, keys: async () => [] },
  fetch: fakeFetch,
  Response, Request, Headers, ReadableStream, URL, Map, Set, Promise, Uint8Array, Number, console, TypeError,
};
context.importScripts = (p: string) => runInContext(readFileSync(`public${p}`, "utf8"), context);
context.globalThis = context;
createContext(context);
runInContext(readFileSync("public/sw.js", "utf8"), context);

async function ask(steps: number, range?: string, target = ORIGIN_URL): Promise<Response> {
  const request = new Request(`https://app.test/level-audio?u=${encodeURIComponent(target)}&g=${steps}`, {
    headers: range ? { Range: range } : {},
  });
  let responded: Promise<Response> | undefined;
  listeners.fetch({ request, respondWith: (p: Promise<Response>) => (responded = p), waitUntil: () => {} });
  if (!responded) throw new Error("the worker didn't answer /level-audio");
  return responded;
}
const bytes = async (r: Response) => new Uint8Array(await r.arrayBuffer());
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

(async () => {
  for (const steps of [3, -2]) {
    const levelled = levelBuffer(whole.slice(), steps);

    const r1 = await ask(steps, "bytes=0-1");
    check(`${steps}: the probe for two bytes is a 206 of two bytes`, r1.status === 206 && (await bytes(r1)).length === 2 && r1.headers.get("content-range") === `bytes 0-1/${SIZE}`);

    const r2 = await ask(steps, "bytes=1000-150000");
    check(`${steps}: a range from mid-frame is the levelled file's same bytes`, same(await bytes(r2), levelled.subarray(1000, 150001)), r2.headers.get("content-range") ?? "");

    const r3 = await ask(steps, "bytes=200000-");
    check(`${steps}: an open range runs to the end, levelled`, r3.status === 206 && same(await bytes(r3), levelled.subarray(200000)));

    const r4 = await ask(steps);
    check(`${steps}: no range is the whole file, levelled, 200`, r4.status === 200 && same(await bytes(r4), levelled));

    const r5 = await ask(steps, `bytes=${SIZE + 10}-`);
    check(`${steps}: past the end is a 416`, r5.status === 416);
  }
  check("the redirect that drops Range is remembered: later ranges go straight to the CDN",
    asked.filter((a) => a.startsWith(ORIGIN_URL)).length === 1, asked.filter((a) => a.startsWith(ORIGIN_URL)).join(" | "));
  check("a range is read with padding either side", asked.some((a) => a.endsWith("bytes=0-154096")));

  const zero = await ask(0, "bytes=5000-9999", CDN_URL);
  check("0 steps passes the bytes through untouched", same(await bytes(zero), whole.subarray(5000, 10000)));

  hostDown = true;
  let played = false;
  try {
    await ask(3, "bytes=0-99");
  } catch {
    played = false;
  }
  // With the host down the fallback fetch fails too; what matters is that the
  // worker tried the plain fetch rather than leaving the element hanging.
  played = asked.filter((a) => a.includes("bytes=0-99")).length >= 1;
  check("a failing host falls back to a plain fetch of the range", played);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `\n${failures} FAILED` : "\nall passed");
  process.exit(failures ? 1 : 0);
})();
