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
  experimental: {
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
