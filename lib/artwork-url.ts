/**
 * Signed addresses for the lock screen's artwork.
 *
 * iOS fetches Media Session artwork **without the page's cookies**. Every
 * other picture in this app sits behind the password gate, so the lock screen
 * asked for the photograph, was refused as a stranger, and drew its grey
 * placeholder — title and reciter correct, tile empty. Seen in the iOS
 * simulator in Nov 2026; nothing on a laptop shows it, because a laptop has
 * no lock screen to fetch for.
 *
 * So /api/artwork is reachable without a session, and is not thereby open:
 * it answers only for an address carrying this signature, which only a
 * signed-in page is ever handed. The gate has moved from the cookie to the
 * URL — the same bargain as a pre-signed storage link — rather than been
 * lifted. A signature is bound to one picture's storage key, so it cannot be
 * turned on anything else in the bucket, and it is made with SESSION_SECRET,
 * so rotating that retires every address ever issued.
 *
 * Node runtime only: the queries that call it and the route that checks it
 * both are.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { storageKeyFor } from "@/lib/storage";
import { initials } from "@/lib/avatar";

/** The only pictures a recitation can show, and so the only ones signed. */
const SIGNABLE = /^(reciters|covers)\/[A-Za-z0-9._-]+$/;

function sign(key: string): string | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  return createHmac("sha256", secret).update(`artwork:${key}`).digest("hex").slice(0, 40);
}

/** The lock-screen address for a cover or reciter photo, or null if it has none. */
export function artworkUrlFor(pictureUrl: string | null | undefined): string | null {
  const key = storageKeyFor(pictureUrl);
  if (!key || !SIGNABLE.test(key)) return null;
  const sig = sign(key);
  // `w=1` on a cover: the square became the whole cover (Dec 1 2026), and
  // the cropped one is cached immutably on every phone at the old address.
  // The route ignores it; it only has to make the address new.
  const whole = key.startsWith("covers/") ? "&w=1" : "";
  return sig ? `/api/artwork?k=${encodeURIComponent(key)}&s=${sig}${whole}` : null;
}

/** The storage key an address names, if its signature is ours. */
export function verifiedArtworkKey(key: string | null, sig: string | null): string | null {
  if (!key || !sig || !SIGNABLE.test(key)) return null;
  const want = sign(key);
  if (!want || want.length !== sig.length) return null;
  return timingSafeEqual(Buffer.from(want), Buffer.from(sig)) ? key : null;
}

/**
 * Initials the lock screen can draw. The picture is rendered with the font
 * next/og bundles (Geist), which has Latin letters and digits and not much
 * else — a name whose initials fall outside that keeps the app icon rather
 * than drawing empty boxes.
 */
const DRAWABLE_INITIALS = /^[A-Z0-9]{1,2}$/;

/**
 * The lock-screen address for a recitation with no picture: the reciter's
 * initials, as the player draws them in the app. Until Nov 2026 such a
 * recitation showed the app icon on the lock screen while the app itself
 * showed "ME" — the owner asked for the two to match.
 *
 * Signed for the same reason as a photo: the route renders an image on a
 * 1GB VM, and an unsigned address would let anyone ask it to, endlessly.
 */
export function initialsArtworkUrlFor(name: string | null | undefined): string | null {
  if (!name) return null;
  const text = initials(name);
  if (!DRAWABLE_INITIALS.test(text)) return null;
  const sig = sign(`initials/${text}`);
  return sig ? `/api/artwork?i=${text}&s=${sig}` : null;
}

/** The initials an address names, if its signature is ours. */
export function verifiedArtworkInitials(text: string | null, sig: string | null): string | null {
  if (!text || !sig || !DRAWABLE_INITIALS.test(text)) return null;
  const want = sign(`initials/${text}`);
  if (!want || want.length !== sig.length) return null;
  return timingSafeEqual(Buffer.from(want), Buffer.from(sig)) ? text : null;
}
