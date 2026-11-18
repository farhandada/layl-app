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
