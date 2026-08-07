/**
 * yt-dlp + ffmpeg wrapper for importing audio from a pasted link.
 *
 * Every child process is spawned with execFile and an argv array — never a
 * shell string — so a hostile URL cannot inject commands.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { analyseLeadingSilence, probeDuration, trimToFile } from "@/lib/audio-trim";

const execFileAsync = promisify(execFile);

const YTDLP = process.env.YTDLP_PATH || "yt-dlp";

// Only set when the user overrides it. Passing --ffmpeg-location with a bare
// command name *replaces* yt-dlp's PATH lookup and makes it fail to find
// ffmpeg/ffprobe entirely, so we leave the flag off unless there's a real path.
const FFMPEG_LOCATION = process.env.FFMPEG_PATH || null;

/** Metadata probes are quick; downloads are not. */
const PROBE_TIMEOUT_MS = 45_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/** Guards against importing something absurd by accident. */
const MAX_DURATION_SECONDS = 4 * 60 * 60;

export type SourceSite = "youtube" | "tiktok" | "instagram";

const HOSTS: Record<SourceSite, string[]> = {
  youtube: [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
  ],
  tiktok: ["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "m.tiktok.com"],
  instagram: [
    "instagram.com",
    "www.instagram.com",
    "m.instagram.com",
    "instagr.am",
  ],
};

const HOST_TO_SITE = new Map<string, SourceSite>(
  Object.entries(HOSTS).flatMap(([site, hosts]) =>
    hosts.map((h) => [h, site as SourceSite] as const),
  ),
);

export function siteForHost(hostname: string): SourceSite | null {
  return HOST_TO_SITE.get(hostname.toLowerCase()) ?? null;
}

export class ExtractError extends Error {}

/**
 * Optional credentials for sites that gate content behind a login.
 *
 * Instagram in particular will refuse most reels to a signed-out client, and
 * rate-limits aggressively by IP. Set one of these to get past that:
 *   YTDLP_COOKIES_FILE=/path/to/cookies.txt   (Netscape format)
 *   YTDLP_COOKIES_FROM_BROWSER=chrome         (or firefox, safari, …)
 */
function cookieArgs(): string[] {
  const file = process.env.YTDLP_COOKIES_FILE;
  if (file) return ["--cookies", file];

  const browser = process.env.YTDLP_COOKIES_FROM_BROWSER;
  if (browser) return ["--cookies-from-browser", browser];

  return [];
}

function hasCookies(): boolean {
  return cookieArgs().length > 0;
}

/** Normalises and whitelists the URL before it ever reaches a subprocess. */
export function validateSourceUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ExtractError("That doesn't look like a valid link.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ExtractError("Only http(s) links are supported.");
  }
  if (!siteForHost(url.hostname)) {
    throw new ExtractError(
      `Unsupported site "${url.hostname}". YouTube, TikTok and Instagram links are supported.`,
    );
  }

  return url.toString();
}

