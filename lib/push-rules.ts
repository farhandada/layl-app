/**
 * The daily reminder's rules, pure — lib/push.ts sends; `pnpm test:push`
 * holds these. Imports nothing, so the phone's picker reads the same choices.
 */

/**
 * The quick picks. Any minute of the day can be chosen besides (Settings →
 * Reminder → Pick a time): three evening times were all there was until
 * Nov 22 2026, and the owner asked for "a different timing … or another
 * button … random".
 */
export const REMIND_AT_PRESETS = [20 * 60, 21 * 60, 22 * 60] as const;

/**
 * Stored in `remindAt` for "a random time each day". A sentinel rather than
 * a column: the row already says when, and this is one more answer to that.
 */
export const RANDOM_REMIND_AT = -1;
/**
 * Random falls between noon and 10 PM on the phone's own clock — the owner's
 * window ("from like 12 to … 10 p.m."), in each phone's own zone rather than
 * Central for everyone, since the phone says where it is.
 */
export const RANDOM_FROM_MINUTES = 12 * 60;
export const RANDOM_UNTIL_MINUTES = 22 * 60;
const RANDOM_STEP_MINUTES = 5;

/** A value the server will store: any minute of the day, or Random. */
export function isRemindAt(value: unknown): value is number {
  return (
    value === RANDOM_REMIND_AT ||
    (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 24 * 60)
  );
}

/**
 * The minute today's reminder is due from. For Random, a minute in the
 * window picked from the phone and the date, so it moves day to day and is
 * the same answer on every pass of the sender that day — nothing to store.
 */
export function remindMinuteOn(remindAt: number, endpoint: string, today: string): number {
  if (remindAt !== RANDOM_REMIND_AT) return remindAt;
  // FNV-1a: spread, cheap, and the same in every process.
  let h = 0x811c9dc5;
  for (const ch of `${endpoint}|${today}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const slots = (RANDOM_UNTIL_MINUTES - RANDOM_FROM_MINUTES) / RANDOM_STEP_MINUTES;
  return RANDOM_FROM_MINUTES + (h % slots) * RANDOM_STEP_MINUTES;
}

/** How a choice is written in the app: "9 PM", "6:30 AM", "Random". */
export function remindAtLabel(remindAt: number): string {
  if (remindAt === RANDOM_REMIND_AT) return "Random";
  const h = Math.floor(remindAt / 60);
  const m = remindAt % 60;
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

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
