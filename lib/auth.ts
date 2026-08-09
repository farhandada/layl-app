/**
 * Single shared password for the whole app — no accounts, no OAuth.
 *
 * The session cookie is `<expiryMs>.<hmac>`, signed with SESSION_SECRET.
 * Uses Web Crypto rather than node:crypto so this module works unchanged in
 * Edge middleware and in Node route handlers.
 */

export const SESSION_COOKIE = "quran_session";
const SESSION_DAYS = 30;
export const SESSION_MAX_AGE = SESSION_DAYS * 24 * 60 * 60;

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value) throw new Error("SESSION_SECRET is not set. See .env.example.");
  return value;
}

async function hmac(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Length-independent comparison, so we never leak a match via timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createSessionToken(): Promise<string> {
  const expiry = String(Date.now() + SESSION_MAX_AGE * 1000);
  return `${expiry}.${await hmac(expiry)}`;
}

export async function verifySessionToken(
  token: string | undefined | null,
): Promise<boolean> {
  if (!token) return false;
  const [expiry, signature] = token.split(".");
  if (!expiry || !signature) return false;
  if (!/^\d+$/.test(expiry)) return false;
  if (Number(expiry) < Date.now()) return false;
  return safeEqual(signature, await hmac(expiry));
}

export function checkPassword(candidate: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) throw new Error("ADMIN_PASSWORD is not set. See .env.example.");
  return safeEqual(candidate, expected);
}

/**
 * Second gate, for deleting a reciter and everything they've recited.
 *
 * Separate from ADMIN_PASSWORD deliberately. Signing in is routine and the
 * session lasts a month, so by the time this screen is reached the app stopped
 * asking who you are weeks ago — which is fine for playing audio and wrong for
 * an irreversible bulk delete. Asking again is what makes it a decision rather
 * than a mis-tap.
 *
 * Verified here, on the server, and never sent to the client. A password
 * compared in the browser isn't a check: whatever it's compared against has to
 * be shipped there to do the comparison, and the request could be made without
 * loading the page at all.
 */
export function checkReciterDeletePassword(candidate: string): boolean {
  const expected = process.env.RECITER_DELETE_PASSWORD;
  if (!expected) {
    throw new Error("RECITER_DELETE_PASSWORD is not set. See .env.example.");
  }
  return safeEqual(candidate, expected);
}
