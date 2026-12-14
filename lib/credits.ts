/**
 * What Credits says about where a recitation came from (the owner's pick,
 * Dec 10 2026: "linking the original recitation and giving rights to them").
 *
 * Pure, so the phone's sheet, the API route and `pnpm test:credits` read the
 * same answer. Two facts come from outside: the stored track (its source
 * link, where in that source it starts, its edits) and the SourceCredit row
 * the worker wrote with yt-dlp (who posted it, when, a page to open).
 *
 * A wrong label is worse than none, so every field here is either read off
 * the link or measured, and anything unknown is left out: no channel fetched
 * shows the platform alone, a source that stopped answering offers nothing to
 * open, and a start that can't be placed links the whole video.
 */
import { isNoOp, keepRanges, parseEditMap, toOriginalTime } from "./edit-map";

export type Platform = "youtube" | "instagram" | "tiktok" | "facebook" | "web";

export type CreditSource = {
  platform: Platform;
  /** Who posted it: a channel, an account, or the site that publishes it. */
  who: string | null;
  /** Second line: the platform's name, or "Full mushaf". */
  where: string;
  /** ISO date it was posted, when known. */
  postedAt: string | null;
  /** What tapping the row opens; null = nothing to open. */
  href: string | null;
  /** Seconds into the source that `href` opens at, shown as "from m:ss". */
  opensAt: number | null;
};

/** The published mushaf sites, by host, and what Credits calls them. */
const MUSHAF_SITES: { test: (host: string) => boolean; who: string }[] = [
  { test: (h) => h === "mp3quran.net" || h.endsWith(".mp3quran.net"), who: "mp3quran.net" },
  { test: (h) => h === "archive.org" || h.endsWith(".archive.org"), who: "archive.org" },
  { test: (h) => h.endsWith("qurancentral.com"), who: "Quran Central" },
];

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "").replace(/^m\./, "");
  } catch {
    return null;
  }
}

export function platformOf(url: string): Platform {
  const host = hostOf(url) ?? "";
  if (host === "youtube.com" || host === "youtu.be" || host === "music.youtube.com") return "youtube";
  if (host === "instagram.com") return "instagram";
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
  if (host === "facebook.com" || host === "fb.watch") return "facebook";
  return "web";
}

const PLATFORM_NAME: Record<Exclude<Platform, "web">, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
  facebook: "Facebook",
};

/** "YouTube", "TikTok"…: the site a link is on, by name; null for any other. */
export function platformName(url: string): string | null {
  const platform = platformOf(url);
  return platform === "web" ? null : PLATFORM_NAME[platform];
}

/**
 * A full mushaf's page on the site that publishes it, derived from the file's
 * address. A candidate only: lib/source-credit.ts keeps it once the page is
 * shown to exist (mp3quran answers 404 for a made-up reciter, Dec 10 2026).
 */
export function mushafPage(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  // https://server12.mp3quran.net/maher/004.mp3 → https://mp3quran.net/eng/maher
  // https://cdn.mp3quran.net/audio/<reciter>/r1/007.mp3 names the reciter
  // second (Hassan Saleh's; mp3quran had no page for him, Dec 10 2026).
  if (host === "cdn.mp3quran.net" && parts[0] === "audio" && parts[1]) return `https://mp3quran.net/eng/${parts[1]}`;
  if (host.endsWith(".mp3quran.net") && parts.length >= 2) return `https://mp3quran.net/eng/${parts[parts.length - 2]}`;
  // https://archive.org/download/<item>/<file> → https://archive.org/details/<item>
  if (host === "archive.org" && parts[0] === "download" && parts[1]) return `https://archive.org/details/${parts[1]}`;
  // https://podcasts.qurancentral.com/<reciter>/018.mp3 → https://qurancentral.com/audio/<reciter>/
  if (host.endsWith("qurancentral.com") && parts.length >= 2) return `https://qurancentral.com/audio/${parts[parts.length - 2]}/`;
  return null;
}

/**
 * Where the recitation's first sound is in the source, in whole seconds,
 * rounded down so the link never opens after the recitation has begun.
 *
 * The stored audio of an import starts at `sourceStartSeconds` in the source
 * (a split piece's start; 0 for a whole video), and the edit map's offsets
 * are in that audio. So the first kept stretch, a Fatihah or a part-ayah cut
 * off the front, is added on.
 */