/** The site a validated URL belongs to. Used to tailor error messages. */
export function siteForUrl(url: string): SourceSite | null {
  try {
    return siteForHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

export type ProbeResult = {
  title: string;
  /**
   * Post caption / video description. Instagram titles every reel
   * "Video by <handle>" and puts the real text here, so this is often the
   * only place the surah is named.
   */
  description: string | null;
  durationSeconds: number;
  thumbnailUrl: string | null;
  uploader: string | null;
  sourceUrl: string;
};

/** Reads metadata without downloading any media. */
export async function probe(rawUrl: string): Promise<ProbeResult> {
  const url = validateSourceUrl(rawUrl);

  let stdout: string;
  try {
    ({ stdout } = await execFileAsync(
      YTDLP,
      ["-J", "--no-playlist", "--no-warnings", ...cookieArgs(), url],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
    ));
  } catch (err) {
    throw toFriendlyError(err, siteForUrl(url));
  }

  let meta: Record<string, unknown>;
  try {
    meta = JSON.parse(stdout);
  } catch {
    throw new ExtractError("Could not read the video metadata.");
  }

  const duration = Number(meta.duration ?? 0);
  if (Number.isFinite(duration) && duration > MAX_DURATION_SECONDS) {
    throw new ExtractError(
      `That media is ${Math.round(duration / 3600)}h long — longer than the 4h import limit.`,
    );
  }

  return {
    title: String(meta.title ?? "Untitled"),
    description:
      typeof meta.description === "string" && meta.description.trim()
        ? meta.description
        : null,
    durationSeconds: Number.isFinite(duration) ? Math.round(duration) : 0,
    thumbnailUrl: typeof meta.thumbnail === "string" ? meta.thumbnail : null,
    uploader:
      typeof meta.uploader === "string"
        ? meta.uploader
        : typeof meta.channel === "string"
          ? meta.channel
          : null,
    sourceUrl: url,
  };
}

export type ExtractedAudio = {
  /** What should be played — trimmed when a trim was applied. */
  mp3: Buffer;
  durationSeconds: number;
  /** The untrimmed download, kept only when a trim was applied. */
  original: Buffer | null;
  trim: {
    applied: boolean;
    /** Why no trim happened, for surfacing to the user. */
    reason: string | null;
    offsetSeconds: number;
  } | null;
};

/**
 * Downloads the best audio stream, transcodes it to mp3, and optionally trims
 * leading silence so playback starts at the recitation.
 */
export async function extractAudio(
  rawUrl: string,
  { trimSilence = true }: { trimSilence?: boolean } = {},
): Promise<ExtractedAudio> {
  const url = validateSourceUrl(rawUrl);
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-import-"));
  const template = path.join(workDir, "audio.%(ext)s");

  try {
    try {
      await execFileAsync(
        YTDLP,
        [
          "-f",
          "bestaudio/best",
          "--no-playlist",
          "--no-warnings",
          "--extract-audio",
          "--audio-format",
          "mp3",
          "--audio-quality",
          "0",
          ...(FFMPEG_LOCATION ? ["--ffmpeg-location", FFMPEG_LOCATION] : []),
          ...cookieArgs(),
          "-o",
          template,
          url,
        ],
        { timeout: DOWNLOAD_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
      );
    } catch (err) {
      throw toFriendlyError(err, siteForUrl(url));
    }

    const produced = (await fs.readdir(workDir)).find((f) => f.endsWith(".mp3"));
    if (!produced) {
      throw new ExtractError("Audio extraction produced no mp3 file.");
    }

    const filePath = path.join(workDir, produced);
    const originalDuration = await probeDuration(filePath);

    if (!trimSilence) {
      return {
        mp3: await fs.readFile(filePath),
        durationSeconds: Math.round(originalDuration),
        original: null,
        trim: null,
      };
    }

    const analysis = await analyseLeadingSilence(filePath);

    if (analysis.offsetSeconds <= 0) {
      return {
        mp3: await fs.readFile(filePath),
        durationSeconds: Math.round(originalDuration),
        original: null,
        trim: { applied: false, reason: analysis.skippedReason ?? null, offsetSeconds: 0 },
      };
    }

    const trimmedPath = path.join(workDir, "trimmed.mp3");
    try {
      await trimToFile(filePath, trimmedPath, analysis.offsetSeconds);
    } catch {
      // A failed trim shouldn't cost the whole import.
      return {
        mp3: await fs.readFile(filePath),
        durationSeconds: Math.round(originalDuration),
        original: null,
        trim: { applied: false, reason: "trim command failed", offsetSeconds: 0 },
      };
    }

    const [mp3, original] = await Promise.all([
      fs.readFile(trimmedPath),
      fs.readFile(filePath),
    ]);

    return {
      mp3,
      durationSeconds: Math.round(await probeDuration(trimmedPath)),
      original,
      trim: {
        applied: true,
        reason: null,
        offsetSeconds: analysis.offsetSeconds,
      },
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

// probeDuration lives in lib/audio-trim.ts alongside the other ffmpeg helpers.

/** Downloads a remote thumbnail. Returns null rather than failing the import. */
export async function fetchThumbnail(
  url: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;

    const contentType = res.headers.get("content-type") ?? "image/jpeg";
    if (!contentType.startsWith("image/")) return null;

    const buffer = Buffer.from(await res.arrayBuffer());
    // Cover art past a few MB is not worth storing.
    if (buffer.byteLength > 8 * 1024 * 1024) return null;

    return { buffer, contentType };
  } catch {
    return null;
  }
}

/** How to get past a login wall, phrased for whichever site refused us. */
function authHint(site: SourceSite | null): string {
  if (hasCookies()) {
    return " Your saved cookies were rejected — they may have expired, so try exporting them again.";
  }
  const who = site === "instagram" ? "Instagram" : "This site";
  return (
    ` ${who} serves most content only to signed-in users. Set` +
    ` YTDLP_COOKIES_FROM_BROWSER=chrome (or firefox/safari) in .env, or point` +
    ` YTDLP_COOKIES_FILE at an exported cookies.txt, then try again.`
  );
}

function toFriendlyError(err: unknown, site: SourceSite | null = null): ExtractError {
  const e = err as { code?: string | number; killed?: boolean; stderr?: string };

  if (e.code === "ENOENT") {
    return new ExtractError(
      "yt-dlp is not installed or not on PATH. Install it with `brew install yt-dlp`, or set YTDLP_PATH.",
    );
  }
  if (e.killed) {
    return new ExtractError("The download timed out. Try a shorter clip.");
  }

  const stderr = String(e.stderr ?? "");

  // Instagram rate-limits by IP and reports it as a generic availability error.
  if (/rate.?limit|too many requests|429/i.test(stderr)) {
    return new ExtractError(
      "Rate-limited by the source — wait a few minutes and try again." +
        (site === "instagram" && !hasCookies()
          ? " Signing in with cookies makes this much less frequent."
          : ""),
    );
  }
  if (/login required|you need to log ?in|requires authentication|not logged in/i.test(stderr)) {
    return new ExtractError("That post requires a signed-in account." + authHint(site));
  }
  if (/private|sign in/i.test(stderr)) {
    return new ExtractError(
      "That media is private or requires sign-in." + authHint(site),
    );
  }
  // Instagram's usual shape when it silently refuses an anonymous fetch.
  if (/empty media response|no video formats|unable to extract shared data/i.test(stderr)) {
    return new ExtractError(
      site === "instagram"
        ? "Instagram returned nothing for that link — it's usually a login or rate-limit block rather than a bad URL." +
          authHint(site)
        : "No downloadable audio was found at that link.",
    );
  }
  if (/unavailable|does not exist|not found|removed/i.test(stderr)) {
    return new ExtractError("That media is unavailable.");
  }
  if (/unsupported url/i.test(stderr)) {
    return new ExtractError("yt-dlp does not recognise that link.");
  }

  // Surface the last meaningful stderr line rather than a wall of text.
  const lastLine = stderr.trim().split("\n").filter(Boolean).pop();
  return new ExtractError(lastLine || "Could not fetch that media.");
}
