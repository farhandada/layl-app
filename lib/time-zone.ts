/**
 * The phone's time zone, as the server learns it from a cookie
 * (components/time-zone-cookie.tsx).
 */
export const TIME_ZONE_COOKIE = "tz";

/**
 * One formatter a zone, kept: making one costs far more than using it, and
 * a day is asked for on every listening report and every second a recitation
 * plays. Only a zone Intl knows gets in; the cap is for odd spellings of one.
 */
const MAX_KEPT = 1000;
function formatter(kept: Map<string, Intl.DateTimeFormat>, zone: string, make: () => Intl.DateTimeFormat) {
  let f = kept.get(zone);
  if (!f) {
    f = make();
    if (kept.size >= MAX_KEPT) kept.clear();
    kept.set(zone, f);
  }
  return f;
}
const dates = new Map<string, Intl.DateTimeFormat>();
const clocks = new Map<string, Intl.DateTimeFormat>();

/**
 * Today's YYYY-MM-DD in `zone`, or null when the zone isn't one Intl knows —
 * a cookie is the client's to write, so it is checked rather than trusted.
 */
export function dateKeyIn(zone: string | undefined, now: Date = new Date()): string | null {
  if (!zone) return null;
  try {
    // Written encoded ("America%2FChicago"); harmless if already decoded.
    const timeZone = decodeURIComponent(zone);
    // en-CA formats as YYYY-MM-DD.
    return formatter(
      dates,
      timeZone,
      () => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
    ).format(now);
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
    const timeZone = decodeURIComponent(zone);
    const parts = formatter(
      clocks,
      timeZone,
      () => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }),
    ).formatToParts(now);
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
