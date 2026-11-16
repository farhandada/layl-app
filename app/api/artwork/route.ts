import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { squareArtwork } from "@/lib/image-shrink";
import { verifiedArtworkKey } from "@/lib/artwork-url";
import { getObject, objectSize, putObject } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The lock screen's picture for a recitation: always a 512px square JPEG.
 *
 *   /api/artwork?k=<storage key>&s=<signature>      see lib/artwork-url.ts
 *
 * Public in proxy.ts, deliberately, because iOS fetches lock-screen artwork
 * with no cookies — and answerable only for a signed address, which is what
 * keeps that from being a hole in the gate.
 *
 * The player used to hand iOS the photograph itself, in whatever shape and
 * format it was stored — tall, wide, 200px, AVIF — and iOS drew the Now
 * Playing tile to match. See `squareArtwork` for what is made of it instead.
 *
 * Made once per picture and kept: the square is stored beside the original
 * under a key derived from the original's, so the second request for it is a
 * read. That matters on the box this runs on, where ffmpeg starting up is a
 * noticeable fraction of a second and the lock screen asks again on every
 * track change. A re-uploaded photo is a new key and so a new square; nothing
 * here ever needs invalidating.
 *
 */
export async function GET(req: NextRequest) {
  const key = verifiedArtworkKey(
    req.nextUrl.searchParams.get("k"),
    req.nextUrl.searchParams.get("s"),
  );
  // 404, not 401: an unsigned request should learn nothing about what exists.
  if (!key) return new Response("Not found", { status: 404 });

  const squareKey = `artwork/${createHash("sha1").update(key).digest("hex")}.jpg`;

  try {
    if ((await objectSize(squareKey)) === null) {
      const original = await getObject(key);
      if (!original) return new Response("Not found", { status: 404 });

      const input = Buffer.from(await new Response(original.stream).arrayBuffer());
      const square = await squareArtwork(input, key.split(".").pop());
      if (!square.ok) {
        return new Response(`Couldn't draw the artwork: ${square.reason}`, { status: 500 });
      }
      await putObject(squareKey, square.buffer, "image/jpeg");
    }

    const stored = await getObject(squareKey);
    if (!stored) return new Response("Not found", { status: 404 });

    return new Response(stored.stream, {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(stored.size),
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (err) {
    return new Response(`Storage error: ${String(err).slice(0, 200)}`, { status: 500 });
  }
}
