import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
