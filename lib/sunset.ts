/**
 * When the sun sets where a phone is, to the nearest few minutes, from its
 * time zone alone. Pure: no location asked for, no service called.
 *
 * It exists for Al-Kahf (lib/home-shelves.ts, lib/push-rules.ts). The day of
 * Jumu'ah runs from maghrib on Thursday to maghrib on Friday, and the card
 * and the reminder kept to the clock instead — 18:00 Thursday to midnight
 * Friday — because the server knows a phone's zone and not its sunset. So
 * the card was still up hours after maghrib on Friday: "it's still there
 * even though maghrib already passed" (the owner, Nov 20 2026, when sunset
 * in Dallas was 5:24 PM). A flat 18:00 at both ends was the cheap answer and
 * is wrong by season: Central Time's sunset runs from about 5:20 PM in
 * December to 8:40 PM in June.
 *
 * A zone is not a place, so each is given one city that stands for it — the
 * owner's pick over one Central Time city for everybody, since a tester in
 * New York or London should get their own maghrib. Inside a zone the sun
 * sets up to half an hour apart east to west and by latitude, which is the
 * error this accepts. A zone not listed gets the Central Time city's sunset
 * read on its own clock: most listeners are there, and the same season at a
 * similar latitude is nearer than any flat hour.
 *
 * The formula is NOAA's short one (the "General Solar Position
 * Calculations"), good to a minute or two; `pnpm test:sunset` holds it to
 * known sunsets. Sunset is the sun's upper edge on the horizon with
 * refraction, 90.833° from overhead, which is when maghrib comes in.
 */

/** Latitude, longitude (east positive) and the city's own zone. */
type Place = { lat: number; lon: number; zone: string };

/** Central Time's stand-in, and everybody's whose zone isn't listed: Dallas. */
const CENTRAL: Place = { lat: 32.78, lon: -96.8, zone: "America/Chicago" };

const at = (lat: number, lon: number) => ({ lat, lon });
/** One city per zone, roughly where most of the zone's people are. */
const PLACES: Record<string, { lat: number; lon: number }> = {
  "America/Chicago": at(CENTRAL.lat, CENTRAL.lon),
  "America/New_York": at(40.71, -74.01),
  "America/Detroit": at(42.33, -83.05),
  "America/Toronto": at(43.65, -79.38),
  "America/Denver": at(39.74, -104.99),
  "America/Phoenix": at(33.45, -112.07),
  "America/Los_Angeles": at(34.05, -118.24),
  "America/Vancouver": at(49.28, -123.12),
  "America/Edmonton": at(51.05, -114.07),
  "America/Winnipeg": at(49.9, -97.14),
  "America/Halifax": at(44.65, -63.58),
  "America/Anchorage": at(61.22, -149.9),
  "Pacific/Honolulu": at(21.31, -157.86),
  "America/Mexico_City": at(19.43, -99.13),
  "America/Sao_Paulo": at(-23.55, -46.63),
  "Europe/London": at(51.51, -0.13),
  "Europe/Dublin": at(53.35, -6.26),
  "Europe/Paris": at(48.86, 2.35),
  "Europe/Berlin": at(52.52, 13.4),
  "Europe/Amsterdam": at(52.37, 4.9),
  "Europe/Brussels": at(50.85, 4.35),
  "Europe/Madrid": at(40.42, -3.7),
  "Europe/Rome": at(41.9, 12.5),
  "Europe/Stockholm": at(59.33, 18.07),
  "Europe/Istanbul": at(41.01, 28.98),
  "Europe/Moscow": at(55.76, 37.62),
  "Africa/Cairo": at(30.04, 31.24),
  "Africa/Casablanca": at(33.57, -7.59),
  "Africa/Lagos": at(6.52, 3.38),
  "Africa/Johannesburg": at(-26.2, 28.05),
  "Africa/Nairobi": at(-1.29, 36.82),
  "Asia/Riyadh": at(24.71, 46.68),
  "Asia/Kuwait": at(29.38, 47.99),
  "Asia/Qatar": at(25.29, 51.53),
  "Asia/Dubai": at(25.2, 55.27),
  "Asia/Amman": at(31.95, 35.93),
  "Asia/Baghdad": at(33.31, 44.37),
  "Asia/Tehran": at(35.69, 51.39),
  "Asia/Karachi": at(24.86, 67.0),
  "Asia/Kolkata": at(19.08, 72.88),
  "Asia/Dhaka": at(23.81, 90.41),
  "Asia/Jakarta": at(-6.21, 106.85),
  "Asia/Kuala_Lumpur": at(3.14, 101.69),
  "Asia/Singapore": at(1.35, 103.82),
  "Asia/Shanghai": at(31.23, 121.47),
  "Asia/Tokyo": at(35.68, 139.69),
  "Australia/Sydney": at(-33.87, 151.21),
  "Australia/Melbourne": at(-37.81, 144.96),
  "Australia/Perth": at(-31.95, 115.86),
  "Pacific/Auckland": at(-36.85, 174.76),
};

const RAD = Math.PI / 180;
/** Used where the sun doesn't set at all that day (far north in summer). */
const FLAT_MINUTES = 18 * 60;

/** Sunset on a calendar day at a place, in minutes after 00:00 UTC that day. */
function sunsetUtcMinutes(year: number, month: number, day: number, lat: number, lon: number): number | null {
  const dayOfYear = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 86_400_000);
  // Taken at 18:00 local solar time, about when the answer falls.
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + 6 / 24);
  const equation =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const declination =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHour = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(declination)) - Math.tan(lat * RAD) * Math.tan(declination);
  if (cosHour < -1 || cosHour > 1) return null;
  const hourAngle = Math.acos(cosHour) / RAD;
  return 720 - 4 * (lon - hourAngle) - equation;
}

/** Minutes into the day on a zone's clock, at an instant. */
function clockMinutes(zone: string, when: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(when);
    const h = Number(parts.find((p) => p.type === "hour")?.value);
    const m = Number(parts.find((p) => p.type === "minute")?.value);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  } catch {
    return null;
  }
}

/**
 * Sunset on `dateKey` (YYYY-MM-DD, the phone's own calendar day) as minutes
 * into that day on the phone's clock. Always answers: a zone it has no city
 * for gets the Central Time one's, and a day with no sunset gets 18:00.
 */
export function sunsetMinutes(zone: string | undefined, dateKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return FLAT_MINUTES;
  let name = zone ?? "";
  try {
    name = decodeURIComponent(name);
  } catch {
    // Not encoded, or badly: looked up as it is.
  }
  const listed = PLACES[name];
  const place: Place = listed ? { ...listed, zone: name } : CENTRAL;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = sunsetUtcMinutes(year, month, day, place.lat, place.lon);
  if (utc === null) return FLAT_MINUTES;
  // Read on the city's own clock, summer time and all. For an unlisted zone
  // that is Central's clock time, carried over as it stands.
  return clockMinutes(place.zone, new Date(Date.UTC(year, month - 1, day) + utc * 60_000)) ?? FLAT_MINUTES;
}