export function opensAtSeconds(sourceStartSeconds: number, editMap: unknown): number {
  const map = parseEditMap(editMap);
  const kept = map.segments.filter((s) => s.keep).sort((a, b) => a.start - b.start);
  const front = kept.length > 0 && map.segments.length > 0 ? kept[0].start : 0;
  const at = (Number.isFinite(sourceStartSeconds) ? Math.max(0, sourceStartSeconds) : 0) + front;
  return Math.floor(at);
}

/**
 * Where a moment of the recitation as the phone plays it (edited time) is in
 * the source, in whole seconds, rounded down: a Discover passage opens its
 * video where the passage starts, not where the recitation does. Edited time
 * goes back to the stored audio's own offsets through the same keep ranges
 * lib/track-ayat.ts moved the ayat by, then on by where the stored audio
 * starts in the source.
 */
export function sourceSecondsAt(
  sourceStartSeconds: number,
  editMap: unknown,
  durationSeconds: number,
  editedSeconds: number,
): number {
  const map = parseEditMap(editMap);
  const original = isNoOp(map) ? editedSeconds : toOriginalTime(keepRanges(map, durationSeconds), editedSeconds);
  const start = Number.isFinite(sourceStartSeconds) ? Math.max(0, sourceStartSeconds) : 0;
  return Math.floor(start + Math.max(0, original));
}

/** The YouTube link at a moment. Shorts take no start, so they're left whole. */
export function youtubeAt(url: string, seconds: number): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.pathname.startsWith("/shorts/")) return url;
  u.searchParams.set("t", `${seconds}s`);
  return u.toString();
}

export type SourceCreditRow = {
  channel: string | null;
  postedAt: Date | string | null;
  pageUrl: string | null;
  reachable: boolean;
};

/**
 * A start under this is the top of the video in all but name: "from 0:01"
 * would only read as a number to puzzle over.
 */
const MIN_OPENS_AT_SECONDS = 2;

export function describeSource(
  track: { sourceUrl: string | null; sourceStartSeconds: number; editMap: unknown; durationSeconds?: number },
  credit: SourceCreditRow | null,
  /** A moment in edited time to open at instead of the recitation's start (a Discover passage). */
  atEditedSeconds?: number,
): CreditSource | null {
  const url = track.sourceUrl;
  // No link (a file sent from a phone stores none, or an upload: key).
  if (!url || !/^https?:\/\//.test(url)) return null;

  const postedAt = credit?.postedAt ? new Date(credit.postedAt).toISOString() : null;
  const platform = platformOf(url);
  const reachable = credit?.reachable !== false;

  if (platform !== "web") {
    const at =
      platform !== "youtube"
        ? 0
        : atEditedSeconds !== undefined && track.durationSeconds !== undefined
          ? sourceSecondsAt(track.sourceStartSeconds, track.editMap, track.durationSeconds, atEditedSeconds)
          : opensAtSeconds(track.sourceStartSeconds, track.editMap);
    const opensAt = at >= MIN_OPENS_AT_SECONDS ? at : null;
    return {
      platform,
      who: credit?.channel ?? null,
      where: PLATFORM_NAME[platform],
      postedAt,
      href: reachable ? (opensAt !== null ? youtubeAt(url, opensAt) : url) : null,
      opensAt: reachable ? opensAt : null,
    };
  }

  const host = hostOf(url) ?? "";
  const site = MUSHAF_SITES.find((s) => s.test(host));
  return {
    platform,
    who: site?.who ?? host,
    where: site ? "Full mushaf" : "Website",
    postedAt: null,
    // The checked page when there is one, else the published file itself:
    // both are the original, the page is only the friendlier door.
    href: reachable ? (credit?.pageUrl ?? url) : null,
    opensAt: null,
  };
}

/** "7:20", "1:02:11". */
export function formatOpensAt(seconds: number): string {
  const s = Math.floor(seconds % 60);
  const m = Math.floor(seconds / 60) % 60;
  const h = Math.floor(seconds / 3600);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * The credit line under the reciter, in the player and on Discover (the
 * owner's pick 1, Dec 11 2026: Credits behind ⋮ wasn't found). It names who
 * posted it, "Irving Masjid on YouTube", since thanking them is its point.
 * Where the reciter posted it himself his name is already on the line above,
 * so the platform alone; with no account fetched, the platform alone too,
 * never a guess. A published mushaf is its site.
 */
export function creditLine(source: CreditSource, reciterName: string): string {
  if (source.platform === "web") return source.who ?? source.where;
  if (!source.who) return source.where;
  const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  if (same(source.who) === same(reciterName)) return source.where;
  return `${source.who} on ${source.where}`;
}
