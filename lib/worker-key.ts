import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A key the Mac's worker and the site both hold without a new secret to
 * keep: each reaches the same Neon database with the same password
 * (DATABASE_URL in .env.worker and on the VM), so a hash of it is known to
 * both and to no one else. Used by the one public route the worker calls
 * that wakes the database (/api/worker/published): a stranger is turned
 * away before any query, so they can't keep Neon awake (the allowance
 * running out takes the site down).
 */
export const WORKER_KEY_HEADER = "x-layl-worker";

export function workerKey(): string | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  let password: string;
  try {
    password = decodeURIComponent(new URL(url).password);
  } catch {
    return null;
  }
  if (!password) return null;
  return createHmac("sha256", password).update("layl worker/published").digest("hex");
}

export function isWorker(req: Request): boolean {
  const want = workerKey();
  const got = req.headers.get(WORKER_KEY_HEADER);
  if (!want || !got || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
