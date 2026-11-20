/**
 * The daily reminder's rules (lib/push.ts reminderDue and its words), without
 * sending anything. The refusals are the point: a reminder after the goal is
 * met, or a second one the same day, is the one that gets the switch turned off.
 */
import { kahfReminderDue, kahfReminderText, minutesSinceJumuahBegan, reminderDue, reminderText } from "../lib/push-rules";

let failures = 0;
function expect(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}

const base = { minutesNow: 21 * 60 + 2, remindAt: 21 * 60, today: "2026-11-18", lastSentOn: null, goalMet: false };
expect("9:02 PM, goal not met, nothing sent today: due", reminderDue(base), true);
expect("goal already met: not due", reminderDue({ ...base, goalMet: true }), false);
expect("already sent today: not due", reminderDue({ ...base, lastSentOn: "2026-11-18" }), false);
expect("sent yesterday: due", reminderDue({ ...base, lastSentOn: "2026-11-17" }), true);
expect("before the chosen time: not due", reminderDue({ ...base, minutesNow: 20 * 60 + 59 }), false);
expect("sender down at 9, back at 9:40: still due", reminderDue({ ...base, minutesNow: 21 * 60 + 40 }), true);

expect("words with a streak", reminderText(3, 5), { title: "3-day streak", body: "5 minutes keeps it going" });
expect("words with none", reminderText(0, 10), { title: "Layl", body: "10 minutes starts a streak" });

// Friday's Al-Kahf reminder: the afternoon of Jumu'ah, once, unless heard.
const fri = { weekday: 5, minutesNow: 13 * 60 + 5, today: "2026-11-20", kahfSentOn: null, heardKahf: false };
expect("Friday 1:05 PM, not heard: due", kahfReminderDue(fri), true);
expect("Friday 12:55 PM, before Jumu'ah prayer is over: not due", kahfReminderDue({ ...fri, minutesNow: 12 * 60 + 55 }), false);
expect("Friday 6 PM, about sunset, Jumu'ah over: not due", kahfReminderDue({ ...fri, minutesNow: 18 * 60 }), false);
expect("Friday 9 PM, the evening reminder time: not due", kahfReminderDue({ ...fri, minutesNow: 21 * 60 }), false);
expect("already heard since Thursday evening: not due", kahfReminderDue({ ...fri, heardKahf: true }), false);
expect("already sent today: not due", kahfReminderDue({ ...fri, kahfSentOn: "2026-11-20" }), false);
expect("sent last Friday: due", kahfReminderDue({ ...fri, kahfSentOn: "2026-11-13" }), true);
expect("Thursday afternoon: not due", kahfReminderDue({ ...fri, weekday: 4 }), false);
expect("Saturday afternoon: not due", kahfReminderDue({ ...fri, weekday: 6 }), false);
expect("this Jumu'ah reaches back to Thursday 6 PM from Friday 1 PM", minutesSinceJumuahBegan(13 * 60), 19 * 60);
expect("Al-Kahf words", kahfReminderText(), { title: "Al-Kahf", body: "Jumu'ah" });

if (failures) {
  console.error(`\n${failures} push check(s) failed`);
  process.exit(1);
}
console.log("\nall push checks passed");
