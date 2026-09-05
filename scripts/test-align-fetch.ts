/**
 * Covers the bounds on fetching a recitation to disk (`fetchToFile`).
 *
 * These exist because of a measured failure rather than a theoretical one: a
 * 16m18s recitation stalled mid-download during the Sep 2026 backfill and was
 * never abandoned, costing 5h49m before whisper was handed the partial file
 * and failed to decode it. So the cases that matter here are the ones a real
 * host does to you — going quiet halfway, closing early, trickling forever —
 * not the happy path.
 *
 * The truncation case is the subtle one. A short file is not a broken file to
 * anything downstream: it decodes as good audio for the part that arrived, so
 * the alignment matches the opening and is then refused on coverage, which
 * reports a bad recitation instead of a broken transfer.
 *
 *   pnpm test:align-fetch
 */
import { createServer, type Server } from "node:http";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fetchToFile } from "../lib/fetch-audio";

type Case = {
  name: string;
  handler: (res: import("node:http").ServerResponse) => void;
  bounds?: { stallMs?: number; totalMs?: number };
  expect: (outcome: Awaited<ReturnType<typeof fetchToFile>>) => string | null;
};

const BODY = Buffer.from("x".repeat(4096));

const cases: Case[] = [
  {
    name: "a complete download succeeds",
    handler: (res) => {
      res.writeHead(200, { "content-length": String(BODY.length) });
      res.end(BODY);
    },
    expect: (o) => (o.ok ? null : `expected ok, got "${o.reason}"`),
  },
  {
    name: "a body with no content-length still succeeds",
    handler: (res) => {
      res.writeHead(200);
      res.end(BODY);
    },
    expect: (o) => (o.ok ? null : `expected ok, got "${o.reason}"`),
  },
  {
    name: "a host that goes quiet mid-body is abandoned",
    handler: (res) => {
      res.writeHead(200, { "content-length": String(BODY.length * 4) });
      res.write(BODY); // …and then never another byte
    },
    bounds: { stallMs: 250, totalMs: 30_000 },
    expect: (o) =>
      !o.ok && o.reason.includes("no bytes arrived")
        ? null
        : `expected a stall, got ${JSON.stringify(o)}`,
  },
  {
    name: "a body that ends short of content-length is refused, not accepted",
    handler: (res) => {
      res.writeHead(200, { "content-length": String(BODY.length * 4) });
      res.end(BODY); // closes cleanly, having sent a quarter
    },
    expect: (o) =>
      !o.ok && o.reason.includes("stopped at")
        ? null
        : `expected truncation, got ${JSON.stringify(o)}`,
  },
  {
    name: "a download that trickles forever hits the total bound",
    handler: (res) => {
      res.writeHead(200, { "content-length": String(BODY.length * 1000) });
      // Slow but never silent, so only the total bound can stop it.
      const tick = setInterval(() => res.write("x"), 20);
      res.on("close", () => clearInterval(tick));
    },
    bounds: { stallMs: 10_000, totalMs: 400 },
    expect: (o) =>
      !o.ok && o.reason.includes("ran past")
        ? null
        : `expected the total bound, got ${JSON.stringify(o)}`,
  },
  {
    name: "an error status is reported with its code",
    handler: (res) => {
      res.writeHead(404);
      res.end();
    },
    expect: (o) =>
      !o.ok && o.reason.includes("404")
        ? null
        : `expected a 404 reason, got ${JSON.stringify(o)}`,
  },
];

async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "align-fetch-test-"));
  let failures = 0;

  for (const [i, c] of cases.entries()) {
    let server: Server | null = null;
    try {
      server = createServer((_req, res) => c.handler(res));
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as { port: number };

      const started = Date.now();
      const outcome = await fetchToFile(
        `http://127.0.0.1:${port}/audio.mp3`,
        path.join(dir, `case-${i}.mp3`),
        c.bounds ?? {},
      );
      const took = Date.now() - started;

      const problem = c.expect(outcome);
      if (problem) {
        failures++;
        console.error(`✗ ${c.name}\n    ${problem}`);
      } else {
        const detail = outcome.ok ? "ok" : outcome.reason;
        console.log(`✓ ${c.name}  [${took}ms] ${detail}`);
      }
    } finally {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
    }
  }

  await fs.rm(dir, { recursive: true, force: true });

  if (failures > 0) {
    console.error(`\n${failures} of ${cases.length} failed`);
    process.exit(1);
  }
  console.log(`\nall ${cases.length} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
