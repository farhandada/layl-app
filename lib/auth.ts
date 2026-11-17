/**
 * Two shared passwords — no accounts, no OAuth.
 *
 * ADMIN_PASSWORD signs in the owner. LISTENER_PASSWORD, when set, signs in a
 * tester who can browse and play and nothing else (see `proxy.ts`, which is
 * where that is enforced, and components/role-provider.tsx, which only hides
 * what the server would refuse anyway).
 *
 * The admin cookie is `<expiryMs>.<hmac>`, unchanged from when there was one
 * role, so every phone already signed in stays signed in as the owner. A
 * listener's is `<expiryMs>.l.<hmac>` with the role inside what is signed, so
 * it can't be edited into the admin shape: dropping the `l` changes the
 * payload the signature has to match.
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

/**
 * Constant-time over equal lengths, so a near miss isn't timed out of us. A
 * length mismatch returns early, which says only the length — HMACs here are
 * always 64 characters, and a password's length is not worth a network-side
 * timing attack.
 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type Role = "admin" | "listener";

/**
 * What a listener's signature covers besides its expiry: the listener
 * password itself. Changing LISTENER_PASSWORD then signs every tester out,
 * which is the only way to take access back from people sharing one
 * password — and the renewal in proxy.ts would otherwise keep a tester who
 * never stops using the app signed in for good. The owner is unaffected:
 * their cookie shape and signature are unchanged. No listener password, no
 * listener sessions.
 */
function listenerPayload(expiry: string): string | null {
  const password = process.env.LISTENER_PASSWORD;
  return password ? `${expiry}.l.${password}` : null;
}

export async function createSessionToken(role: Role = "admin"): Promise<string> {
  const expiry = String(Date.now() + SESSION_MAX_AGE * 1000);
  if (role === "listener") {
    const payload = listenerPayload(expiry);
    if (!payload) throw new Error("LISTENER_PASSWORD is not set.");
    return `${expiry}.l.${await hmac(payload)}`;
  }
  return `${expiry}.${await hmac(expiry)}`;
}

/** Who a session cookie belongs to, or null when it isn't a valid one. */
export async function sessionRole(token: string | undefined | null): Promise<Role | null> {
  if (!token) return null;
  const parts = token.split(".");
  const expiry = parts[0];
  if (!expiry || !/^\d+$/.test(expiry)) return null;
  if (Number(expiry) < Date.now()) return null;

  if (parts.length === 2) {
    return safeEqual(parts[1], await hmac(expiry)) ? "admin" : null;
  }
  if (parts.length === 3 && parts[1] === "l") {
    const payload = listenerPayload(expiry);
    return payload && safeEqual(parts[2], await hmac(payload)) ? "listener" : null;
  }
  return null;
}

export async function verifySessionToken(
  token: string | undefined | null,
): Promise<boolean> {
  return (await sessionRole(token)) !== null;
}

/**
 * Which role a password signs in as, or null for neither.
 *
 * Both are always compared, so the time taken doesn't say which one was
 * close. A LISTENER_PASSWORD equal to the admin one would make every tester
 * the owner, so that configuration signs in nobody as a listener.
 */
export function checkPassword(candidate: string): Role | null {
  const admin = process.env.ADMIN_PASSWORD;
  if (!admin) throw new Error("ADMIN_PASSWORD is not set. See .env.example.");
  const listener = process.env.LISTENER_PASSWORD;

  const isAdmin = safeEqual(candidate, admin);
  const isListener = Boolean(listener) && listener !== admin && safeEqual(candidate, listener!);
  return isAdmin ? "admin" : isListener ? "listener" : null;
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
