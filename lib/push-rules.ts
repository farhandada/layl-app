/** The daily reminder's rules, pure — lib/push.ts sends; `pnpm test:push` holds these. */

/**
 * Whether a reminder is due — pure, so `pnpm test:push` can hold the rules.
 * Due from the chosen minute until midnight, so a sender that was down at
 * 9 PM still reminds at 9:40 rather than never.
 */
export function reminderDue(opts: {
  minutesNow: number;
  remindAt: number;
  today: string;
  lastSentOn: string | null;
  goalMet: boolean;
}): boolean {
  if (opts.goalMet) return false;
  if (opts.lastSentOn === opts.today) return false;
  return opts.minutesNow >= opts.remindAt;
}

/** The words. Labels, not explanations — the app's copy rule. */
export function reminderText(streakDays: number, goalMinutes: number) {
  return {
    title: streakDays > 0 ? `${streakDays}-day streak` : "Layl",
    body: `${goalMinutes} minutes ${streakDays > 0 ? "keeps it going" : "starts a streak"}`,
  };
}

/** Friday, on the phone's calendar (0 is Sunday). */
const FRIDAY = 5;
/** From after the Jumu'ah prayer… */
export const KAHF_FROM_MINUTES = 13 * 60;
/**
 * …until sunset, where the day of Jumu'ah ends: the phone's own, worked out
 * from its time zone (lib/sunset.ts) and handed in. It was a flat 18:00
 * until Nov 20 2026, which in a Central Time summer is two and a half hours
 * short. Not the evening reminder times (8-10 PM): Al-Kahf is for the day of
 * Jumu'ah, and after maghrib on Friday that day is over.
 */

/**
 * Whether the Friday Al-Kahf reminder is due (the owner's pick, Nov 2026):
 * Friday afternoon, once that Jumu'ah, and only if Al-Kahf hasn't been
 * played since Thursday evening. Pure, for `pnpm test:push`.
 */
export function kahfReminderDue(opts: {
  weekday: number;
  minutesNow: number;
  /** Today's sunset on the phone's clock, in minutes into the day. */
  sunset: number;
  today: string;
  kahfSentOn: string | null;
  heardKahf: boolean;
}): boolean {
  if (opts.weekday !== FRIDAY) return false;
  if (opts.minutesNow < KAHF_FROM_MINUTES || opts.minutesNow >= opts.sunset) return false;
  if (opts.kahfSentOn === opts.today) return false;
  return !opts.heardKahf;
}

/**
 * How far back "this Jumu'ah" reaches from a time on Friday, in minutes: to
 * Thursday's sunset, taken as today's a day earlier (they are a minute or
 * two apart).
 */
export function minutesSinceJumuahBegan(minutesIntoFriday: number, sunset: number): number {
  return minutesIntoFriday + 24 * 60 - sunset;
}

/** The words. Labels, not explanations. */
export function kahfReminderText() {
  return { title: "Al-Kahf", body: "Jumu'ah" };
}
