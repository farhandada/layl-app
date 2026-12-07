/**
 * Discover's one stream (lib/clip-stream.ts): each passage stays in its own
 * stretch of the timeline, however long the passage runs.
 *
 * The owner's recording, Dec 7 2026: Al-Ghashiyah on screen, ayat 1 and 2
 * lit, and for five seconds another reciter finishing Al-An'am 6:54-55 —
 * the tail of the passage before it, a section over 150s, written over the
 * start of the next one's stretch (SLOT_SECONDS was 150 after passages were
 * let run to 180).
 *
 * The real stream code, bundled into a page in Playwright's WebKit: a
 * 175-second passage and the next one, each its own file, the next one's
 * opening fetched ahead (as the feed does) and then the long one played so
 * its rest comes in. The next passage's stretch must begin with its own
 * audio, not the end of the long one.
 *
 *   pnpm test:clip-stream
 *
 * Seen to fail on the code before the fix: the long passage ran into the
 * next stretch (one buffered range from 0 to ~175s across the next at 150).
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { launchWebKit } from "./webkit-ready";
import type { ClipStream } from "@/lib/clip-stream";

type Esbuild = {
  build(o: Record<string, unknown>): Promise<{ outputFiles: { text: string }[] }>;
};
type Passage = Parameters<ClipStream["prepare"]>[0];

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}

const LONG = 175;
const NEXT = 40;

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "clip-stream-"));
  // CBR with an Info head, as every stored file is: cuttable by bytes.
  const mp3 = (name: string, seconds: number, hz: number) => {
    const out = join(dir, name);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${hz}:duration=${seconds}`, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", out]);
    return readFileSync(out);
  };
  const files: Record<string, Buffer> = { "/long.mp3": mp3("long.mp3", LONG, 440), "/next.mp3": mp3("next.mp3", NEXT, 880) };

  // esbuild comes with tsx; reached through it rather than added.
  const req = createRequire(import.meta.url);
  const esbuild = req(req.resolve("esbuild", { paths: [dirname(req.resolve("tsx"))] })) as Esbuild;
  const bundle = await esbuild.build({
    stdin: {
      contents: `import { createStream, SLOT_SECONDS } from "@/lib/clip-stream"; (window as any).__s = { createStream, SLOT_SECONDS };`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
    tsconfig: "tsconfig.json",
    logLevel: "silent",
  });
  const js = bundle.outputFiles[0].text;

  const browser = await launchWebKit();
  const page = await browser.newPage();
  // tsx names the functions handed to page.evaluate with a helper the page lacks.
  await page.addInitScript("window.__name = (f) => f");
  await page.route("http://audio.test/**", async (route) => {
    const url = new URL(route.request().url());
    const body = files[url.pathname];
    if (!body) return route.fulfill({ status: 404 });
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers()["range"] ?? "");
    if (!m) return route.fulfill({ status: 200, body, headers: { "content-type": "audio/mpeg", "access-control-allow-origin": "*" } });
    const from = Number(m[1]);
    const to = Math.min(body.length - 1, m[2] ? Number(m[2]) : body.length - 1);
    return route.fulfill({
      status: 206,
      body: body.subarray(from, to + 1),
      headers: {
        "content-type": "audio/mpeg",
        "content-range": `bytes ${from}-${to}/${body.length}`,
        "access-control-allow-origin": "*",
        "access-control-expose-headers": "content-range",
      },
    });
  });
  await page.route("http://app.test/", (route) => route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><body><script>${js}</script></body>` }));
  await page.goto("http://app.test/");

  const out = await page.evaluate(
    async ({ LONG, NEXT }) => {
      const { createStream, SLOT_SECONDS } = (window as unknown as { __s: { createStream: (el: HTMLAudioElement) => ClipStream; SLOT_SECONDS: number } }).__s;
      const el = document.createElement("audio");
      el.muted = true;
      document.body.append(el);
      const s = createStream(el);
      const clip = (id: string, file: string, end: number) => (({
        id,
        track: { id, audioUrl: `http://audio.test/${file}`, surahName: id, loudnessLufs: null, truePeakDb: null },
        ayahFrom: 1,
        ayahTo: 1,
        startSeconds: 0,
        endSeconds: end,
        ayat: [],
        following: false,
      }) as unknown as Passage);
      const long = clip("long", "long.mp3", LONG - 0.5);
      const next = clip("next", "next.mp3", NEXT - 0.5);
      await s.prepare(long);
      // The next passage's opening is in before the long one's rest, as in the feed.
      await s.prepare(next);
      void s.start(long).catch(() => {});
      const ranges = () => {
        const r: [number, number][] = [];
        for (let i = 0; i < el.buffered.length; i++) r.push([el.buffered.start(i), el.buffered.end(i)]);
        return r;
      };
      // Until the long passage's rest has all come in (or 20s).
      const t0 = performance.now();
      while (performance.now() - t0 < 20_000) {
        const r = ranges();
        if (r.some(([a, b]) => a <= 0.1 && b >= LONG - 2)) break;
        await new Promise((res) => setTimeout(res, 100));
      }
      el.pause();
      return { slot: SLOT_SECONDS, ranges: ranges() };
    },
    { LONG, NEXT },
  );
  await browser.close();

  const fmt = out.ranges.map(([a, b]) => `${a.toFixed(1)}-${b.toFixed(1)}`).join(" ");
  const nextAt = out.slot;
  check("the long passage came in whole", out.ranges.some(([a, b]) => a <= 0.1 && b >= LONG - 2), fmt);
  const holdingNext = out.ranges.find(([a, b]) => a <= nextAt + 0.1 && b > nextAt + 1);
  check("the next passage's stretch starts with its own audio", !!holdingNext && holdingNext[0] >= nextAt - 0.1, `next at ${nextAt}, buffered ${fmt}`);
  check("nothing of the long passage reaches past its stretch", out.ranges.every(([a, b]) => !(a < nextAt - 0.1 && b > nextAt + 0.1)), fmt);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
