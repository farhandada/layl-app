import "server-only";
import webpush from "web-push";
import { prisma } from "@/lib/prisma";
import { sunsetMinutes } from "@/lib/sunset";
import { clockIn, dateKeyIn } from "@/lib/time-zone";
import { getStreak } from "@/lib/listen-days";
import {
  kahfReminderDue,
  kahfReminderText,
  minutesSinceJumuahBegan,
  reminderDue,
  reminderText,
} from "@/lib/push-rules";

/**
 * The daily reminder: a push notification to a phone whose streak goal isn't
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

/** The reminder times Settings offers, as minutes after the phone's midnight. */
export const REMIND_AT_CHOICES = [20 * 60, 21 * 60, 22 * 60] as const;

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
    if (!today || minutesNow === null) continue;

    // Friday's Al-Kahf reminder first, on its own marker: it never uses up
    // the evening's streak reminder, and the streak never silences it.
    const clock = clockIn(sub.timeZone, now);
    if (clock && clock.weekday === 5 && sub.kahfSentOn !== today) {
      const sunset = sunsetMinutes(sub.timeZone, today);
      const since = new Date(now.getTime() - minutesSinceJumuahBegan(minutesNow, sunset) * 60_000);
      const heard = await prisma.trackState.count({
        where: { accountId: sub.accountId, lastPlayedAt: { gte: since }, track: { surahNumber: 18 } },
      });
      if (
        kahfReminderDue({ weekday: clock.weekday, minutesNow, sunset, today, kahfSentOn: sub.kahfSentOn, heardKahf: heard > 0 })
      ) {
        await prisma.pushSubscription.update({ where: { id: sub.id }, data: { kahfSentOn: today } });
        if (await push(sub, { ...kahfReminderText(), url: "/surah/18" })) sent++;
      }
    }

    if (sub.lastSentOn === today || minutesNow < sub.remindAt) continue;

    const streak = await getStreak(sub.accountId, today);
    const goalMet = streak.todaySeconds >= streak.goalSeconds;
    if (!reminderDue({ minutesNow, remindAt: sub.remindAt, today, lastSentOn: sub.lastSentOn, goalMet })) {
      continue;
    }

    // Marked first: a send that hangs or throws must not become a reminder
    // every five minutes for the rest of the evening.
    await prisma.pushSubscription.update({ where: { id: sub.id }, data: { lastSentOn: today } });
    const text = reminderText(streak.streakDays, Math.round(streak.goalSeconds / 60));
    if (await push(sub, { ...text, url: "/" })) sent++;
  }
  return sent;
}

/**
 * One notification to one phone. Marked as sent by the caller first: a send
 * that hangs or throws must not become a reminder every five minutes. A
 * phone that's gone (the app removed, permission withdrawn) is forgotten.
 */
async function push(
  sub: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url: string },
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
