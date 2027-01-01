import "server-only";
import webpush from "web-push";
import { prisma } from "@/lib/prisma";
import { sunsetMinutes } from "@/lib/sunset";
import { clockIn, dateKeyIn } from "@/lib/time-zone";
import { getStreak } from "@/lib/listen-days";
import { getCirclesListened } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";
import { addDays, met, type WinBack } from "@/lib/streak";
import { zoneAt } from "@/lib/day-zone";
import { DAY_ZONE_SELECT, dayZoneOf } from "@/lib/day-zone-store";
import type { ScheduleSub } from "@/lib/push-schedule";
import {
  daytimeTurnFree,
  type DaytimeKind,
  restoreDue,
  restoreText,
  circleDue,
  circleText,
  followedDue,
  followedText,
  weeklyDue,
  weeklyText,
  type NewFrom,
  kahfReminderDue,
  kahfReminderText,
  minutesSinceJumuahBegan,
  reminderDue,
  remindMinuteOn,
  reminderText,
  reminderTtlSeconds,
} from "@/lib/push-rules";

/**
 * Every notification Layl sends (Settings → Notifications, one switch a
 * kind; the rules are lib/push-rules.ts). It began as the daily reminder: a push notification to a phone whose streak goal isn't
 * met yet by the time it asked to be reminded. Asked for in Nov 2026.
 *
 * Free all the way down: Apple and Google run the push services, the keys
 * are ours (VAPID), and the sending happens in the app server already
 * running on the VM (instrumentation.ts), every few minutes, with no new
 * process to hold memory on the e2-micro. iOS delivers web push only to the
 * app added to the home screen, which is how this app is used.
 *
 * Quiet by design: the streak reminder never twice a day and never once the
 * goal is met, and of every other kind together one a day
 * (`daytimeTurnFree` in lib/push-rules.ts). Nothing at all without the keys
 * configured.
 */


function keys() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey };
}

export function vapidPublicKey(): string | null {
  return keys()?.publicKey ?? null;
}

let configured = false;
function configure(): boolean {
  const k = keys();
  if (!k) return false;
  if (!configured) {
    // A URL, not an email: the subject is how a push service reaches whoever
    // runs the sender, and the site's own address says that without putting
    // anyone's inbox in every request.
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://example.com", k.publicKey, k.privateKey);
    configured = true;
  }
  return true;
}

/** Minutes past midnight on the phone's clock, or null for a bad zone. */
function minutesIn(zone: string, now: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value);
    const m = Number(parts.find((p) => p.type === "minute")?.value);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  } catch {
    return null;
  }
}

/**
 * What the last pass saw, for lib/push-schedule.ts to plan the next one
 * from without asking the database. Null until a pass has run, after a
 * phone changed its notifications, or after a pass where something failed:
 * each means "run a pass", as every tick did before.
 */
type ScheduleState = { subs: ScheduleSub[] | null; changes: number };
const scheduleState = ((globalThis as unknown as { __laylPushSchedule?: ScheduleState }).__laylPushSchedule ??= {
  subs: null,
  changes: 0,
});

export function pushSchedule(): ScheduleSub[] | null {
  return scheduleState.subs;
}

/** A phone's notifications changed (app/api/push/subscription): plan from the database again. */
export function markPushScheduleStale(): void {
  scheduleState.subs = null;
  scheduleState.changes++;
}

