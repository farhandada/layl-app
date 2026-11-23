import type { NextConfig } from "next";

/**
 * Identifies this build to the service worker, which names its cache after it
 * (see public/sw.js) so a deploy starts with an empty one. The name used to be
 * a constant, which meant the cleanup in the worker's activate handler never
 * matched anything and every build's hashed assets stayed on the phone for
 * good.
 *
 * The commit is preferred when CI passes one, so rebuilding the same source
 * reuses the cache rather than discarding it, and the name on the phone says
 * which deploy it belongs to. Only the client bundle reads this, where Next
 * inlines it during `next build` — the timestamp fallback would otherwise
 * differ between building and starting the server.
 */
const buildId = process.env.BUILD_ID?.slice(0, 12) || Date.now().toString(36);

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  // No "X-Powered-By: Next.js" on every response: it tells a stranger what
  // to try, and nothing here reads it (deploy/Caddyfile strips it too).
  poweredByHeader: false,
  experimental: {
    /**
     * How long a page already rendered on this phone stays reusable, in
     * seconds. Next defaults this to **0**, which is why every tap on the tab
     * bar threw the rendered screen away and went back to the server for it —
     * so switching to Search and back to Home showed the loading skeleton
     * twice, over data that had not changed. With a stale time set, a screen
     * you have already seen comes back from the client's own snapshot with no
     * network at all, which is what makes the tab bar feel attached to the
     * app rather than to a round trip.
     *
     * The number is bounded by the one thing on Home that is *not* just
     * displayed: `resumePositionSeconds` feeds straight into `playQueue` in
     * components/continue-listening.tsx, so a reused Home resumes a recitation
     * wherever the snapshot says rather than where it was actually left. Thirty
     * seconds covers a tab bounce — Home, Search, back to Home — while a return
     * after any real listening is past it and refetches. Raising this without
     * first making the player re-read its own position is how you get a track
     * that restarts minutes behind where you stopped it.
     *
     * A mutation doesn't wait for this to expire: the `router.refresh()` calls
     * already sitting behind every edit, heart and import drop the whole
     * snapshot cache, so anything you change is fetched again immediately.
     */
    staleTimes: { dynamic: 30 },

    /**
     * Lets a link fetch the *page* on touch-down rather than just its loading
     * skeleton. Without it, prefetching a `force-dynamic` route gets only as
     * far as the nearest loading boundary, so the first tap on a reciter you
     * have not opened yet still waits on the server for everything below that
     * boundary — which is all of the content.
     *
     * On a phone the trigger is `touchstart`, so the fetch is already in
     * flight while the finger is still down. That is the whole of the win: it
     * buys the length of a tap, against a request that had not been started at
     * all before.
     *
     * This is only half the switch. It gates the behaviour but does not turn
     * it on anywhere — a link also has to ask, which is what
     * components/prefetch-link.tsx is for. So enabling it here changes nothing
     * on its own, and the browse links opt in one at a time rather than every
     * link in the app firing a full server render at a shared-core VM because
     * a finger brushed it.
     */
    dynamicOnHover: true,

    /**
     * Request body cap for routes behind `proxy.ts`. Next defaults it to 10MB,
     * which silently truncates the body and leaves the route to fail on a
     * half-read multipart payload — the visible symptom is "Failed to parse
     * body as FormData", not anything about size.
     *
     * 10MB is roughly 11 minutes of mp3, so the default broke both audio
     * uploads (which validate against their own 300MB limit, well past the
     * point the body was already cut off) and the detect endpoint. Matched to
     * that 300MB so the two agree on what "too large" means.
     */
    proxyClientMaxBodySize: "300mb",
  },
};

export default nextConfig;
