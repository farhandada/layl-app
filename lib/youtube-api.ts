/**
 * Reads a YouTube link's metadata through the Data API instead of yt-dlp.
 *
 * The one thing the deployed app can do for itself. Every yt-dlp call — probe
 * included — is challenged from Render's datacenter IP, which is why imports
 * are queued for a worker on a residential connection at all. An API key is
 * not judged by the address it's called from, so this runs anywhere, and a
 * link queued from the phone can show what it is straight away rather than
 * sitting as a bare URL until the worker eventually gets to it.
 *
 * Free, and stays free: the Data API's 10,000 units/day needs no billing
 * account, and `videos.list` costs 1 unit per call.
 *
 * Metadata only, and display only. There is no endpoint that returns media, so
 * this replaces nothing about the download; and nothing here may become a
 * label — the worker's own probe stays the source of truth for the track, and
 * a reciter's name is never inferred from video metadata.
 */

const API_URL = "https://www.googleapis.com/youtube/v3/videos";

/**
 * Short, because this sits between the tap and the queue confirmation. A
 * pasted link that takes two seconds to acknowledge feels broken, and the
 * preview is a nicety — degrading to no preview beats making the user wait.
 */
const TIMEOUT_MS = 4_000;

/** Every YouTube id is 11 of these. Checked so a malformed URL never becomes a request. */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export type YouTubePreview = {
  title: string;
  channel: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
};

/**
 * The video id in a YouTube URL, across the shapes `HOSTS` in lib/extract.ts
 * already lets through.
 *
 * Returns null for anything else — a channel page, a playlist without a video,
 * a host we don't import from — rather than guessing, since a wrong id would
 * quietly preview the wrong recitation.
 */
export function youtubeVideoId(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.split("/").filter(Boolean);

  // youtu.be/<id>
  if (host === "youtu.be") {
    return VIDEO_ID.test(path[0] ?? "") ? path[0] : null;
  }

  if (host !== "youtube.com" && host !== "m.youtube.com" && host !== "music.youtube.com") {
    return null;
  }

  // /watch?v=<id>
  const v = url.searchParams.get("v");
  if (v && VIDEO_ID.test(v)) return v;

  // /shorts/<id>, /embed/<id>, /live/<id> — all the same id in the path.
  if (["shorts", "embed", "live"].includes(path[0] ?? "") && VIDEO_ID.test(path[1] ?? "")) {
    return path[1];
  }

  return null;
}

/**
 * ISO 8601 durations, which is how the API reports length: `PT1H2M3S`.
 *
 * Days are handled because a livestream archive can exceed 24h and comes back
 * as `P1DT…`. Nothing that long is importable, but parsing it is what lets the
 * caller say so instead of treating an unreadable duration as unknown.
 */
export function parseIsoDuration(iso: string): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(iso);
  if (!match) return null;

  const [, days, hours, minutes, seconds] = match;
  if (!days && !hours && !minutes && !seconds) return null;

  return Math.round(
    Number(days ?? 0) * 86400 +
      Number(hours ?? 0) * 3600 +
      Number(minutes ?? 0) * 60 +
      Number(seconds ?? 0),
  );
}

/** The largest thumbnail the API offered. Ordered high to low; not every video has every size. */
function bestThumbnail(thumbnails: unknown): string | null {
  if (!thumbnails || typeof thumbnails !== "object") return null;
  const sizes = thumbnails as Record<string, { url?: unknown } | undefined>;

  for (const key of ["maxres", "standard", "high", "medium", "default"]) {
    const url = sizes[key]?.url;
    if (typeof url === "string" && url) return url;
  }
  return null;
}

/**
 * What the API knows about a link, or null.
 *
 * Null for every failure — no key configured, not a YouTube URL, quota spent,
 * network down, video private or deleted. Callers treat a preview as a bonus
 * and must not branch on *why* it's missing: this runs on the path that queues
 * an import, and an import is not worth refusing over a missing thumbnail.
 */
export async function youtubePreview(rawUrl: string): Promise<YouTubePreview | null> {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  if (!key) return null;

  const id = youtubeVideoId(rawUrl);
  if (!id) return null;

  try {
    const url = new URL(API_URL);
    url.searchParams.set("part", "snippet,contentDetails");
    url.searchParams.set("id", id);
    url.searchParams.set("key", key);

    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;

    const body = (await res.json()) as {
      items?: { snippet?: Record<string, unknown>; contentDetails?: Record<string, unknown> }[];
    };

    // An empty `items` is a 200: the video is private, deleted, or the id was
    // never real. Not an error, just nothing to show.
    const item = body.items?.[0];
    if (!item) return null;

    const title = item.snippet?.title;
    const channel = item.snippet?.channelTitle;
    const duration = item.contentDetails?.duration;

    return {
      title: typeof title === "string" && title.trim() ? title : "Untitled",
      channel: typeof channel === "string" && channel.trim() ? channel : null,
      thumbnailUrl: bestThumbnail(item.snippet?.thumbnails),
      durationSeconds: typeof duration === "string" ? parseIsoDuration(duration) : null,
    };
  } catch {
    return null;
  }
}
