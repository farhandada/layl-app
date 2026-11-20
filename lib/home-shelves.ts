/**
 * When Home offers Al-Kahf, on the phone's own clock. Pure, so
 * `pnpm test:home-shelves` can walk a week hour by hour.
 *
 * Reciting Al-Kahf on Friday is Sunnah, and the day of Jumu'ah is counted
 * from sunset on Thursday to sunset on Friday. The server knows the phone's
 * zone, not its sunset, so the start is taken at 18:00 Thursday — about
 * sunset for most of the year where the owner lives — and the end is left at
 * midnight on Friday rather than guessed: a card that stays up after maghrib
 * only offers Al-Kahf a little late, while one that ends early hides it from
 * someone still in time.
 *
 * This file also decided a "Before sleep" shelf (Al-Mulk and As-Sajdah from
 * 20:00 to 04:00) for two days in Nov 2026. The owner took it off: Home did
 * not need it. Al-Kahf went from a shelf of eight reciters to one card with
 * one play button at the same time, which is why this answers yes or no
 * rather than listing shelves.
 */
export type PhoneClock = {
  /** 0 Sunday … 6 Saturday, on the phone's calendar. */
  weekday: number;
  /** 0–23 on the phone's clock. */
  hour: number;
};

const THURSDAY = 4;
const FRIDAY = 5;
const KAHF_FROM_HOUR_THURSDAY = 18;

/** The surah the card offers. */
export const KAHF = 18;

export function kahfIsDue({ weekday, hour }: PhoneClock): boolean {
  return weekday === FRIDAY || (weekday === THURSDAY && hour >= KAHF_FROM_HOUR_THURSDAY);
}

/**
 * How far back this Jumu'ah reaches from a clock on which Al-Kahf is due, in
 * whole hours, rounded up: the clock carries no minutes, and reaching up to
 * an hour before 18:00 on Thursday only counts an Al-Kahf finished at 17:30
 * as this week's, which it nearly is.
 */
export function hoursSinceJumuahBegan({ weekday, hour }: PhoneClock): number {
  return (weekday === FRIDAY ? hour + 24 - KAHF_FROM_HOUR_THURSDAY : hour - KAHF_FROM_HOUR_THURSDAY) + 1;
}
