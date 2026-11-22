/**
 * The daily reminder's rules (lib/push.ts reminderDue and its words), without
 * sending anything. The refusals are the point: a reminder after the goal is
 * met, or a second one the same day, is the one that gets the switch turned off.
 */
import {
  isRemindAt,
  kahfReminderDue,
  kahfReminderText,
  minutesSinceJumuahBegan,
  RANDOM_FROM_MINUTES,
  RANDOM_REMIND_AT,
  RANDOM_UNTIL_MINUTES,
  remindAtLabel,
  reminderDue,
  reminderText,
  remindMinuteOn,
} from "../lib/push-rules";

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
// Sunset as Dallas had it that day, 5:24 PM (lib/sunset.ts works it out).
const fri = { weekday: 5, minutesNow: 13 * 60 + 5, sunset: 17 * 60 + 24, today: "2026-11-20", kahfSentOn: null, heardKahf: false };
expect("Friday 1:05 PM, not heard: due", kahfReminderDue(fri), true);
expect("Friday 12:55 PM, before Jumu'ah prayer is over: not due", kahfReminderDue({ ...fri, minutesNow: 12 * 60 + 55 }), false);
expect("Friday 5:20 PM, before maghrib: due", kahfReminderDue({ ...fri, minutesNow: 17 * 60 + 20 }), true);
expect("Friday 5:24 PM, maghrib, Jumu'ah over: not due", kahfReminderDue({ ...fri, minutesNow: 17 * 60 + 24 }), false);
expect("Friday 7 PM in June, sunset at 8:37: due", kahfReminderDue({ ...fri, minutesNow: 19 * 60, sunset: 20 * 60 + 37 }), true);
expect("Friday 9 PM, the evening reminder time: not due", kahfReminderDue({ ...fri, minutesNow: 21 * 60 }), false);
expect("already heard since Thursday evening: not due", kahfReminderDue({ ...fri, heardKahf: true }), false);
expect("already sent today: not due", kahfReminderDue({ ...fri, kahfSentOn: "2026-11-20" }), false);
expect("sent last Friday: due", kahfReminderDue({ ...fri, kahfSentOn: "2026-11-13" }), true);
expect("Thursday afternoon: not due", kahfReminderDue({ ...fri, weekday: 4 }), false);
expect("Saturday afternoon: not due", kahfReminderDue({ ...fri, weekday: 6 }), false);
expect("this Jumu'ah reaches back to Thursday's 5:24 PM from Friday 1 PM", minutesSinceJumuahBegan(13 * 60, 17 * 60 + 24), 19 * 60 + 36);
expect("Al-Kahf words", kahfReminderText(), { title: "Al-Kahf", body: "Jumu'ah" });

// ---- any time, or random ----------------------------------------------------
expect("any minute of the day is a time", [0, 6 * 60 + 30, 23 * 60 + 59].every(isRemindAt), true);
expect("random is a time", isRemindAt(RANDOM_REMIND_AT), true);
expect("past midnight, a fraction or a word is not", [24 * 60, 21.5 * 60 + 0.5, -2, "21:00", null].some(isRemindAt), false);
expect("a chosen time is due from that time", remindMinuteOn(6 * 60 + 30, "https://push.example/a", "2026-11-22"), 6 * 60 + 30);
{
  const ep = "https://web.push.apple.com/QOabc";
  const days = Array.from({ length: 60 }, (_, i) => `2026-12-${String((i % 30) + 1).padStart(2, "0")}${i >= 30 ? "x" : ""}`);
  const minutes = days.map((d) => remindMinuteOn(RANDOM_REMIND_AT, ep, d));
  expect(
    "random lands between noon and 10 PM, every day",
    minutes.every((m) => m >= RANDOM_FROM_MINUTES && m < RANDOM_UNTIL_MINUTES && m % 5 === 0),
    true,
  );
  expect("random moves from day to day", new Set(minutes).size > 30, true);
  expect(
    "random is the same minute on every pass that day",
    remindMinuteOn(RANDOM_REMIND_AT, ep, "2026-12-03") === remindMinuteOn(RANDOM_REMIND_AT, ep, "2026-12-03"),
    true,
  );
  expect(
    "two phones on one day get their own minute",
    remindMinuteOn(RANDOM_REMIND_AT, ep, "2026-12-03") !== remindMinuteOn(RANDOM_REMIND_AT, `${ep}2`, "2026-12-03") ||
      remindMinuteOn(RANDOM_REMIND_AT, ep, "2026-12-04") !== remindMinuteOn(RANDOM_REMIND_AT, `${ep}2`, "2026-12-04"),
    true,
  );
  // Spread across the window, not bunched: each of the ten hours gets some.
  const hours = new Set(
    Array.from({ length: 400 }, (_, i) => Math.floor(remindMinuteOn(RANDOM_REMIND_AT, ep, `d${i}`) / 60)),
  );
  expect("random reaches every hour from noon to 9 PM", hours.size, 10);
}
expect("labels", [21 * 60, 6 * 60 + 30, 0, 12 * 60 + 5, RANDOM_REMIND_AT].map(remindAtLabel), ["9 PM", "6:30 AM", "12 AM", "12:05 PM", "Random"]);

if (failures) {
  console.error(`\n${failures} push check(s) failed`);
  process.exit(1);
}
console.log("\nall push checks passed");
