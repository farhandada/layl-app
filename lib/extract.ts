/**
 * yt-dlp + ffmpeg wrapper for importing audio from a pasted link.
 *
 * Every child process is spawned with execFile and an argv array — never a
 * shell string — so a hostile URL cannot inject commands.
 */
import { execFile } from "node:child_process";
import { canonicalSourceUrl } from "@/lib/source-url";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { analyseLeadingSilence, probeDuration, trimToFile } from "@/lib/audio-trim";

const execFileAsync = promisify(execFile);

const YTDLP = process.env.YTDLP_PATH || "yt-dlp";
// Same overrides as lib/audio-trim.ts and friends.
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

/** Metadata probes are quick; downloads are not. */
const PROBE_TIMEOUT_MS = 45_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/**
 * Guards against importing something absurd by accident. Exported because the
 * queue route enforces the same ceiling from the API's duration, so a
 * six-hour livestream is refused on the phone rather than after the worker
 * has spent a download finding out.
 */
export const MAX_DURATION_SECONDS = 4 * 60 * 60;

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

export class ExtractError extends Error {
  /**
   * Set only for YouTube's bot check. It's the one failure that says nothing
   * about the link — the same URL succeeds from a residential connection —
   * so it's the one the import queue can actually do something about, and
   * callers need to tell it apart from a genuinely unavailable video.
   */
  botCheck?: boolean;
}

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

/**
 * Which YouTube client yt-dlp identifies as, when the default is being refused.
 *
 * YouTube's bot check weighs the requesting client as well as the address, and
 * the clients are not equally suspected: `tv`, `web_embedded` and `android_vr`
 * need no PO token at all, while the default `web` family does. From a
 * datacenter IP — the deployed VM's — that difference is sometimes the
 * difference between a refusal and a download.
 *
 * An env var rather than a hardcoded choice because the right answer changes
 * whenever YouTube adjusts something, and re-deploying a container to try the
 * next client is a slow way to find out. Which one wins is not predictable
 * from here; it's found by trying:
 *
 *   YTDLP_PLAYER_CLIENT=tv           # or android_vr, web_embedded, default…
 *
 * Unset means yt-dlp's own default, which is right for a residential
 * connection and is why this is empty in local development.
 */
function playerClientArgs(): string[] {
  const client = process.env.YTDLP_PLAYER_CLIENT?.trim();
  if (!client) return [];

  // Namespaced to the youtube extractor, so this is inert for TikTok and
  // Instagram and can be set unconditionally.
  return ["--extractor-args", `youtube:player_client=${client}`];
}

/**
 * The JavaScript engine yt-dlp solves YouTube's challenges with.
 *
 * YouTube signs its media URLs with a JS challenge, and yt-dlp needs a real JS
 * engine to run the solver. It enables **deno and nothing else** by default, so
 * on a machine without deno every signed format is discarded and only the
 * thumbnails survive — which yt-dlp reports as "Requested format is not
 * available". That message names format selection, so it sends you to
 * `YTDLP_PLAYER_CLIENT` above, where there is nothing to fix. Measured Sep 2026
 * on the same video, same yt-dlp, same client, the runtime the only difference:
 *
 *   --no-js-runtimes      "Only images are available for download", then the
 *                         format error verbatim as it reached the phone
 *   --js-runtimes node    9 formats carrying audio
 *
 * `node` is the one to name because this app *is* a node process: the binary is
 * already on the box at `process.execPath`, so there is nothing to install and
 * nothing to keep in step with the image. The flag *adds* to what is enabled
 * rather than replacing it, so a laptop that has deno goes on using deno.
 *
 * Set YTDLP_JS_RUNTIME to name a different engine. "none" is the one value that
 * passes no flag at all — the escape hatch if a yt-dlp too old to know the
 * option ever lands on PATH, since that would fail every call rather than just
 * YouTube's. Blank means the default above rather than "none", because blank is
 * what an .env copied from the example holds and the default is what it wants.
 */
