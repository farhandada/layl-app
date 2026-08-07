import type { NextRequest } from "next/server";
import { getObject, objectSize } from "@/lib/storage";

// Streams from disk / R2, so this must not run on the Edge runtime.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string[] }> };

/**
 * Parses a single-range `bytes=start-end` header against a known total size.
 * Returns null for absent/unsatisfiable/multi-range headers, in which case the
 * caller should fall back to a plain 200.
 */
function parseRange(
  header: string | null,
  total: number,
): { start: number; end: number } | null {
  if (!header) return null;

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  let start: number;
  let end: number;

  if (rawStart === "") {
    // "bytes=-500" means the final 500 bytes.
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? total - 1 : Number(rawEnd);
  }

  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start > end || start >= total) return null;

  return { start, end: Math.min(end, total - 1) };
}

export async function GET(req: NextRequest, ctx: Ctx) {
  const { key: segments } = await ctx.params;
  const key = segments.join("/");

  let total: number | null;
  try {
    total = await objectSize(key);
  } catch {
    return new Response("Storage error", { status: 500 });
  }
  if (total === null) return new Response("Not found", { status: 404 });

  const range = parseRange(req.headers.get("range"), total);

  // A range we could not satisfy must be answered with 416, not silently ignored.
  if (req.headers.get("range") && !range) {
    return new Response("Range not satisfiable", {
      status: 416,
      headers: { "Content-Range": `bytes */${total}`, "Accept-Ranges": "bytes" },
    });
  }

  const object = await getObject(key, range ?? undefined);
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers({
    "Content-Type": object.contentType,
    "Accept-Ranges": "bytes",
    // Content is immutable: every upload gets a fresh key.
    "Cache-Control": "public, max-age=31536000, immutable",
  });

  if (range) {
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
    headers.set("Content-Length", String(range.end - range.start + 1));
    return new Response(object.stream, { status: 206, headers });
  }

  headers.set("Content-Length", String(total));
  return new Response(object.stream, { status: 200, headers });
}

// iOS Safari probes with HEAD before it will stream audio.
export async function HEAD(_req: NextRequest, ctx: Ctx) {
  const { key: segments } = await ctx.params;
  const key = segments.join("/");

  const total = await objectSize(key).catch(() => null);
  if (total === null) return new Response(null, { status: 404 });

  const { guessContentType } = await import("@/lib/storage");
  return new Response(null, {
    status: 200,
    headers: {
      "Content-Type": guessContentType(key),
      "Content-Length": String(total),
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
