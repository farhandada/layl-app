/**
 * Reads the link out of what a tester pasted into Add (Dec 8 2026).
 *
 * Pure, so every way a paste goes wrong is a line in `pnpm test:link-requests`
 * rather than something found on a tester's phone. What comes off a phone's
 * Share sheet is rarely a bare address: Instagram and TikTok hand over a
 * sentence with the link somewhere in it, and a link copied from Safari's bar
 * may have no `https://` at all. So the first thing shaped like an address is
 * taken, wherever it sits.
 *
 * Nothing is fetched and nothing is run: this only decides whether the text
 * names one video on a site the import can read (lib/extract.ts, HOSTS), and
 * gives it the one spelling every copy of that video shares
 * (lib/source-url.ts). A channel, a profile or a playlist is refused here,
 * with words that say what to paste instead — the owner would otherwise open
 * a request that names no recitation.
 */
import { siteForHost, type SourceSite } from "@/lib/extract-sites";
import { canonicalSourceUrl, sourceKey } from "@/lib/source-url";

/** The longest paste read at all. A shared caption is a few hundred characters. */
export const MAX_PASTE_LENGTH = 2000;

export type LinkRead = { ok: true; url: string; site: SourceSite } | { ok: false; error: string };

const SITES = "YouTube, Instagram or TikTok links only";

export function readLink(text: unknown): LinkRead {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "Paste a link" };
  const found = text.slice(0, MAX_PASTE_LENGTH).match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?/i);
  if (!found) return { ok: false, error: "That isn't a link" };

  let url: URL;
  try {
    // Trailing punctuation belongs to the sentence the link sat in.
    const raw = found[0].replace(/[.,!?)\]]+$/, "");
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { ok: false, error: "That isn't a link" };
  }
  const site = siteForHost(url.hostname);
  if (!site) return { ok: false, error: SITES };

  // Instagram's /share/ addresses carry an id only Instagram can turn into
  // the reel's; canonicalSourceUrl would read "share" as a username and file
  // the wrong shortcode.
  if (site === "instagram" && /^\/share\//.test(url.pathname)) {
    return { ok: false, error: "Open the reel and copy its own link" };
  }

  const canonical = canonicalSourceUrl(url.toString());
  const key = sourceKey(canonical);
  const oneVideo =
    key !== null &&
    (/^(yt|ig|tt):/.test(key) ||
      // TikTok's short links (vm.tiktok.com/XXXX, tiktok.com/t/XXXX) name one
      // video and only TikTok can expand them.
      (site === "tiktok" && /^\/(?:t\/)?[A-Za-z0-9]{6,}\/?$/.test(new URL(canonical).pathname)));
  if (!oneVideo) {
    return {
      ok: false,
      error: site === "instagram" ? "Paste a reel's link, not a profile" : "Paste one video's link",
    };
  }
  // A YouTube id is rebuilt from its key: "watch?v=ID?si=x" (a tag glued on
  // with a second "?") reads as an id with the tag inside it, which would
  // never equal the address the import stores.
  const id = key?.match(/^yt:([\w-]+)$/)?.[1];
  return { ok: true, url: id ? `https://www.youtube.com/watch?v=${id}` : canonical, site };
}

/** A link as a row shows it: no scheme, no www, cut by the row itself. */
export function linkLabel(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
}

/**
 * Why the owner didn't add a link, as the tester reads it. Keys are stored
 * (LinkRequest.reason); a key this list doesn't know reads as no reason.
 */
export const DECLINE_REASONS = {
  not_quran: "Not Qur'an recitation",
  unavailable: "Couldn't open the link",
} as const;
export type DeclineReason = keyof typeof DECLINE_REASONS;

export function declineLabel(reason: string | null): string {
  const why = reason && reason in DECLINE_REASONS ? DECLINE_REASONS[reason as DeclineReason] : null;
  return why ? `Not added · ${why}` : "Not added";
}

/**
 * How long ago something was sent, as the owner's Requests says it: "12 min",
 * "2 h", "3 d". Whole units, rounded down, never "0 min".
 */
export function sentAgo(sentMs: number, nowMs: number): string {
  const minutes = Math.max(1, Math.floor((nowMs - sentMs) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} d`;
}

/** How many links one account may send in a day. */
export const LINKS_PER_DAY = 5;

/** A tester's files in a day. Fewer than links: each is bytes kept until the owner looks. */
export const FILES_PER_DAY = 2;
/**
 * Largest file a tester may send. A recitation recorded on a phone is about
 * 1MB a minute, so this is well past an hour; the owner's own 300MB stays the
 * owner's, since what a stranger sends waits in storage that must stay free.
 */
export const TESTER_MAX_FILE_BYTES = 100 * 1024 * 1024;
/** What a file picker is asked for: the upload's own list, and the kinds for iOS. */
export const FILE_ACCEPT = ".mp3,.m4a,.aac,.ogg,.opus,.wav,.mov,.mp4,.m4v,audio/*,video/*";
export const MAX_NOTE_LENGTH = 80;

/** "12 MB", "640 KB". */
export function fileSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
