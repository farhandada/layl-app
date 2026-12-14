/**
 * The day every circle runs on: Central time (the owner's pick, Dec 13
 * 2026: "For circles specifically, that should just be central time"; asked
 * whether to follow the zone most members are in instead, they picked
 * Central for every circle, which stores no one's zone).
 *
 * Until then a board read each member's ListenDay for the *viewer's* date,
 * and a ListenDay is keyed by its own phone's date: with one member in
 * India, 11.5 hours ahead, their Monday morning showed under a Texan's
 * Monday before it had begun, and the same minutes sat on different days
 * for different viewers. Listening is now counted a second time under this
 * zone's date as it is reported (`CircleListenDay`, lib/listen-days.ts), and
 * a circle's today, week and past days are all read from that. A person's
 * own streak and stats stay on their phone's day; for someone abroad the
 * circle's day turns over at Central midnight, not theirs.
 *
 * Client-safe: no database here.
 */
import { dateKeyIn } from "@/lib/time-zone";

export const CIRCLE_ZONE = "America/Chicago";

/** Today's YYYY-MM-DD for every circle. */
export function circleToday(now: Date = new Date()): string {
  return circleDateOf(now);
}

/** The circle day a moment falls on (a join, a circle's first day). */
export function circleDateOf(at: Date): string {
  // The zone is a constant Intl knows; the fallback is for the type alone.
  return dateKeyIn(CIRCLE_ZONE, at) ?? at.toISOString().slice(0, 10);
}
