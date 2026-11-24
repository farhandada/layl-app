import "server-only";
import webpush from "web-push";
import { prisma } from "@/lib/prisma";
import { sunsetMinutes } from "@/lib/sunset";
import { clockIn, dateKeyIn } from "@/lib/time-zone";
import { getStreak } from "@/lib/listen-days";
import { getResumeFor } from "@/lib/queries";
import { getCirclesAhead } from "@/lib/circles";
import { minutesOf } from "@/lib/circle-sky";
import { addDays, met } from "@/lib/streak";
import {
  circleDue,
  circleText,
  followedDue,
  followedText,
  passedSince,
  weeklyDue,
  weeklyText,
  type NewFrom,
  kahfReminderDue,
  kahfReminderText,
  minutesSinceJumuahBegan,
  reminderDue,
  remindMinuteOn,
  reminderText,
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
 * Quiet by design: never twice a day, never once the goal is met, nothing
 * at all without the keys configured. On Fridays one more, for Al-Kahf, and
 * only if it hasn't been played that Jumu'ah (lib/push-rules.ts).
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

/** One pass over every phone that asked. Returns how many were sent. */
export async function sendDueReminders(now = new Date()): Promise<number> {
  if (!configure()) return 0;

  const subs = await prisma.pushSubscription.findMany({
    include: { account: { select: { disabledAt: true } } },
  });
  let sent = 0;
  for (const sub of subs) {
    if (sub.account.disabledAt) continue;
    const today = dateKeyIn(sub.timeZone, now);
    const minutesNow = minutesIn(sub.timeZone, now);
    const clock = clockIn(sub.timeZone, now);
    if (!today || minutesNow === null || !clock) continue;
    const at = { today, minutesNow, weekday: clock.weekday };
    // One kind failing (a bad row, a query) must not cost the others theirs.
    for (const kind of [kahfPass, streakPass, followedPass, circlesPass, weeklyPass]) {
      try {
        if (await kind(sub, at, now)) sent++;
      } catch (err) {
        console.error(`push: ${kind.name} for ${sub.id} failed`, err);
      }
    }
  }
  return sent;
}

type Sub = Awaited<ReturnType<typeof prisma.pushSubscription.findMany>>[number];
type At = { today: string; minutesNow: number; weekday: number };

async function kahfPass(sub: Sub, { today, minutesNow, weekday }: At, now: Date): Promise<boolean> {
  if (!sub.kahf || weekday !== 5 || sub.kahfSentOn === today) return false;
  const sunset = sunsetMinutes(sub.timeZone, today);
  const since = new Date(now.getTime() - minutesSinceJumuahBegan(minutesNow, sunset) * 60_000);
  const heard = await prisma.trackState.count({
    where: { accountId: sub.accountId, lastPlayedAt: { gte: since }, track: { surahNumber: 18 } },
  });
  if (!kahfReminderDue({ weekday, minutesNow, sunset, today, kahfSentOn: sub.kahfSentOn, heardKahf: heard > 0 })) {
    return false;
  }
  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { kahfSentOn: today } });
  return push(sub, { ...kahfReminderText(), url: "/surah/18", tag: "kahf" });
}

/** How far back a recitation still counts as one you're in the middle of. */
const RESUME_WITHIN_DAYS = 7;

async function streakPass(sub: Sub, { today, minutesNow }: At, now: Date): Promise<boolean> {
  if (sub.remindAt === null) return false;
  const remindAt = remindMinuteOn(sub.remindAt, sub.endpoint, today);
  if (sub.lastSentOn === today || minutesNow < remindAt) return false;

  const streak = await getStreak(sub.accountId, today);
  const goalMet = streak.todaySeconds >= streak.goalSeconds;
  if (!reminderDue({ minutesNow, remindAt, today, lastSentOn: sub.lastSentOn, goalMet })) return false;

  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { lastSentOn: today } });
  const resume = await getResumeFor(sub.accountId, new Date(now.getTime() - RESUME_WITHIN_DAYS * 86_400_000));
  const text = reminderText(streak.streakDays, Math.round(streak.goalSeconds / 60), resume);
  return push(sub, { ...text, url: "/", tag: "streak" });
}

/**
 * New from reciters you follow. Everything published since the last one
 * told goes in one notification, grouped by reciter; the watermark moves
 * only when it is sent, so what arrives at night is told in the morning.
 */
