/**
 * A recitation whose address redirects must still be cut by bytes.
 *
 * The owner's iPhone, Nov 20 2026, on Discover's own panel: "range refused:
 * 200 after a redirect" for every mp3quran recitation. mp3quran had begun
 * answering serverN.mp3quran.net with a 301 to cdn.mp3quran.net, and that
 * phone does not carry a Range header across a redirect to another host, so
 * the CDN sent the whole file and the passage was played by seeking it —
 * the slow way, for most of the library. The iOS Simulator and Playwright's
 * WebKit both keep the header, so neither showed it; this test stands in for
 * the phone with a fetch that drops it, against real servers.
 *
 * Checks: the head is read, a later range comes back as that range, and once
 * the real address is known the redirect is not asked again.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { headOf, rangeOf } from "../lib/clip-fetch";

const FRAME = 417; // 128 kbps, 44.1 kHz, no padding
const file = new Uint8Array(FRAME * 400);
for (let i = 0; i < file.length; i += FRAME) file.set([0xff, 0xfb, 0x90, 0x00], i);

const listen = (handler: http.RequestListener) =>
  new Promise<http.Server>((resolve) => {
    const s = http.createServer(handler).listen(0, "127.0.0.1", () => resolve(s));
  });
const port = (s: http.Server) => (s.address() as AddressInfo).port;

async function main() {
  const hits = { old: 0, cdn: 0 };
  const cdn = await listen((req, res) => {
    hits.cdn++;
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? "");
    if (!m) {
      res.writeHead(200, { "content-type": "audio/mpeg", "content-length": file.length });
      return res.end(file);
    }
    const from = Number(m[1]);
    const to = Math.min(file.length - 1, Number(m[2]));
    res.writeHead(206, { "content-type": "audio/mpeg", "content-range": `bytes ${from}-${to}/${file.length}` });
    res.end(file.subarray(from, to + 1));
  });
  const old = await listen((_req, res) => {
    hits.old++;
    res.writeHead(301, { location: `http://localhost:${port(cdn)}/audio/x.mp3` });
    res.end();
  });

  // The phone: a redirect to another host is followed without the Range.
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const first = await real(input, { ...init, redirect: "manual" });
    const to = first.headers.get("location");
    if (first.status < 300 || first.status >= 400 || !to) return first;
    const res = await real(to, { signal: init?.signal });
    Object.defineProperty(res, "redirected", { value: true });
    return res;
  }) as typeof fetch;

  const url = `http://127.0.0.1:${port(old)}/basit/111.mp3`;
  const failures: string[] = [];
  const check = (ok: boolean, what: string) => {
    console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
    if (!ok) failures.push(what);
  };

  const head = await headOf(url);
  check(head !== null && head.bytesPerSecond === 16000, `head read through the redirect (${JSON.stringify(head)})`);
  const oldAfterHead = hits.old;
  const bytes = await rangeOf(url, FRAME * 10, FRAME * 20);
  check(bytes !== null && bytes.length === FRAME * 10, `a range comes back as that range (${bytes?.length ?? "null"} bytes)`);
  check(bytes !== null && bytes[0] === 0xff && bytes[1] === 0xfb, "…and starts where it was asked to");
  check(hits.old === oldAfterHead, `the redirect is asked once, not per request (${hits.old} then ${oldAfterHead})`);

  old.close();
  cdn.close();
  if (failures.length) {
    console.error(`\n${failures.length} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}
void main();
