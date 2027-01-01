/**
 * lib/push-schedule.ts: the notification pass now wakes the database only at
 * a moment on someone's clock, instead of every five minutes. This holds it
 * to the old pass. A week is run minute by minute for phones in several
 * zones, with everything in the database standing still (nothing sent yet,
 * the goal unmet, Al-Kahf unheard), so the only thing that can make a kind
 * due is the clock. For every kind, day and phone, the old pass (every five
 * minutes) and the new one (a minute tick, run only at a moment) must send
 * on the same days, and the new one no later, with "new from" allowed up to
 * an hour: its moments are hourly, since new recitations are written by the
 * import worker and never pass through the server to say so.
 *
 * With `phoneMoments` or `reminderMoments` emptied of any one kind this fails, which is the bar.
 */
import { momentBetween, type ScheduleSub } from "../lib/push-schedule";
import {
  followedDue,
  kahfReminderDue,
  RANDOM_REMIND_AT,
  reminderDue,
  restoreDue,
  remindMinuteOn,
  weeklyDue,
} from "../lib/push-rules";
import { sunsetMinutes } from "../lib/sunset";
import { chooseZone, zoneAt } from "../lib/day-zone";
import { clockIn, dateKeyIn } from "../lib/time-zone";

let failures = 0;
function fail(msg: string) {
  failures++;
  if (failures <= 20) console.log(`  ✗ ${msg}`);
}

const ZONES = ["America/Chicago", "America/Los_Angeles", "Asia/Karachi", "Europe/London", "Asia/Kathmandu", "Pacific/Chatham"];
const REMIND = [0, 1, 21 * 60, 21 * 60 + 7, 23 * 60 + 59, 12 * 60 + 30, RANDOM_REMIND_AT];

const subs: ScheduleSub[] = [];
for (const [i, timeZone] of ZONES.entries()) {
  for (const [j, remindAt] of REMIND.entries()) {
    subs.push({
      timeZone,
      endpoint: `https://push.example.test/${i}-${j}`,
      remindAt,
      kahf: true,
      weekly: true,
      followed: true,
      disabled: false,
    });
  }
}
// Phones away from home: the streak's reminder on Chicago's clock, or on one
// that takes over midweek; every other kind still on the phone's own.
for (const [k, remindAt] of REMIND.entries()) {
  const away = { timeZone: "Europe/London", remindAt, kahf: true, weekly: true, followed: true, disabled: false };
  subs.push({ ...away, endpoint: `https://push.example.test/home-${k}`, day: { zone: "America/Chicago", city: "Chicago", next: null, nextAt: null } });
  subs.push({ ...away, endpoint: `https://push.example.test/moves-${k}`, day: chooseZone({ zone: "Asia/Karachi", city: null, next: null, nextAt: null }, "America/Chicago", null, new Date(Date.UTC(2026, 11, 2, 9))) });
}

// The streak's own two and nothing else: no hourly moment stands in for 9 AM's.
for (const timeZone of ZONES) {
  subs.push({ timeZone, endpoint: `https://push.example.test/plain-${timeZone}`, remindAt: 21 * 60, kahf: false, weekly: false, followed: false, disabled: false });
}

// When a recitation was published, for "new from": one at 03:10 UTC on the
// first day (overnight for the Americas), one mid-afternoon in Chicago.
const START = Date.UTC(2026, 10, 30, 0, 0); // Monday Nov 30
const PUBLISHED = [START + (3 * 60 + 10) * 60_000, START + 2 * 86_400_000 + (20 * 60 + 41) * 60_000];
const MINUTES = 8 * 24 * 60;

type Kind = "streak" | "kahf" | "weekly" | "followed" | "restore";
const KINDS: Kind[] = ["streak", "kahf", "weekly", "followed", "restore"];

