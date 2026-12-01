/**
 * Recitations that play straight from someone else's servers rather than from
 * our R2 bucket: nothing of ours is stored for them, so they cost no storage,
 * and there is no file of ours to cut.
 *
 * mp3quran.net: the seeded reciters (scripts/seed.ts).
 * archive.org: full mushafs published there (first Majid Rahman's 2013 murattal,
 * Dec 1 2026). The owner chose streaming over a copy in R2 to save the free
 * tier's room ("we need to be keen on storage"), accepting that an archive.org
 * outage silences those tracks for its length. Its download addresses answer
 * with a 302 to a storage node, which sends `Access-Control-Allow-Origin: *`
 * and honours Range, the two things levelling (public/sw.js) and downloads
 * (lib/downloads.ts) need.
 *
 * public/sw.js can't import this and keeps the same two hosts inline; change
 * both together.
 */
const STREAMED_HOST = /(^|\.)(mp3quran\.net|archive\.org)$/i;

export function isStreamedHost(hostname: string): boolean {
  return STREAMED_HOST.test(hostname);
}

/** True for an address that streams from a host above, false for ours or garbage. */
export function isStreamedAudio(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && isStreamedHost(u.hostname);
  } catch {
    return false;
  }
}
