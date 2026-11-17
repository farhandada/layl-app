/**
 * The phone's time zone, as the server learns it from a cookie
 * (components/time-zone-cookie.tsx).
 */
export const TIME_ZONE_COOKIE = "tz";

/**
 * Today's YYYY-MM-DD in `zone`, or null when the zone isn't one Intl knows —
 * a cookie is the client's to write, so it is checked rather than trusted.
 */
export function dateKeyIn(zone: string | undefined, now: Date = new Date()): string | null {
  if (!zone) return null;
  try {
    // Written encoded ("America%2FChicago"); harmless if already decoded.
    zone = decodeURIComponent(zone);
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return null;
  }
}