export function jsRuntimeArgs(): string[] {
  const configured = process.env.YTDLP_JS_RUNTIME?.trim();
  if (configured === "none") return [];
  return ["--js-runtimes", configured || `node:${process.execPath}`];
}

/**
 * The proxy to route yt-dlp through, for the sites that need one.
 *
 * The bot check above is answered by *where the request comes from*, and the
 * client spoof is only a partial answer to it. A datacenter address is
 * pre-classified as one before the first request is ever made — measured
 * across the industry as the cause of roughly four in five refusals — and no
 * player client or PO token changes the address. A residential proxy does,
 * and it is the only thing here that does.
 *
 * Scoped to YouTube by default because residential bandwidth is billed by the
 * gigabyte and the other two download fine from a datacenter. Widen it when a
 * site starts refusing — Instagram rate-limits by IP (see `toFriendlyError`)
 * and is the likely next one:
 *
 *   YTDLP_PROXY=http://user:pass@host:port
 *   YTDLP_PROXY_SITES=youtube,instagram      # or "all"
 *
 * Unset means no proxy, which is right for a residential connection and is
 * why it's empty in local development — the same reason as the client above.
 */
function proxyArgs(url: string): string[] {
  const proxy = process.env.YTDLP_PROXY?.trim();
  if (!proxy) return [];

  const site = siteForUrl(url);
  if (!site) return [];

  const configured = process.env.YTDLP_PROXY_SITES?.trim().toLowerCase();
  if (configured !== "all") {
    const wanted = new Set(
      (configured || "youtube").split(",").map((s) => s.trim()),
    );
    if (!wanted.has(site)) return [];
  }

  return ["--proxy", proxy];
}

/**
 * Strips credentials out of text on its way to a user.
 *
 * `toFriendlyError` ends by surfacing yt-dlp's last stderr line verbatim, on
 * purpose — a refusal has to carry its own reason, since the reader is on a
 * phone and cannot go and read a log. But yt-dlp echoes the proxy URL when a
 * connection through it fails, and that URL carries the proxy password, so
 * the same rule that makes errors useful would put a credential on someone's
 * screen. Redact rather than drop the line: the rest of it is the diagnosis.
 */
function redactCredentials(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1<redacted>@");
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

  // Tracking tags stripped, one spelling per video — see lib/source-url.ts.
  return canonicalSourceUrl(url.toString());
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
      [
        "-J",
        "--no-playlist",
        "--no-warnings",
        ...cookieArgs(),
        ...playerClientArgs(),
        ...jsRuntimeArgs(),
        ...proxyArgs(url),
        url,
      ],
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

/**
 * What we ask yt-dlp for, and what we ask for when that came back silent.
 *
 * `bestaudio/best` is the right first choice — an audio-only stream when the
 * host offers one, whatever's best otherwise. The fallback half is what bites:
 * when a host's response happens not to include the audio-only format (an
 * Instagram reel served without its DASH manifest, say), `best` can land on a
 * video-only stream, and neither yt-dlp nor we noticed until ffmpeg was asked
 * to make audio out of it and said "Output file #0 does not contain any
 * stream". The retry can only pick something that actually carries audio:
 * `vcodec=none` is an audio-only stream, `acodec!=none` a muxed one that
 * declares audio.
 *
 * Not used as the first choice, because both filters exclude a format whose
 * codecs the extractor reports as unknown — which is exactly what Instagram's
 * progressive formats look like, and they do carry audio.
 */
const AUDIO_FORMAT = "bestaudio/best";
const AUDIO_FORMAT_RETRY = "bestaudio*[vcodec=none]/best[acodec!=none]";

/** Whether ffprobe can find an audio stream in what was downloaded. */
async function hasAudioStream(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      FFPROBE,
      [
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        filePath,
      ],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
    );
    return stdout.trim().length > 0;
  } catch {
    // An unprobeable file is not one to hand to ffmpeg either.
    return false;
  }
}

