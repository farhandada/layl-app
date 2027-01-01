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

/**
 * How long Apple or Google may hold the streak reminder for a phone it can't
 * reach: until that phone's midnight, as long as the reminder is any use. It
 * was an hour until Dec 29 2026, so a phone with no signal from 8 to 9 PM
 * (a flight, a dead battery) never got that day's at all.
 */
export function reminderTtlSeconds(minutesNow: number): number {
  return Math.max(1, 24 * 60 - minutesNow) * 60;
}

/**
 * The words, as the owner asked for them on Nov 27 2026, after Duolingo's:
 * what is at stake in the title, the one thing to do under it, with the
 * minutes of the goal they chose. On a lock screen nobody has the app open,
 * and "12-day streak / 5 minutes keeps it going" read as a row out of it.
 * It named the recitation you were partway through for three days
 * ("Al-Mulk · 6 min left"); the owner took that out with the rest.
 */
export function reminderText(streakDays: number, goalMinutes: number) {
  return {
    title: streakDays > 0 ? `Don't lose your ${streakDays}-day streak` : "Start your streak",
    body: `Listen for ${goalMinutes} ${goalMinutes === 1 ? "minute" : "minutes"} today.`,
  };
}

/**
 * The day after a miss, while the streak can still be won back (lib/streak.ts,
 * WinBack): the morning one and that evening's reminder say the same thing.
 * `toGo` is the minutes left of the double; `started` once some of it is in.
 */
export function restoreText(lostDays: number, toGo: number, started: boolean) {
  const minutes = toGo === 1 ? "minute" : "minutes";
  return {
    title: `Restore your ${lostDays}-day streak`,
    body: started ? `Listen for ${toGo} more ${minutes} today.` : `Listen for ${toGo} ${minutes} today.`,
  };
}

/**
 * The kinds of notification, each its own switch (Settings → Notifications).
 * Every kind but the streak reminder is a plain switch; the reminder is its
 * time, null when off.
 */
export const NOTIFY_KINDS = ["kahf", "followed", "circles", "weekly"] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];

/**
 * When the ones nobody set a time for may arrive: 9 AM to 10 PM on the
 * phone's clock. A recitation published at 3 AM by the worker, or a friend
 * passing you at midnight, waits for the morning rather than lighting a
 * phone on a nightstand.
 */
export const DAYTIME_FROM_MINUTES = 9 * 60;
export const DAYTIME_UNTIL_MINUTES = 22 * 60;
/** The morning a lost streak can be restored: told by noon or left to the evening's reminder. */
export const RESTORE_UNTIL_MINUTES = 12 * 60;
const isDaytime = (m: number) => m >= DAYTIME_FROM_MINUTES && m < DAYTIME_UNTIL_MINUTES;

/**
 * "Restore your 12-day streak", the morning after a miss (the owner, Dec 31
 * 2026). Once, and not to someone who has already tapped Restore. Goes with
 * the streak reminder's own switch.
 */
export function restoreDue(opts: {
  minutesNow: number;
  today: string;
  restoreSentOn: string | null;
  /** Yesterday's streak can be won back, and Restore hasn't been tapped. */
  offered: boolean;
}): boolean {
  if (!opts.offered || opts.restoreSentOn === opts.today) return false;
  return opts.minutesNow >= DAYTIME_FROM_MINUTES && opts.minutesNow < RESTORE_UNTIL_MINUTES;
}

/**
 * How long the newest recitation must have been out before "new from"
 * goes: imports arrive in bursts (107 in one day, Nov 23 2026), and a
 * notification at the first of them would tell of one and hold the rest a
 * day, once-a-day being the other rule here.
 */
export const FOLLOWED_SETTLE_MINUTES = 30;

/**
 * New from reciters you follow: one notification a day at most, in the
 * daytime, once the burst it reports has settled.
 */
export function followedDue(opts: {
  minutesNow: number;
  today: string;
  followedSentOn: string | null;
  /** Minutes since the newest unannounced recitation was published; null for none. */
  newestMinutesAgo: number | null;
}): boolean {
  if (opts.newestMinutesAgo === null) return false;
  if (opts.followedSentOn === opts.today) return false;
  if (!isDaytime(opts.minutesNow)) return false;
  return opts.newestMinutesAgo >= FOLLOWED_SETTLE_MINUTES;
}

/** One reciter's new recitations, oldest first, by the names they're shown with. */
export type NewFrom = { reciter: string; titles: string[] };