async function followedPass(sub: Sub, { today, minutesNow }: At, now: Date): Promise<boolean> {
  if (!sub.followed || sub.followedSentOn === today) return false;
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
  // One reciter: their page. Several: Home, whose Recently added has them all.
  const url = groups.size === 1 ? `/reciter/${tracks[0].reciterId}` : "/";
  return push(sub, { ...followedText([...groups.values()]), url, tag: "followed" });
}

type CircleAhead = { date: string; ahead: Record<string, string[]> };

/**
 * Circles: someone passed you today. Who was ahead is recorded every pass,
 * daytime or not, so a pass at 11 PM is not told at 9 the next morning as
 * news; and at most one a day, for the circle and the person furthest
 * ahead of those who just passed.
 */
async function circlesPass(sub: Sub, { today, minutesNow }: At): Promise<boolean> {
  if (!sub.circles) return false;
  const circles = await getCirclesAhead(sub.accountId, today);
  const before = (sub.circleAhead as CircleAhead | null)?.date === today ? (sub.circleAhead as CircleAhead) : null;
  const record: CircleAhead = { date: today, ahead: {} };
  let best: { circle: string; circleId: string; who: string; seconds: number; mySeconds: number } | null = null;
  for (const c of circles) {
    const ids = c.ahead.map((a) => a.accountId);
    record.ahead[c.id] = ids;
    const passed = passedSince(before ? (before.ahead[c.id] ?? null) : null, ids);
    for (const a of c.ahead) {
      if (!passed.includes(a.accountId)) continue;
      if (!best || a.seconds > best.seconds) {
        best = { circle: c.name, circleId: c.id, who: a.name, seconds: a.seconds, mySeconds: c.mySeconds };
      }
    }
  }
  const due = best !== null && circleDue({ minutesNow, today, circleSentOn: sub.circleSentOn, mySeconds: best.mySeconds });
  if (JSON.stringify(record) !== JSON.stringify(sub.circleAhead) || due) {
    await prisma.pushSubscription.update({
      where: { id: sub.id },
      data: { circleAhead: record, ...(due ? { circleSentOn: today } : {}) },
    });
  }
  if (!due || !best) return false;
  const text = circleText(best.circle, best.who, minutesOf(best.seconds), minutesOf(best.mySeconds));
  return push(sub, { ...text, url: `/circles/${best.circleId}`, tag: "circle" });
}

/** Sunday evening: the seven days ending today, this account's own. */
async function weeklyPass(sub: Sub, { today, minutesNow, weekday }: At): Promise<boolean> {
  if (!sub.weekly || !weeklyDue({ weekday, minutesNow, today, weeklySentOn: sub.weeklySentOn })) return false;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const [days, reciters] = await Promise.all([
    prisma.listenDay.findMany({
      where: { accountId: sub.accountId, date: { in: dates } },
      select: { secondsListened: true, goalSeconds: true },
    }),
    prisma.reciterListenDay.groupBy({
      by: ["reciterId"],
      where: { accountId: sub.accountId, date: { in: dates } },
      _sum: { secondsListened: true },
      orderBy: { _sum: { secondsListened: "desc" } },
      take: 1,
    }),
  ]);
  await prisma.pushSubscription.update({ where: { id: sub.id }, data: { weeklySentOn: today } });
  const seconds = days.reduce((n, d) => n + d.secondsListened, 0);
  // A week with nothing in it gets no summary: "0 min · 0 of 7 days" is a
  // scolding, and the streak reminder already asks.
  if (seconds < 60) return false;
  const top = reciters[0]
    ? await prisma.reciter.findUnique({ where: { id: reciters[0].reciterId }, select: { name: true } })
    : null;
  const daysMet = days.filter((d) => met({ date: "", ...d })).length;
  return push(sub, { ...weeklyText({ seconds, daysMet, topReciter: top?.name ?? null }), url: "/account", tag: "weekly" });
}

/**
 * One notification to one phone. Marked as sent by the caller first: a send
 * that hangs or throws must not become a reminder every five minutes. A
 * phone that's gone (the app removed, permission withdrawn) is forgotten.
 */
async function push(
  sub: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url: string; tag: string },
): Promise<boolean> {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60 },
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
