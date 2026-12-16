/**
 * Instagram's app-made share addresses, turned into the reel's own (Dec 15 2026).
 *
 * The app's Share sheet can hand over `instagram.com/share/reel/BAKO-f_Mje`
 * (or `/share/p/…`, or `/share/…`): an id only Instagram can turn into the
 * post, not its shortcode. A tester's friend pasted one into Add and was
 * refused with "Open the reel and copy its own link", which on a phone is
 * no help: that *was* the link the app gave them.
 *
 * Instagram answers one plain GET with a 302 to the post
 * (`/share/p/BAKO-f_Mje` → `/p/DDwv5NgM0XU/?igsh=…`, measured from the Mac
 * Dec 15 2026, no cookies, no login), so the server asks once and files the
 * reel under its own shortcode. A signed-out client may instead be sent to
 * the login wall with the post in `next=`; that is read too. Nothing else is
 * followed: only Instagram's own hosts, a few hops, a few seconds. A share
 * id that answers nothing usable stays refused, as before.
 */
import { siteForHost } from "@/lib/extract-sites";
import { canonicalSourceUrl, sourceKey } from "@/lib/source-url";

const MAX_HOPS = 4;
const TIMEOUT_MS = 8_000;

/** True for an Instagram `/share/…` address. */
export function isInstagramShare(raw: string): boolean {
  try {
    const url = new URL(raw);
    return siteForHost(url.hostname) === "instagram" && /^\/share\/[\w-]/.test(url.pathname);
  } catch {
    return false;
  }
}

/** The reel's canonical address if `raw` names one post on Instagram. */
function reelOf(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (siteForHost(url.hostname) !== "instagram") return null;
    const canonical = canonicalSourceUrl(url.toString());
    if (sourceKey(canonical)?.startsWith("ig:")) return canonical;
    // The login wall: /accounts/login/?next=/p/SHORTCODE/…
    const next = url.searchParams.get("next");
    if (next?.startsWith("/")) return reelOf(`https://www.instagram.com${next}`);
    return null;
  } catch {
    return null;
  }
}

/**
 * A page Instagram served instead of the redirect names its post only in
 * its own canonical or og:url, never in the links around it (a reel's page
 * links to others).
 */
function reelInPage(html: string): string | null {
  const own =
    html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i)?.[1] ??
    html.match(/<meta[^>]+property="og:url"[^>]+content="([^"]+)"/i)?.[1];
  return own ? reelOf(own.replace(/&amp;/g, "&")) : null;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * The reel a share address leads to, or null when Instagram won't say.
 * `fetchFn` is injected so `pnpm test:link-requests` runs offline.
 */
export async function resolveInstagramShare(raw: string, fetchFn: Fetch = fetch): Promise<string | null> {
  let at = raw;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    let res: Response;
    try {
      res = await fetchFn(at, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        // A phone's browser, and nothing more: with Sec-Fetch-Mode/Dest set
        // Instagram answers 200 with an app page instead of the 302
        // (measured Dec 15 2026, every user agent tried).
        headers: {
          "User-Agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        },
      });
    } catch {
      return null;
    }
    const location = res.headers.get("location");
    if (res.status === 200) return reelInPage(await res.text().catch(() => ""));
    if (res.status < 300 || res.status >= 400 || !location) return null;
    let next: string;
    try {
      next = new URL(location, at).toString();
    } catch {
      return null;
    }
    const reel = reelOf(next);
    if (reel) return reel;
    // Only Instagram's own hosts are followed.
    if (siteForHost(new URL(next).hostname) !== "instagram") return null;
    at = next;
  }
  return null;
}

/**
 * A link as pasted, with an Instagram share address turned into its reel's
 * (unchanged when it is no share address or Instagram won't say; the
 * owner's import then refuses it in `validateSourceUrl`).
 */
export async function expandShareLink(raw: string, fetchFn: Fetch = fetch): Promise<string> {
  const trimmed = raw.trim();
  if (!isInstagramShare(trimmed)) return raw;
  return (await resolveInstagramShare(trimmed, fetchFn)) ?? raw;
}
