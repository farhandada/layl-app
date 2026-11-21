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

/**
 * The weekday (0 Sunday), hour and minutes into the day in `zone`, or null for a zone Intl doesn't
 * know. Home's timed shelves read it (lib/home-shelves.ts).
 */
export function clockIn(
  zone: string | undefined,
  now: Date = new Date(),
): { weekday: number; hour: number; minutes: number } | null {
  if (!zone) return null;
  try {
    zone = decodeURIComponent(zone);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "short",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    }).formatToParts(now);
    const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
      parts.find((p) => p.type === "weekday")?.value ?? "",
    );
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    const minute = Number(parts.find((p) => p.type === "minute")?.value);
    if (weekday < 0 || !Number.isInteger(hour) || !Number.isInteger(minute)) return null;
    // `minutes` is into the day: what sunset is compared with.
    return { weekday, hour, minutes: hour * 60 + minute };
  } catch {
    return null;
  }
}