export function followedText(groups: NewFrom[]) {
  const total = groups.reduce((n, g) => n + g.titles.length, 0);
  if (groups.length === 1) {
    const [{ reciter, titles }] = groups;
    if (titles.length === 1) return { title: `New from ${reciter}`, body: titles[0] };
    const shown = titles.slice(0, 3).join(" · ");
    return {
      title: `${titles.length} new from ${reciter}`,
      body: titles.length > 3 ? `${shown} +${titles.length - 3}` : shown,
    };
  }
  const names = groups.map((g) => g.reciter);
  const listed =
    names.length <= 3
      ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
      : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return { title: `${total} new recitations`, body: listed };
}

/**
 * Circles: others have listened today and you haven't (the owner's pick,
 * Nov 29 2026). It was "Ahmad passed you / Catch up in Brothers", a race's
 * words; circles are for keeping each other going. Once a day at most, in
 * the daytime, and only once half of the others have listened: one person
 * up at Fajr is not "the circle listened". Never once you've listened
 * yourself, which is all it asks for.
 */
export function circleDue(opts: {
  minutesNow: number;
  today: string;
  circleSentOn: string | null;
  mySeconds: number;
  /** How many of the other members have a minute or more today. */
  listened: number;
  /** How many other members there are. */
  others: number;
}): boolean {
  if (opts.circleSentOn === opts.today) return false;
  if (opts.mySeconds >= 60) return false;
  if (opts.others < 1 || opts.listened < Math.max(1, Math.ceil(opts.others / 2))) return false;
  return isDaytime(opts.minutesNow);
}

/**
 * "3 of 5 in Family listened today / Join them." The five counts you. With
 * one listener a count reads oddly ("1 of 2"), so that one is named.
 */
export function circleText(circle: string, listened: string[], members: number) {
  if (listened.length === 1) return { title: `${listened[0]} listened today`, body: `Join them in ${circle}.` };
  return { title: `${listened.length} of ${members} in ${circle} listened today`, body: "Join them." };
}

/** Sunday, from 6 PM: the week is all but over. */
const SUNDAY = 0;
export const WEEKLY_FROM_MINUTES = 18 * 60;

export function weeklyDue(opts: { weekday: number; minutesNow: number; today: string; weeklySentOn: string | null }): boolean {
  if (opts.weekday !== SUNDAY) return false;
  if (opts.weeklySentOn === opts.today) return false;
  return opts.minutesNow >= WEEKLY_FROM_MINUTES;
}

/** "2 h 40 min", "45 min", "1 h". */
export function hoursAndMinutes(seconds: number): string {
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function weeklyText(week: { seconds: number; daysMet: number }) {
  return { title: "Your week", body: `${hoursAndMinutes(week.seconds)} · ${week.daysMet} of 7 days` };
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

/**
 * The words: a question, the owner's (Nov 27 2026). "Al-Kahf / Jumu'ah" was
 * two labels. No "Surah" in the title, which iOS keeps to one line.
 */
export function kahfReminderText() {
  return { title: "Did you recite Al-Kahf yet?", body: "Listen with your favorite reciter." };
}

export type DaytimeKind = NotifyKind | "restore";

/**
 * One notification in the daytime, whichever kind (the owner, Nov 27 2026:
 * "don't bombard them … maybe just once a day"). Al-Kahf, a circle's news, new
 * recitations and the weekly summary share that one turn; the streak
 * reminder is apart, at its own time and only when the goal isn't met, so
 * someone who listens daily gets one a day at most. Before this a Friday
 * with everything on was four.
 *
 * A turn is spent by any of those kinds having gone today, read off the
 * dates each already keeps. And it is held for the kind the day belongs to:
 * on a Friday for Al-Kahf until it has gone, been heard or sunset has
 * passed, on a Sunday for the weekly summary until it has gone — or new
 * recitations at 9:30 AM would take the turn Al-Kahf wants at 1 PM.
 *
 * "restore" (a lost streak, today only) takes the turn from every kind but
 * Al-Kahf: on a Friday the day stays Al-Kahf's and the evening reminder says
 * it instead. On a Sunday it goes before the week's summary.
 */
export function daytimeTurnFree(opts: {
  kind: DaytimeKind;
  today: string;
  /** The date each daytime kind last went on. */
  sentOn: Partial<Record<DaytimeKind, string | null>>;
  /** Al-Kahf's switch is on, it is Friday before sunset, and it hasn't been heard or sent. */
  kahfPending: boolean;
  /** The weekly summary's switch is on, it is Sunday, and it hasn't gone. */
  weeklyPending: boolean;
}): boolean {
  if (Object.values(opts.sentOn).some((date) => date === opts.today)) return false;
  if (opts.kahfPending && opts.kind !== "kahf") return false;
  if (opts.weeklyPending && !["weekly", "kahf", "restore"].includes(opts.kind)) return false;
  return true;
}
