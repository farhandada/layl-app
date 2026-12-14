/**
 * When Home offers Al-Kahf, on the phone's own clock. Pure, so
 * `pnpm test:home-shelves` can walk a week hour by hour.
 *
 * Reciting Al-Kahf on Friday is Sunnah, and the day of Jumu'ah is counted
 * from sunset on Thursday to sunset on Friday. So is the card: maghrib to
 * maghrib, with sunset worked out from the phone's time zone (lib/sunset.ts).
 * Until Nov 20 2026 it ran 18:00 Thursday to midnight Friday, the end left
 * late on purpose since the server knew no sunset — and the owner met it
 * still up on a Friday night, hours after maghrib.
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
  /** Minutes into the day on the phone's clock. */
  minutes: number;
  /** Today's sunset on that clock, in minutes into the day. */
  sunset: number;
};

const THURSDAY = 4;
const FRIDAY = 5;

/** The surah the card offers. */
export const KAHF = 18;

export function kahfIsDue({ weekday, minutes, sunset }: PhoneClock): boolean {
  return (weekday === THURSDAY && minutes >= sunset) || (weekday === FRIDAY && minutes < sunset);
}

/**
 * How far back this Jumu'ah reaches from a clock on which Al-Kahf is due, in
 * minutes: to Thursday's sunset. On Friday that is taken as today's sunset a
 * day earlier — the two are a minute or two apart — and a quarter of an hour
 * is added, so an Al-Kahf finished just before maghrib on Thursday counts as
 * this week's, which it nearly is.
 */
export function minutesSinceJumuahBegan({ weekday, minutes, sunset }: PhoneClock): number {
  return (weekday === FRIDAY ? minutes + 24 * 60 - sunset : minutes - sunset) + 15;
}

/**
 * On repeat's tiles on Home: the most played, less whatever the screen
 * already shows above them. Until Dec 14 2026 a light listener's Home was
 * one recitation four times: the card's Resume, Also in progress and both
 * On repeat tiles were Al-Kahf (seen on the test account, and what a new
 * tester's Home looks like in their first week). What you are partway
 * through is already the card and the shelf under it; the tiles are for
 * the rest. The sheet behind See all still ranks every one.
 */
export function repeatTiles<T extends { id: string }>(mostPlayed: T[], shownAbove: { id: string }[], tiles: number): T[] {
  const above = new Set(shownAbove.map((t) => t.id));
  return mostPlayed.filter((t) => !above.has(t.id)).slice(0, tiles);
}