/** One pass over every phone that asked. Returns how many were sent. */
export async function sendDueReminders(now = new Date()): Promise<number> {
  if (!configure()) return 0;

  const changesBefore = scheduleState.changes;
  const subs = await prisma.pushSubscription.findMany({
    include: { account: { select: { disabledAt: true, ...DAY_ZONE_SELECT } } },
  });
  const seen: ScheduleSub[] = subs.map((s) => ({
    timeZone: s.timeZone,
    day: dayZoneOf(s.account),
    endpoint: s.endpoint,
    remindAt: s.remindAt,
    kahf: s.kahf,
    weekly: s.weekly,
    followed: s.followed,
    disabled: s.account.disabledAt !== null,
  }));
  let failed = false;
  let sent = 0;
  for (const sub of subs) {
    if (sub.account.disabledAt) continue;
    const today = dateKeyIn(sub.timeZone, now);
    const minutesNow = minutesIn(sub.timeZone, now);
    const clock = clockIn(sub.timeZone, now);
    if (!today || minutesNow === null || !clock) continue;
    const at = { today, minutesNow, weekday: clock.weekday };
    // The streak's reminder goes by the zone the streak's day ends in
    // (lib/day-zone.ts); everything else is about where the phone is.
    const home = zoneAt(dayZoneOf(sub.account), now) ?? sub.timeZone;
    const homeClock = clockIn(home, now);
    const homeAt = homeClock ? { today: dateKeyIn(home, now)!, minutesNow: homeClock.minutes, weekday: homeClock.weekday } : at;
    let turn: Turn;
    try {
      turn = await turnFor(sub, at, now);
    } catch (err) {
      console.error(`push: turn for ${sub.id} failed`, err);
      failed = true;
      continue;
    }
    // One kind failing (a bad row, a query) must not cost the others theirs.
    // The order is who takes the day's one turn when several are due at
    // once: Al-Kahf, a streak to restore, a circle pass, new recitations, the week.
    for (const kind of [kahfPass, restorePass, streakPass, circlesPass, followedPass, weeklyPass]) {
      try {
        if (await kind(sub, kind === streakPass ? homeAt : at, now, turn, homeAt.today)) sent++;
      } catch (err) {
        console.error(`push: ${kind.name} for ${sub.id} failed`, err);
        failed = true;
      }
    }
  }
  // A failure is retried on the next tick, as it was when every tick ran.
  // A change made while this pass ran may not be in what it read.
  scheduleState.subs = failed || scheduleState.changes !== changesBefore ? null : seen;
  return sent;
}

type Sub = Awaited<ReturnType<typeof prisma.pushSubscription.findMany>>[number];
type At = { today: string; minutesNow: number; weekday: number };

/**
 * The day's one daytime turn on this phone, as it stands during a pass:
 * when each kind last went (kept current as this pass sends), and whether
 * the day is being held for Al-Kahf or the weekly summary.
 */
type Turn = {
  sentOn: Record<DaytimeKind, string | null>;
  kahfPending: boolean;
  weeklyPending: boolean;
  /** Friday's sunset on the phone's clock; 0 on any other day. */
  sunset: number;
};

const FRIDAY = 5;
const SUNDAY = 0;

async function turnFor(sub: Sub, { today, minutesNow, weekday }: At, now: Date): Promise<Turn> {
  const turn: Turn = {
    sentOn: { kahf: sub.kahfSentOn, followed: sub.followedSentOn, circles: sub.circleSentOn, weekly: sub.weeklySentOn, restore: sub.restoreSentOn },
    kahfPending: false,
    weeklyPending: sub.weekly && weekday === SUNDAY && sub.weeklySentOn !== today,
    sunset: 0,
  };
  if (!sub.kahf || weekday !== FRIDAY || sub.kahfSentOn === today) return turn;
  turn.sunset = sunsetMinutes(sub.timeZone, today);
  if (minutesNow >= turn.sunset) return turn;
  const since = new Date(now.getTime() - minutesSinceJumuahBegan(minutesNow, turn.sunset) * 60_000);
  const heard = await prisma.trackState.count({
    where: { accountId: sub.accountId, lastPlayedAt: { gte: since }, track: { surahNumber: 18 } },
  });
  turn.kahfPending = heard === 0;
  return turn;
}

const free = (kind: DaytimeKind, today: string, turn: Turn) =>
  daytimeTurnFree({ kind, today, sentOn: turn.sentOn, kahfPending: turn.kahfPending, weeklyPending: turn.weeklyPending });

async function kahfPass(sub: Sub, { today, minutesNow, weekday }: At, _now: Date, turn: Turn): Promise<boolean> {
  // Pending is "Friday before sunset, switched on, not sent, not heard".
  if (!turn.kahfPending || !free("kahf", today, turn)) return false;
  if (!kahfReminderDue({ weekday, minutesNow, sunset: turn.sunset, today, kahfSentOn: sub.kahfSentOn, heardKahf: false })) {
    return false;
  }
  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { kahfSentOn: today } });
  turn.sentOn.kahf = today;
  turn.kahfPending = false;
  return push(sub, { ...kahfReminderText(), url: "/surah/18", tag: "kahf" });
}

/**
 * The morning after a miss that can be won back (lib/streak.ts, WinBack).
 * When is the phone's morning; which day was missed is the streak's own
 * (`home`). Most mornings nothing was, which one row answers.
 */
