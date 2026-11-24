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
  circleDue,
  circleText,
  followedDue,
  followedText,
  hoursAndMinutes,
  passedSince,
  weeklyDue,
  weeklyText,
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

// ---- the streak reminder names what you're partway through -------------------
expect(
  "words with a recitation partway through",
  reminderText(12, 5, { name: "Al-Mulk", secondsLeft: 6 * 60 + 10 }),
  { title: "12-day streak", body: "Al-Mulk · 6 min left — 5 minutes keeps it going" },
);
expect("under a minute left still says 1", reminderText(0, 5, { name: "An-Nas", secondsLeft: 20 }).body, "An-Nas · 1 min left — 5 minutes starts a streak");

// ---- new from reciters you follow ---------------------------------------------
const nf = { minutesNow: 14 * 60, today: "2026-11-24", followedSentOn: null, newestMinutesAgo: 45 };
expect("2 PM, settled 45 min: due", followedDue(nf), true);
expect("nothing new: not due", followedDue({ ...nf, newestMinutesAgo: null }), false);
expect("published 10 min ago, burst may go on: not yet", followedDue({ ...nf, newestMinutesAgo: 10 }), false);
expect("already one today: not due", followedDue({ ...nf, followedSentOn: "2026-11-24" }), false);
expect("3 AM: waits for the morning", followedDue({ ...nf, minutesNow: 3 * 60 }), false);
expect("9 AM: the morning", followedDue({ ...nf, minutesNow: 9 * 60 }), true);
expect("10 PM: night", followedDue({ ...nf, minutesNow: 22 * 60 }), false);
expect("one recitation", followedText([{ reciter: "Yasser Al-Dosari", titles: ["Ar-Rahman"] }]), {
  title: "New from Yasser Al-Dosari",
  body: "Ar-Rahman",
});
expect("several from one reciter", followedText([{ reciter: "Maher Al Meaqli", titles: ["Al-Mulk", "Ya-Sin", "Al-Kahf", "Maryam", "Ta-Ha"] }]), {
  title: "5 new from Maher Al Meaqli",
  body: "Al-Mulk · Ya-Sin · Al-Kahf +2",
});
expect(
  "two reciters",
  followedText([
    { reciter: "A", titles: ["x", "y"] },
    { reciter: "B", titles: ["z"] },
  ]),
  { title: "3 new recitations", body: "A and B" },
);
expect(
  "five reciters",
  followedText(["A", "B", "C", "D", "E"].map((r) => ({ reciter: r, titles: ["x"] }))),
  { title: "5 new recitations", body: "A, B and 3 more" },
);

// ---- circles ------------------------------------------------------------------
expect("first look of the day tells of nobody", passedSince(null, ["a", "b"]), []);
expect("someone new ahead passed you", passedSince(["a"], ["a", "b"]), ["b"]);
expect("someone already ahead didn't", passedSince(["a", "b"], ["a", "b"]), []);
expect("you passed someone: nothing", passedSince(["a", "b"], ["a"]), []);
const cd = { minutesNow: 15 * 60, today: "2026-11-24", circleSentOn: null, mySeconds: 22 * 60 };
expect("3 PM, you've listened: due", circleDue(cd), true);
expect("you haven't listened: the streak reminder's job", circleDue({ ...cd, mySeconds: 0 }), false);
expect("already one today", circleDue({ ...cd, circleSentOn: "2026-11-24" }), false);
expect("11 PM: not at night", circleDue({ ...cd, minutesNow: 23 * 60 }), false);
expect("circle words", circleText("Brothers", "Ahmad", 34, 22), { title: "Brothers", body: "Ahmad passed you · 34 min to your 22" });

// ---- weekly summary -----------------------------------------------------------
const wk = { weekday: 0, minutesNow: 18 * 60 + 5, today: "2026-11-29", weeklySentOn: null };
expect("Sunday 6:05 PM: due", weeklyDue(wk), true);
expect("Sunday 5 PM: not yet", weeklyDue({ ...wk, minutesNow: 17 * 60 }), false);
expect("Saturday evening: no", weeklyDue({ ...wk, weekday: 6 }), false);
expect("sent tonight already", weeklyDue({ ...wk, weeklySentOn: "2026-11-29" }), false);
expect("time words", [45 * 60, 60 * 60, 160 * 60, 59].map(hoursAndMinutes), ["45 min", "1 h", "2 h 40 min", "1 min"]);
expect("weekly words", weeklyText({ seconds: 160 * 60, daysMet: 6, topReciter: "Maher Al Meaqli" }), {
  title: "Your week",
  body: "2 h 40 min · 6 of 7 days · Maher Al Meaqli most",
});
expect("weekly with no reciter", weeklyText({ seconds: 600, daysMet: 1, topReciter: null }).body, "10 min · 1 of 7 days");

if (failures) {
  console.error(`\n${failures} push check(s) failed`);
  process.exit(1);
}
console.log("\nall push checks passed");
