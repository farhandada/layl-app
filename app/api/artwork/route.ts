import type { NextRequest } from "next/server";
import { squareArtwork, wholeCoverArtwork } from "@/lib/image-shrink";
import { verifiedArtworkInitials, verifiedArtworkKey } from "@/lib/artwork-url";
import { initialsArtworkPng } from "@/lib/artwork-initials";
import { artworkSquareKey, getObject, objectSize, putObject } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The lock screen's picture for a recitation: always a 512px square JPEG.
 *
 *   /api/artwork?k=<storage key>&s=<signature>      see lib/artwork-url.ts
 *   /api/artwork?i=<initials>&s=<signature>         a recitation with no picture
 *
 * Public in proxy.ts, deliberately, because iOS fetches lock-screen artwork
 * with no cookies — and answerable only for a signed address, which is what
 * keeps that from being a hole in the gate.
 *
 * The player used to hand iOS the photograph itself, in whatever shape and
 * format it was stored — tall, wide, 200px, AVIF — and iOS drew the Now
 * Playing tile to match. See `squareArtwork` for what is made of it instead.
 *
 * A cover (`covers/`) is drawn whole over a blurred copy of itself, as the
 * player shows it; anything else is cropped square (lib/image-shrink.ts).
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
  const sig = req.nextUrl.searchParams.get("s");
  const text = verifiedArtworkInitials(req.nextUrl.searchParams.get("i"), sig);
  const key = text ? null : verifiedArtworkKey(req.nextUrl.searchParams.get("k"), sig);
  // 404, not 401: an unsigned request should learn nothing about what exists.
  if (!text && !key) return new Response("Not found", { status: 404 });

  // Initials are stored like any other square, under a key no picture can
  // have, so each pair of letters is drawn once for the whole library.
  const squareKey = artworkSquareKey(text ? `initials/${text}` : key!);

  try {
    if ((await objectSize(squareKey)) === null) {
      let input: Buffer;
      let ext: string | undefined;
      if (text) {
        input = await initialsArtworkPng(text);
        ext = "png";
      } else {
        const original = await getObject(key!);
        if (!original) return new Response("Not found", { status: 404 });
        input = Buffer.from(await new Response(original.stream).arrayBuffer());
        ext = key!.split(".").pop();
      }
      // A cover is drawn whole, as the player draws it (components/cover-art.tsx);
      // a reciter's portrait and initials are cropped square, as there.
      // Cropped if drawing it whole fails: the whole cover was shipped
      // without a run of the server's ffmpeg 5.1 behind it, and a crop beats
      // the grey placeholder.
      let square = key?.startsWith("covers/") ? await wholeCoverArtwork(input, ext) : null;
      if (!square?.ok) {
        if (square) console.error(`whole cover artwork failed for ${key}: ${square.reason}`);
        square = await squareArtwork(input, ext);
      }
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