async function restorePass(sub: Sub, { today, minutesNow }: At, _now: Date, turn: Turn, home: string): Promise<boolean> {
  const asks = { minutesNow, today, restoreSentOn: sub.restoreSentOn };
  if (sub.remindAt === null || !restoreDue({ ...asks, offered: true }) || !free("restore", today, turn)) return false;
  const date = addDays(home, -1);
  const yesterday = await prisma.listenDay.findUnique({ where: { accountId_date: { accountId: sub.accountId, date } } });
  if (met(yesterday ?? undefined) || yesterday?.forgiven) return false;

  const { winBack, todaySeconds } = await getStreak(sub.accountId, home);
  if (!winBack || !restoreDue({ ...asks, offered: !winBack.taken })) return false;
  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { restoreSentOn: today } });
  turn.sentOn.restore = today;
  return push(sub, { ...restoreWords(winBack, todaySeconds), url: "/#streak", tag: "streak" });
}

/** The minutes still to listen, counting what today already has. */
function restoreWords(winBack: WinBack, todaySeconds: number) {
  const toGo = Math.max(1, Math.ceil((winBack.targetSeconds - todaySeconds) / 60));
  return restoreText(winBack.days, toGo, todaySeconds >= 60);
}

async function streakPass(sub: Sub, { today, minutesNow }: At): Promise<boolean> {
  if (sub.remindAt === null) return false;
  const remindAt = remindMinuteOn(sub.remindAt, sub.endpoint, today);
  if (sub.lastSentOn === today || minutesNow < remindAt) return false;

  const streak = await getStreak(sub.accountId, today);
  const { winBack } = streak;
  // Restoring: the goal alone isn't what today is for.
  const goalMet = streak.todaySeconds >= (winBack?.taken ? winBack.targetSeconds : streak.goalSeconds);
  if (!reminderDue({ minutesNow, remindAt, today, lastSentOn: sub.lastSentOn, goalMet })) return false;

  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { lastSentOn: today } });
  const text = winBack
    ? restoreWords(winBack, streak.todaySeconds)
    : reminderText(streak.streakDays, Math.round(streak.goalSeconds / 60));
  // Home with the streak's own scene over it (components/streak-waiting.tsx).
  return push(sub, { ...text, url: "/#streak", tag: "streak" }, reminderTtlSeconds(minutesNow));
}

/**
 * New from reciters you follow. Everything published since the last one
 * told goes in one notification, grouped by reciter; the watermark moves
 * only when it is sent, so what arrives at night is told in the morning.
 */
async function followedPass(sub: Sub, { today, minutesNow }: At, now: Date, turn: Turn): Promise<boolean> {
  // A turn already spent leaves the watermark where it is, so what is new
  // today is told on the next free day.
  if (!sub.followed || sub.followedSentOn === today || !free("followed", today, turn)) return false;
  const follows = await prisma.reciterFollow.findMany({
    where: { accountId: sub.accountId },
    select: { reciterId: true },
  });
  if (follows.length === 0) return false;
  const tracks = await prisma.track.findMany({
    where: { reciterId: { in: follows.map((f) => f.reciterId) }, publishedAt: { gt: sub.followedSeenAt } },
    orderBy: { publishedAt: "asc" },
    take: 200,
    select: { title: true, surahName: true, publishedAt: true, reciterId: true, reciter: { select: { name: true } } },
  });
  if (tracks.length === 0) return false;
  const newest = tracks[tracks.length - 1].publishedAt!;
  const newestMinutesAgo = (now.getTime() - newest.getTime()) / 60_000;
  if (!followedDue({ minutesNow, today, followedSentOn: sub.followedSentOn, newestMinutesAgo })) return false;

  const groups = new Map<string, NewFrom>();
  for (const t of tracks) {
    const g = groups.get(t.reciter.name) ?? { reciter: t.reciter.name, titles: [] };
    g.titles.push(t.surahName ?? t.title);
    groups.set(t.reciter.name, g);
  }
  await prisma.pushSubscription.update({
    where: { id: sub.id },
    data: { followedSeenAt: newest, followedSentOn: today },
  });
  turn.sentOn.followed = today;
  // One reciter: their page. Several: Home, whose Recently added has them all.
  const url = groups.size === 1 ? `/reciter/${tracks[0].reciterId}` : "/";
  return push(sub, { ...followedText([...groups.values()]), url, tag: "followed" });
}

/**
 * Circles: others have listened today and you haven't (lib/push-rules.ts,
 * circleDue). One a day at most, for the circle where the most have. It
 * kept who was ahead of you at each pass (`circleAhead`) while it told of
 * being passed; nothing is kept now, and the column is no longer written.
 */
