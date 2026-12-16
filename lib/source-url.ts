/**
 * One spelling per video, so the same link shared twice is seen as the same.
 *
 * Every share from the phone's apps tags the link with something that changes
 * each time — Instagram's `?stkn=` and `?igsh=`, YouTube's `?si=` and `?is=`,
 * TikTok's `?_t=&_r=` — and until Nov 2026 the link was stored and compared as
 * pasted. Production held `…/reel/DWT22AyCXxT/?stkn=ZmNlaH…`, so sharing that
 * reel again would have downloaded and stored it a second time, and "That
 * link is already in your library" could only fire for a link copied twice
 * from the same share.
 *
 * Pure, so it can be tested without a network (`pnpm test:source-url`).
 */

/** The parts of a link that say which video it is, and nothing else. */
export function canonicalSourceUrl(raw: string): string {
  const url = new URL(raw.trim());
  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  if (host === "youtu.be") {
    const id = path.split("/").filter(Boolean)[0];
    if (id) return youtube(id);
  }
  if (host.endsWith("youtube.com")) {
    const v = url.searchParams.get("v");
    if (v) return youtube(v);
    // Shorts, live and embeds carry the id in the path; yt-dlp takes the
    // watch form of every one of them.
    const m = path.match(/^\/(?:shorts|live|embed|v)\/([\w-]{6,})/);
    if (m) return youtube(m[1]);
  }

  if (host === "instagr.am" || host.endsWith("instagram.com")) {
    // /reel/, /reels/, /p/ and /tv/ are the same post under one shortcode.
    // Not /share/…: the app's share addresses carry an id that is not the
    // shortcode, and read as a username "share" they filed the wrong reel
    // (lib/instagram-share.ts turns them into the reel's own). Not
    // /reels/audio/…: a sound's page, whose "audio" is no shortcode.
    const m = path.match(/^\/(?!share\/)(?:[\w.]+\/)?(?:reels?|p|tv)\/(?!audio\/)([\w-]+)/);
    if (m) return `https://www.instagram.com/reel/${m[1]}/`;
  }

  if (host.endsWith("tiktok.com")) {
    // A full link names the video; a short vm.tiktok.com link is its own key
    // and is kept as it is, minus the query, since only TikTok can expand it.
    const m = path.match(/^\/(@[\w.-]+)\/video\/(\d+)/);
    if (m) return `https://www.tiktok.com/${m[1]}/video/${m[2]}`;
    // yt-dlp reads a /t/ short link only under www. (its TikTokVMIE), so a
    // bare tiktok.com/t/… pasted from Safari's bar passed here and failed
    // at import.
    const shortHost = /^\/t\//.test(path) ? "www.tiktok.com" : host;
    return `https://${shortHost}${path.replace(/\/+$/, "")}/`;
  }

  // Anything unrecognised loses only its tracking: query and fragment.
  url.search = "";
  url.hash = "";
  return url.toString();
}

function youtube(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

/**
 * What identifies the video inside a stored link, for finding links stored
 * before they were made canonical. Null when nothing does.
 */
export function sourceKey(raw: string): string | null {
  try {
    const canonical = canonicalSourceUrl(raw);
    const yt = canonical.match(/[?&]v=([\w-]+)/);
    if (yt) return `yt:${yt[1]}`;
    const ig = canonical.match(/instagram\.com\/reel\/([\w-]+)/);
    if (ig) return `ig:${ig[1]}`;
    const tt = canonical.match(/\/video\/(\d+)/);
    if (tt) return `tt:${tt[1]}`;
    return canonical;
  } catch {
    return null;
  }
}

/**
 * The string a stored link must contain to be a candidate for `key`, used to
 * narrow a database search before `sourceKey` confirms the match.
 */
export function sourceKeyNeedle(key: string): string {
  return key.replace(/^(yt|ig|tt):/, "");
}