function dueAt(sub: ScheduleSub, kind: Kind, t: number): string | null {
  const now = new Date(t);
  const zone = kind === "streak" && sub.day ? zoneAt(sub.day, now)! : sub.timeZone;
  const today = dateKeyIn(zone, now)!;
  const clock = clockIn(zone, now)!;
  const m = clock.minutes;
  switch (kind) {
    case "streak":
      return reminderDue({ minutesNow: m, remindAt: remindMinuteOn(sub.remindAt!, sub.endpoint, today), today, lastSentOn: null, goalMet: false })
        ? today
        : null;
    case "kahf":
      return kahfReminderDue({ weekday: clock.weekday, minutesNow: m, sunset: sunsetMinutes(sub.timeZone, today), today, kahfSentOn: null, heardKahf: false })
        ? today
        : null;
    case "weekly":
      return weeklyDue({ weekday: clock.weekday, minutesNow: m, today, weeklySentOn: null }) ? today : null;
    case "restore":
      return restoreDue({ minutesNow: m, today, restoreSentOn: null, offered: true }) ? today : null;
    case "followed": {
      const newest = PUBLISHED.filter((p) => p <= t).at(-1);
      if (newest === undefined) return null;
      return followedDue({ minutesNow: m, today, followedSentOn: null, newestMinutesAgo: (t - newest) / 60_000 }) ? `${today}@${newest}` : null;
    }
  }
}

/** First send per (sub, kind, day) for a pass that runs whenever `runs(t)` says. */
function sends(runs: (t: number, prev: number) => boolean) {
  const out = new Map<string, number>();
  let prev = START - 60_000;
  let passes = 0;
  for (let i = 0; i < MINUTES; i++) {
    const t = START + i * 60_000;
    if (runs(t, prev)) {
      passes++;
      for (const [si, sub] of subs.entries()) {
        for (const kind of KINDS) {
          const day = dueAt(sub, kind, t);
          if (day === null) continue;
          const key = `${si}|${kind}|${day}`;
          if (!out.has(key)) out.set(key, t);
        }
      }
    }
    prev = t;
  }
  return { out, passes };
}

const old = sends((t) => ((t - START) / 60_000) % 5 === 0);
const neu = sends((t, prev) => momentBetween(subs, new Date(prev), new Date(t)));

let checked = 0;
let worstFollowed = 0;
for (const [key, tOld] of old.out) {
  checked++;
  const tNew = neu.out.get(key);
  if (tNew === undefined) {
    fail(`${key}: old pass sent at ${new Date(tOld).toISOString()}, new never did`);
    continue;
  }
  const late = (tNew - tOld) / 60_000;
  if (key.includes("|followed|")) {
    worstFollowed = Math.max(worstFollowed, late);
    if (late > 60) fail(`${key}: "new from" ${late} min later than before`);
  } else if (late > 0) {
    fail(`${key}: ${late} min later than before`);
  }
}
// The one place the new pass may send where the old didn't: a reminder set
// to a minute after the old pass's last tick of the day (23:59 on a
// five-minute grid), which the old pass could never reach before midnight.
for (const [key, t] of neu.out) {
  if (old.out.has(key)) continue;
  const sub = subs[Number(key.split("|")[0])];
  const late = key.includes("|streak|") && clockIn(sub.day ? zoneAt(sub.day, new Date(t))! : sub.timeZone, new Date(t))!.minutes > 23 * 60 + 55;
  if (!late) fail(`${key}: new pass sent where the old one didn't`);
}

// The old pass in a 24-hour day: 288 database wakes. The new one's passes
// with no one using the app, every one of these 42 phones following someone.
const perDay = neu.passes / 8;
console.log(`  ${checked} sends compared over 8 days, ${subs.length} phones in ${ZONES.length} zones`);
console.log(`  passes a day: old ${old.passes / 8}, new ${perDay.toFixed(1)} (all phones together, app idle)`);
console.log(`  "new from" at most ${worstFollowed} min later than before; every other kind no later`);

// One phone, reminder only: the realistic case wakes twice a day, at its
// reminder and at 9 AM for a streak that can be restored.
const one: ScheduleSub[] = [{ ...subs[2], kahf: false, weekly: false, followed: false }];
let wakes = 0;
for (let i = 1; i < 24 * 60; i++) if (momentBetween(one, new Date(START + (i - 1) * 60_000), new Date(START + i * 60_000))) wakes++;
if (wakes !== 2) fail(`a phone with only a reminder woke the database ${wakes} times in a day, want 2`);

const disabled: ScheduleSub[] = [{ ...subs[2], disabled: true }];
for (let i = 1; i < 24 * 60; i++) {
  if (momentBetween(disabled, new Date(START + (i - 1) * 60_000), new Date(START + i * 60_000))) {
    fail("a switched-off tester's phone woke the database");
    break;
  }
}

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nok");