async function circlesPass(sub: Sub, { today, minutesNow }: At, now: Date, turn: Turn): Promise<boolean> {
  if (!sub.circles || sub.circleSentOn === today || !free("circles", today, turn)) return false;
  // Who has listened is asked on the circles' day (lib/circle-day.ts); when
  // to tell this phone stays on its own clock.
  const circles = await getCirclesListened(sub.accountId, circleToday(now));
  const best = circles
    .filter((c) =>
      circleDue({
        minutesNow,
        today,
        circleSentOn: sub.circleSentOn,
        mySeconds: c.mySeconds,
        listened: c.listened.length,
        others: c.members - 1,
      }),
    )
    .sort((a, b) => b.listened.length - a.listened.length)[0];
  if (!best) return false;
  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { circleSentOn: today } });
  turn.sentOn.circles = today;
  return push(sub, { ...circleText(best.name, best.listened, best.members), url: `/circles/${best.id}`, tag: "circle" });
}

/**
 * Sunday evening: the week that ended yesterday, Sunday to Saturday (the
 * owner, Dec 13 2026: a week ends on Saturday), this account's own.
 */
async function weeklyPass(sub: Sub, { today, minutesNow, weekday }: At, _now: Date, turn: Turn): Promise<boolean> {
  if (!sub.weekly || !weeklyDue({ weekday, minutesNow, today, weeklySentOn: sub.weeklySentOn })) return false;
  if (!free("weekly", today, turn)) return false;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(today, i - 7));
  const days = await prisma.listenDay.findMany({
    where: { accountId: sub.accountId, date: { in: dates } },
    select: { secondsListened: true, goalSeconds: true },
  });
  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { weeklySentOn: today } });
  turn.sentOn.weekly = today;
  turn.weeklyPending = false;
  const seconds = days.reduce((n, d) => n + d.secondsListened, 0);
  // A week with nothing in it gets no summary: "0 min · 0 of 7 days" is a
  // scolding, and the streak reminder already asks.
  if (seconds < 60) return false;
  const daysMet = days.filter((d) => met({ date: "", ...d })).length;
  return push(sub, { ...weeklyText({ seconds, daysMet }), url: "/account", tag: "weekly" });
}

/**
 * One notification to one phone. Marked as sent by the caller first: a send
 * that hangs or throws must not become a reminder every five minutes. A
 * phone that's gone (the app removed, permission withdrawn) is forgotten.
 */
async function push(
  sub: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url: string; tag: string },
  ttlSeconds = 60 * 60,
): Promise<boolean> {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: ttlSeconds },
    );
    return true;
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
    } else {
      console.error(`push: notification to ${sub.id} failed`, status ?? err);
    }
    return false;
  }
}

/**
 * Tells one account that links it sent are now in the library
 * (lib/link-requests.ts), on every phone it switched notifications on for.
 *
 * Not one of the passes above: it answers something this person asked for,
 * at the moment the owner publishes it, so it is sent from that request
 * rather than found on a timer, and it reads no schedule.
 *
 * Every time, at any hour (the owner, Dec 8 2026: "whenever someone's upload
 * is in the app and ready to play fully, all good, they get a noti"). It was
 * first held to the daytime window and one a day per account, which left a
 * link published in the evening with no notification at all.
 */
export async function pushLinksAdded(
  accountId: string,
  payload: { title: string; body: string },
): Promise<number> {
  return pushAnswer(accountId, { ...payload, url: "/library/contributions", tag: "added" });
}

/**
 * The owner marked a note this account sent done (Settings → Feedback): the
 * same kind of answer as a link added, so the same rule, any hour and with
 * no switch of its own (the owner's pick 6 of mockups/feedback-flow, Dec 15
 * 2026). Opens Your feedback.
 */
export async function pushFeedbackDone(
  accountId: string,
  payload: { title: string; body: string },
): Promise<number> {
  return pushAnswer(accountId, { ...payload, url: "/account/feedback", tag: "feedback" });
}

/** One account's phones, told about something it asked for. */
async function pushAnswer(
  accountId: string,
  payload: { title: string; body: string; url: string; tag: string },
): Promise<number> {
  if (!configure()) return 0;
  const subs = await prisma.pushSubscription.findMany({
    where: { accountId, account: { disabledAt: null } },
  });
  let sent = 0;
  for (const sub of subs) {
    if (await push(sub, payload)) sent++;
  }
  return sent;
}
