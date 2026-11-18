/**
 * Sign-in: one password for the owner, a personal code for each tester.
 *
 * ADMIN_PASSWORD signs in the owner. A tester signs in with the code on their
 * invite (Settings → Testers), which names their Account row; what they may
 * do is enforced in `proxy.ts`, and components/role-provider.tsx only hides
 * what the server would refuse anyway.
 *
 * The owner's cookie is `<expiryMs>.<hmac>`, unchanged from when there was one
 * role, so every phone already signed in stays signed in. A tester's is
 * `<expiryMs>.t.<accountId>.<hmac>` with the account inside what is signed, so
 * it can't be edited into another tester's or into the owner's shape. Whether
 * that tester is still switched on is the database's answer, asked in
 * proxy.ts (lib/account-access.ts), since a signature can't be taken back.
 * Until Nov 2026 testers shared one LISTENER_PASSWORD and one identity
 * (`<expiryMs>.l.<hmac>`); those cookies no longer verify.
 *
 * Uses Web Crypto rather than node:crypto so this module works unchanged in
 * any runtime.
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

/** The owner's Account id. Testers' are cuids. */
export const OWNER_ACCOUNT_ID = "owner";

/** Who a valid session cookie belongs to. */
export type Session = { role: Role; accountId: string };

/** Account ids are cuids (or "owner"); nothing else is let into a payload. */
const ACCOUNT_ID = /^[a-z0-9]{1,40}$/;

export async function createSessionToken(
  role: Role = "admin",
  accountId: string = OWNER_ACCOUNT_ID,
): Promise<string> {
  const expiry = String(Date.now() + SESSION_MAX_AGE * 1000);
  if (role === "listener") {
    if (!ACCOUNT_ID.test(accountId)) throw new Error("Not an account id");
    const payload = `${expiry}.t.${accountId}`;
    return `${payload}.${await hmac(payload)}`;
  }
  return `${expiry}.${await hmac(expiry)}`;
}

/** Who a session cookie belongs to, or null when it isn't a valid one. */
export async function sessionFrom(token: string | undefined | null): Promise<Session | null> {
  if (!token) return null;
  const parts = token.split(".");
  const expiry = parts[0];
  if (!expiry || !/^\d+$/.test(expiry)) return null;
  if (Number(expiry) < Date.now()) return null;

  if (parts.length === 2) {
    return safeEqual(parts[1], await hmac(expiry))
      ? { role: "admin", accountId: OWNER_ACCOUNT_ID }
      : null;
  }
  if (parts.length === 4 && parts[1] === "t" && ACCOUNT_ID.test(parts[2])) {
    const payload = `${expiry}.t.${parts[2]}`;
    return safeEqual(parts[3], await hmac(payload))
      ? { role: "listener", accountId: parts[2] }
      : null;
  }
  return null;
}

export async function sessionRole(token: string | undefined | null): Promise<Role | null> {
  return (await sessionFrom(token))?.role ?? null;
}

/** Whether a password is the owner's. Testers sign in with a code instead. */
export function checkPassword(candidate: string): boolean {
  const admin = process.env.ADMIN_PASSWORD;
  if (!admin) throw new Error("ADMIN_PASSWORD is not set. See .env.example.");
  return safeEqual(candidate, admin);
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