/**
 * Downloads the audio into `dir`, retrying once if what arrived has no sound.
 *
 * Both callers below need the same thing and used to fail differently on the
 * same cause: detection reported "couldn't read the recitation on the server"
 * while the import surfaced a raw ffmpeg message, from one silent download.
 * Returns the path of the file that has audio in it.
 */
async function downloadAudioTo(url: string, dir: string): Promise<string> {
  const attempt = async (format: string): Promise<string | null> => {
    // A fresh directory per attempt, so readdir can't pick up the previous
    // try's file — the extension depends on the format yt-dlp chose.
    const into = await fs.mkdtemp(path.join(dir, "try-"));
    try {
      await execFileAsync(
        YTDLP,
        [
          "-f",
          format,
          "--no-playlist",
          "--no-warnings",
          "--no-progress",
          ...cookieArgs(),
          ...playerClientArgs(),
          ...jsRuntimeArgs(),
          ...proxyArgs(url),
          "-o",
          path.join(into, "audio.%(ext)s"),
          url,
        ],
        { timeout: DOWNLOAD_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
      );
    } catch (err) {
      throw toFriendlyError(err, siteForUrl(url));
    }

    const produced = (await fs.readdir(into))[0];
    if (!produced) return null;

    const filePath = path.join(into, produced);
    return (await hasAudioStream(filePath)) ? filePath : null;
  };

  const first = await attempt(AUDIO_FORMAT);
  if (first) return first;

  // Only reached when the first download had no audio track at all, which is
  // rare and usually transient — worth one more request rather than a failure.
  const second = await attempt(AUDIO_FORMAT_RETRY).catch(() => null);
  if (second) return second;

  throw new ExtractError(
    "That link served video with no audio track. Instagram does this " +
      "intermittently — try fetching it again, or upload the audio file.",
  );
}

/**
 * Downloads a recording's audio stream as-is, for identifying the passage.
 *
 * Deliberately *not* `--download-sections`, even though detection only ever
 * reads the opening few minutes. Measured on the 27-minute recording this was
 * built against: a plain download of the whole stream took **2.6s**, while
 * asking for just the first 5 minutes took **2m31s**. Ranges make yt-dlp stream
 * the media through ffmpeg at roughly 2x playback speed, where a normal
 * download uses parallel HTTP range requests at full line rate. Fetching
 * everything and ignoring most of it is two orders of magnitude faster.
 *
 * No mp3 conversion either — the transcriber's first move is to make a 16 kHz
 * mono WAV out of whatever it's handed, so an intermediate encode is pure loss.
 */
export async function extractAudioForDetection(rawUrl: string): Promise<Buffer> {
  const url = validateSourceUrl(rawUrl);
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-detect-dl-"));

  try {
    return await fs.readFile(await downloadAudioTo(url, workDir));
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export type ExtractedAudio = {
  /** What should be played — trimmed when a trim was applied. */
  mp3: Buffer;
  /**
   * The download exactly as yt-dlp produced it, before our own transcode to
   * mp3 — whatever codec/container the source actually used.
   *
   * Kept apart from `mp3` for detection: whisper has to convert whatever it's
   * given to 16 kHz mono WAV regardless, so handing it this instead of `mp3`
   * means one lossy generation from the source rather than two. Measured on a
   * real 40-minute Taraweeh recording: transcribing the twice-encoded mp3
   * found 3 confidently-identified sections where transcribing this found 13,
   * from the *same* recording. Never trimmed or cut — offsets computed from
   * it have to land on the same timeline as `mp3` when both feed into the
   * same operation (see splitRecording), which only holds when neither has
   * been shifted independently of the other.
   */
  raw: Buffer;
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
 * Constant bitrate, not VBR — because an iPhone seeks a VBR mp3 through its
 * 100-point Xing table and lands up to a few tenths of a second off, then
 * stays that far off until the next seek. On Al-Isra (Nov 2026) that put the
 * follow-along highlight after the reciter's "wa" on every play that began
 * with a seek — resume, tapping an ayah — which is nearly every play. CBR
 * seeks exactly, and is what every mp3quran file already is. The owner
 * re-checked Al-Isra 10 on a CBR copy and the highlight landed on the "wa";
 * the eleven files stored before this were converted by
 * scripts/cbr-convert.ts. It was 160k stereo, the highest per-recording
 * average the VBR level below produced (163kbps); now 96k mono, below.
 *
 * What follows is the history of the VBR level this replaced — level 2, LAME's
 * "transparent" preset:
 *
 * It was 0, the highest there is, and that was spending storage on nothing:
 * the stream a site serves is itself lossy at around 128kbps, and an mp3
 * cannot hold more than its source had. Measured over the first five minutes
 * of two real imports, same audio in:
 *
 *                              level 0     level 2
 *   Al-Baqarah, some stereo    217kbps     163kbps
 *   Ash-Shu'ara, pure mono     141kbps     102kbps
 *
 * A quarter less for every import, and twice over wherever an edit keeps the
 * original beside its render. Audio lives on R2's free 10GB, so this is the
 * difference between roughly 230 and 300 half-hour recordings.
 *
 * Mono at 96k since Dec 1 2026, the owner's call by ear. This paragraph used
 * to keep stereo on purpose: a mosque recording's side channel (its own
 * reverberation) sat only 14dB under the middle, and dropping it was "a
 * choice about how the recitation sounds". The owner made that choice on the
 * same 45s of Ahmed Ali's As-Saffat at 160k stereo and at 96k mono — "i cant
 * tell a difference" — with R2's free 10GB the constraint. 40% less per import,
 * per listener's data and per download. Playback reads each file's own
 * bitrate (mp3quran is 64k mono beside these), and detection hears 16k mono.
 *
 * New imports only. Nothing already stored is touched: re-encoding an mp3 to
 * a smaller mp3 is a second lossy generation, which the `-c copy` rule in
 * CLAUDE.md exists to prevent.
 */
const STORED_MP3_BITRATE = "96k";
const STORED_MP3_CHANNELS = "1";

/**
 * Downloads the best audio stream, transcodes it to mp3 ourselves, and
 * optionally trims leading silence so playback starts at the recitation.
 *
 * The download and the mp3 transcode used to be one yt-dlp invocation
 * (`--extract-audio --audio-format mp3`). They're separate steps now so the
 * pre-transcode bytes can be kept around — see `raw` on `ExtractedAudio`.
 */
export async function extractAudio(
  rawUrl: string,
  { trimSilence = true }: { trimSilence?: boolean } = {},
): Promise<ExtractedAudio> {
  const url = validateSourceUrl(rawUrl);
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-import-"));
  const downloadDir = path.join(workDir, "download");
  await fs.mkdir(downloadDir);

  try {
    // Checked for an audio stream before ffmpeg is handed it: a silent
    // download used to reach the transcode below and come back as ffmpeg's
    // "Output file #0 does not contain any stream", which describes our
    // command rather than what went wrong with the link.
    const rawPath = await downloadAudioTo(url, downloadDir);

    const filePath = path.join(workDir, "audio.mp3");
    try {
      await execFileAsync(
        FFMPEG,
        [
          "-hide_banner",
          "-nostats",
          "-y",
          "-i",
          rawPath,
          "-vn",
          "-c:a",
          "libmp3lame",
          "-b:a",
          STORED_MP3_BITRATE,
          "-ac",
          STORED_MP3_CHANNELS,
          filePath,
        ],
        { timeout: DOWNLOAD_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024 },
      );
    } catch (err) {
      throw toFriendlyError(err, siteForUrl(url));
    }

    const raw = await fs.readFile(rawPath);
    const originalDuration = await probeDuration(filePath);

    if (!trimSilence) {
      return {
        mp3: await fs.readFile(filePath),
        raw,
        durationSeconds: Math.round(originalDuration),
        original: null,
        trim: null,
      };
    }

    const analysis = await analyseLeadingSilence(filePath);

    if (analysis.offsetSeconds <= 0) {
      return {
        mp3: await fs.readFile(filePath),
        raw,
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
        raw,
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
      raw,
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

/**
 * Where a link's own thumbnail lives: YouTube's, TikTok's and Instagram's
 * image networks, the only sites validateSourceUrl takes. The address comes
 * back from the Add form with the import, so until Nov 29 2026 any URL in it
 * was fetched — from the worker, which is the home Mac, so a LAN address too
 * (audit). Too narrow costs a cover, never an import: a refused one is null.
 */
const THUMBNAIL_HOSTS =
  /(^|\.)(ytimg\.com|ggpht\.com|googleusercontent\.com|tiktokcdn(-[a-z]+)?\.com|ibyteimg\.com|byteimg\.com|cdninstagram\.com|fbcdn\.net)$/i;

function isThumbnailHost(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && THUMBNAIL_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

/** Downloads a remote thumbnail. Returns null rather than failing the import. */
export async function fetchThumbnail(
  url: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isThumbnailHost(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    // Where a redirect ended up must be one of them too.
    if (!res.ok || !isThumbnailHost(res.url || url)) return null;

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

/**
 * YouTube's bot check, not a login wall — it challenges the *server's* IP,
 * not the video. Most links this hits are entirely public; a residential
 * browser session would play them with no account at all. Cookies from a
 * signed-in session are still the fix (they're what convinces the check),
 * but the wording matters: telling someone "this video needs an account"
 * sends them looking for a private-video explanation that isn't there.
 */
function botCheckHint(): string {
  if (hasCookies()) {
    return (
      " Your saved cookies were rejected — YouTube's bot check is stricter" +
      " than a login wall and can reject stale or IP-mismatched cookies" +
      " even when they'd still work in a browser. Re-export a fresh" +
      " cookies.txt from a browser signed into YouTube and try again."
    );
  }
  return (
    " This isn't about the video being private — YouTube is challenging" +
    " automated requests from this server's IP. Set" +
    " YTDLP_COOKIES_FROM_BROWSER=chrome (or firefox/safari) in .env, or" +
    " point YTDLP_COOKIES_FILE at a cookies.txt exported from a browser" +
    " signed into YouTube, then try again."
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

  // Redacted at the point it enters this function rather than at the point it
  // leaves, so every branch below — including the verbatim last line — is
  // covered by construction and a new branch can't reintroduce the leak.
  const stderr = redactCredentials(String(e.stderr ?? ""));

  // Instagram rate-limits by IP and reports it as a generic availability error.
  if (/rate.?limit|too many requests|429/i.test(stderr)) {
    return new ExtractError(
      "Rate-limited by the source — wait a few minutes and try again." +
        (site === "instagram" && !hasCookies()
          ? " Signing in with cookies makes this much less frequent."
          : ""),
    );
  }
  // YouTube's own bot check, phrased as if it were a login wall — checked
  // ahead of the generic "sign in" match below so it gets the accurate
  // explanation instead of "that video is private".
  if (/confirm.*(you're|you are) not a bot|not a bot/i.test(stderr)) {
    const blocked = new ExtractError(
      "YouTube blocked this as an automated request." + botCheckHint(),
    );
    blocked.botCheck = true;
    return blocked;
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

  // Not a format problem, whatever it says. YouTube signs its media URLs with a
  // JS challenge, and a yt-dlp that cannot run one throws away every signed
  // format and reports on what is left, which is the thumbnails. Caught here
  // because the verbatim line below is what a phone saw for weeks, and it sends
  // the reader to the player client — the one knob that cannot fix this. See
  // `jsRuntimeArgs`.
  if (/requested format is not available|only images are available/i.test(stderr)) {
    return new ExtractError(
      "No playable audio came back for that link — yt-dlp could not solve" +
        " YouTube's signature challenge, which needs a JavaScript engine." +
        " Check that node is on the server's PATH, or set YTDLP_JS_RUNTIME.",
    );
  }

  // Surface the last meaningful stderr line rather than a wall of text.
  const lastLine = stderr.trim().split("\n").filter(Boolean).pop();
  return new ExtractError(lastLine || "Could not fetch that media.");
}
