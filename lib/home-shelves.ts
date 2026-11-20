/**
 * Which of Home's timed shelves apply at a moment on the phone's own clock.
 * Pure, so `pnpm test:home-shelves` can walk a week hour by hour.
 *
 * Spotify changes Home with the time of day; Layl does it with the Sunnah
 * (the owner's pick, Nov 2026):
 *
 * - **Al-Kahf for Jumu'ah.** Reciting Al-Kahf on Friday is Sunnah, and the
 *   day of Jumu'ah is counted from sunset on Thursday to sunset on Friday.
 *   The server knows the phone's zone, not its sunset, so the start is taken
 *   at 18:00 Thursday — about sunset for most of the year where the owner
 *   lives — and the end is left at midnight on Friday rather than guessed: a
 *   shelf that stays up after maghrib only offers Al-Kahf a little late,
 *   while one that ends early hides it from someone still in time.
 * - **Before sleep.** Al-Mulk and As-Sajdah were recited by the Prophet ﷺ
 *   at night before sleeping. From 20:00 to 04:00, which covers the hours
 *   after isha in any season without needing prayer times.
 */
export type TimedShelf = "kahf" | "night";

export type PhoneClock = {
  /** 0 Sunday … 6 Saturday, on the phone's calendar. */
  weekday: number;
  /** 0–23 on the phone's clock. */
  hour: number;
};

const THURSDAY = 4;
const FRIDAY = 5;
const KAHF_FROM_HOUR_THURSDAY = 18;
const NIGHT_FROM_HOUR = 20;
const NIGHT_UNTIL_HOUR = 4;

export function timedShelves({ weekday, hour }: PhoneClock): TimedShelf[] {
  const shelves: TimedShelf[] = [];
  if (weekday === FRIDAY || (weekday === THURSDAY && hour >= KAHF_FROM_HOUR_THURSDAY)) {
    shelves.push("kahf");
  }
  if (hour >= NIGHT_FROM_HOUR || hour < NIGHT_UNTIL_HOUR) shelves.push("night");
  return shelves;
}

/** The surahs each shelf offers, in the order the shelf shows them. */
export const SHELF_SURAHS: Record<TimedShelf, number[]> = {
  kahf: [18],
  night: [67, 32],
};
