/**
 * Whose midnight ends a person's day: one zone for the account, which the
 * streak, its reminder and every "today" and "this month" of their listening
 * go by (the owner's picks, Dec 29 2026).
 *
 * Until then the day was whatever the phone's clock said. A tester abroad
 * listened after midnight there, still the evening before at home: their
 * circle, on Central (lib/circle-day.ts), had the day and their streak drew
 * a cloud. Now a phone that lands in another zone asks once whether to keep
 * the old one (components/travel-zone.tsx), and Settings → Time zone holds
 * any city. Circles stay on Central.
 *
 * **A change starts tomorrow** (the owner's pick, as the daily goal's does):
 * switching at 11 PM must not buy another evening. "Tomorrow" is taken at
 * the later of the two zones' next midnights, so the date only ever moves
 * forward: going west, today still ends when it was going to, and tomorrow
 * runs long; going east, tomorrow runs short.
 *
 * What is the phone's own stays the phone's: Al-Kahf's Friday, daytime
 * notifications, the hour of the night sky. Pure and client-safe;
 * `pnpm test:day-zone`.
 */
import { addDays } from "@/lib/streak";
import { clockIn, dateKeyIn } from "@/lib/time-zone";

export type DayZone = {
  /** In force until `nextAt`; null for an account no phone has opened since this existed. */
  zone: string | null;
  /** The city chosen, as Settings writes it. Null is Automatic: the phone's zone. */
  city: string | null;
  /** The zone that takes over at `nextAt` (ISO), or null. */
  next: string | null;
  nextAt: string | null;
};

export const NO_DAY_ZONE: DayZone = { zone: null, city: null, next: null, nextAt: null };

/** The zone in force at `now`. */
export function zoneAt(d: DayZone, now: Date = new Date()): string | null {
  return d.next && d.nextAt && now.getTime() >= Date.parse(d.nextAt) ? d.next : d.zone;
}

/** The zone last settled on, whether or not it has started. */
export function settledZone(d: DayZone): string | null {
  return d.next ?? d.zone;
}

/** Whether two zones read the same date and time at `now`: nothing to ask, nothing to wait for. */
export function sameClock(a: string, b: string, now: Date = new Date()): boolean {
  if (a === b) return true;
  return dateKeyIn(a, now) === dateKeyIn(b, now) && clockIn(a, now)?.minutes === clockIn(b, now)?.minutes;
}

/** The first moment, to the second, at which `zone` reads `date`. */
export function startOfDay(zone: string, date: string): number {
  // No zone is more than 14 hours from UTC, so the edge is inside this span.
  let lo = Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000) - 15 * 3600;
  let hi = lo + 30 * 3600;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if ((dateKeyIn(zone, new Date(mid * 1000)) ?? "") >= date) hi = mid;
    else lo = mid;
  }
  return hi * 1000;
}

/** `d` once `zone` is chosen at `now`: at once where the clocks agree, else from tomorrow. */
export function chooseZone(d: DayZone, zone: string, city: string | null, now: Date = new Date()): DayZone {
  const from = zoneAt(d, now);
  if (!from || sameClock(from, zone, now)) return { zone, city, next: null, nextAt: null };
  const tomorrow = addDays(dateKeyIn(from, now)!, 1);
  const at = Math.max(startOfDay(from, tomorrow), startOfDay(zone, tomorrow));
  return { zone: from, city, next: zone, nextAt: new Date(at).toISOString() };
}

/**
 * What a phone opening in `phone` means. `settled` is the zone this phone
 * last had settled there (asked about, or nothing to ask), null for none.
 *
 * - The first phone ever: its zone is taken, as it always was.
 * - Automatic, in a new zone: ask, until answered.
 * - A city was chosen: ask only when this phone has moved since; someone who
 *   picked Makkah from Texas is not on a trip.
 */
export function onOpen(d: DayZone, phone: string, settled: string | null, now: Date = new Date()): { zone: DayZone; ask: boolean } {
  const home = settledZone(d);
  if (!home) return { zone: { ...NO_DAY_ZONE, zone: phone }, ask: false };
  if (sameClock(home, phone, now)) {
    // Chicago to Winnipeg: the same clock today, kept as where the phone is.
    const follow = d.city === null && !d.next && home !== phone;
    return { zone: follow ? { ...d, zone: phone } : d, ask: false };
  }
  const moved = settled !== phone;
  return { zone: d, ask: d.city === null ? moved : moved && settled !== null };
}
