import "server-only";
import { ImageResponse } from "next/og";
import { ARTWORK_EDGE } from "@/lib/image-shrink";

/**
 * The reciter's initials as a picture, for the lock screen — the same tile
 * components/reciter-avatar.tsx draws in the player: the app's green on its
 * raised surface, the letters 40% of the edge.
 *
 * The colours are written out rather than read from the theme because this
 * is rendered on the server into a file; they are --color-surface-2 and
 * --color-accent in app/globals.css, and should move with them.
 *
 * next/og rather than ffmpeg's drawtext or sharp: the server's ffmpeg build
 * isn't known to carry a font, and sharp isn't in the image. next/og ships
 * its own font and renderer inside Next. Returns PNG; the route turns it into
 * the same JPEG square every other artwork is, so the player's `type` stays
 * true for every address it is handed.
 */
export async function initialsArtworkPng(text: string): Promise<Buffer> {
  const e = ARTWORK_EDGE;
  const res = new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#161f2a",
          color: "#34d399",
          fontSize: Math.round(e * 0.4),
          letterSpacing: Math.round(e * 0.03),
          // The bundled font is Regular only, and the tile in the app is
          // semibold; an outline in the letters' own colour makes up the
          // weight. Measured by eye against the player's tile.
          WebkitTextStroke: `${Math.round(e * 0.012)}px #34d399`,
        }}
      >
        {text}
      </div>
    ),
    { width: e, height: e },
  );
  return Buffer.from(await res.arrayBuffer());
}
