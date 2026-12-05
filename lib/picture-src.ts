/**
 * The address a page asks for a stored picture by: always this site's own
 * (/api/files/<key>), never the bucket's.
 *
 * A tester's phone (Dec 4 2026) drew no reciter photos and no R2 covers
 * anywhere. Their screenshot sorted every tile on its Home: the four covers
 * that showed were the four on /api/files addresses (stored before R2 was
 * linked directly, Nov 29); every blank one pointed at pub-….r2.dev. Their
 * audio, on the same r2.dev host, played. The player never asks for that
 * host itself: it asks the service worker for /level-audio and the worker
 * fetches the bucket. So on that phone the page could not load r2.dev and
 * the worker could, which is what a Safari content blocker does (r2.dev
 * addresses are on phishing blocklists). Every stored picture resolved
 * through 11 filtering DNS resolvers and loaded in a signed-in browser.
 *
 * So the page asks for pictures here, and public/sw.js fetches them from
 * the bucket and keeps them, as it does audio. Without the worker (the first
 * load, before it installs) the files route answers a 308 to the bucket, so
 * a picture costs the VM a redirect, not its bytes: egress stays the
 * bucket's (app/api/files/[...key]/route.ts, deploy/egress-cap.sh).
 *
 * Matched by host, not by R2_PUBLIC_BASE_URL, because this runs in the
 * browser, which is never given that variable; public/sw.js tests the
 * bucket the same way (`\.r2\.dev$`). Anything else (/api/files already,
 * /surah-art/, a YouTube thumbnail) is returned as it is.
 */
const BUCKET = /^https:\/\/[a-z0-9-]+\.r2\.dev\/(.+)$/i;

export function pictureSrc(url: string): string;
export function pictureSrc(url: string | null | undefined): string | null;
export function pictureSrc(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = BUCKET.exec(url);
  return m ? `/api/files/${m[1]}` : url;
}
