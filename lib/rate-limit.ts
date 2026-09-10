/**
 * Fixed-window rate limit for the write endpoints.
 *
 * The storage quota in lib/storage.ts caps bytes, which is what stops a
 * storage bill. This caps *requests*, which is a separate meter: R2 bills per
 * operation past the free tier, and an upload that gets rejected for any
 * reason still costs operations. Together they mean neither dimension of R2's
 * pricing can be run up by someone holding the shared password.
 *
 * In-process and per-instance by design — it holds while the app runs on one
 * container, which is what the single-VM deploy gives. Running several instances
 * would multiply the effective limit by the instance count; that is the point
 * at which this needs to move into Postgres or Redis.
 */

type Window = { count: number; resetAt: number };

const windows = new Map<string, Window>();

/** Bounds the map so a stream of distinct keys can't grow it without limit. */
const MAX_TRACKED_KEYS = 10_000;

export type RateLimitResult = {
  ok: boolean;
  /** Seconds until the window resets. Sent as Retry-After when blocked. */
  retryAfterSeconds: number;
};

export function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): RateLimitResult {
  const now = Date.now();
  const existing = windows.get(key);

  if (!existing || now >= existing.resetAt) {
    if (windows.size >= MAX_TRACKED_KEYS) {
      for (const [k, w] of windows) if (now >= w.resetAt) windows.delete(k);
      if (windows.size >= MAX_TRACKED_KEYS) windows.clear();
    }
    windows.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { ok: true, retryAfterSeconds: 0 };
  }

  const retryAfterSeconds = Math.ceil((existing.resetAt - now) / 1000);
  if (existing.count >= limit) return { ok: false, retryAfterSeconds };

  existing.count += 1;
  return { ok: true, retryAfterSeconds };
}

/**
 * Who to count against.
 *
 * There are no accounts — one shared password — so the client address is the
 * only identity available. Caddy terminates TLS in front of the app, so the
 * socket address is its own and x-forwarded-for is what carries the caller's.
 */
export function clientKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
