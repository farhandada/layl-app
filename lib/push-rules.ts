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
 * …until about sunset, where the day of Jumu'ah ends. The server knows the
 * phone's zone, not its sunset, so 18:00 stands in for maghrib, the same
 * assumption Home's Al-Kahf shelf makes for Thursday evening
 * (lib/home-shelves.ts). Not the evening reminder times (8-10 PM): Al-Kahf
 * is for the day of Jumu'ah, and by 9 PM on Friday that day is over.
 */
export const KAHF_UNTIL_MINUTES = 18 * 60;

/**
 * Whether the Friday Al-Kahf reminder is due (the owner's pick, Nov 2026):
 * Friday afternoon, once that Jumu'ah, and only if Al-Kahf hasn't been
 * played since Thursday evening. Pure, for `pnpm test:push`.
 */
export function kahfReminderDue(opts: {
  weekday: number;
  minutesNow: number;
  today: string;
  kahfSentOn: string | null;
  heardKahf: boolean;
}): boolean {
  if (opts.weekday !== FRIDAY) return false;
  if (opts.minutesNow < KAHF_FROM_MINUTES || opts.minutesNow >= KAHF_UNTIL_MINUTES) return false;
  if (opts.kahfSentOn === opts.today) return false;
  return !opts.heardKahf;
}

/**
 * How far back "this Jumu'ah" reaches from now, in minutes: to 18:00 on
 * Thursday, which is six hours before Friday's midnight plus however far
 * into Friday it is.
 */
export function minutesSinceJumuahBegan(minutesIntoFriday: number): number {
  return minutesIntoFriday + 6 * 60;
}

/** The words. Labels, not explanations. */
export function kahfReminderText() {
  return { title: "Al-Kahf", body: "Jumu'ah" };
}
