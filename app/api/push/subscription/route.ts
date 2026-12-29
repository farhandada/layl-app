import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";
import { markPushScheduleStale, vapidPublicKey } from "@/lib/push";
import { isRemindAt, NOTIFY_KINDS, reminderText, type NotifyKind } from "@/lib/push-rules";
import { accountToday } from "@/lib/day-zone-store";
import { getStreak } from "@/lib/listen-days";
import { Prisma } from "@/app/generated/prisma/client";
import { dateKeyIn } from "@/lib/time-zone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * This phone's notifications (lib/push.ts). GET hands the phone the public
 * key to subscribe with — served rather than built in, since the image is
 * built where the keys aren't — this phone's switches, and what tonight's
 * streak reminder would say; POST changes any of them, subscribing the
 * phone if it wasn't; DELETE turns everything off. Everyone's own: a
 * tester's reminder is about a tester's streak.
 *
 * A subscription is "this phone takes notifications". The streak reminder
 * is its time (null when off) and every other kind a switch, so a POST that
 * leaves nothing on removes the row rather than keeping a phone subscribed
 * to nothing.
 */
export async function GET(req: Request) {
  const { accountId } = await requestAccount(req);
  const params = new URL(req.url).searchParams;
  const endpoint = params.get("endpoint");
  const sub = endpoint
    ? await prisma.pushSubscription.findFirst({
        where: { endpoint, accountId },
        select: { remindAt: true, kahf: true, followed: true, circles: true, weekly: true },
      })
    : null;
  const today = await accountToday(accountId, dateKeyIn(params.get("tz") ?? "") ?? undefined);
  let preview: { title: string; body: string } | null = null;
  if (today) {
    const streak = await getStreak(accountId, today);
    preview = reminderText(streak.streakDays, Math.round(streak.goalSeconds / 60));
  }
  return NextResponse.json({
    publicKey: vapidPublicKey(),
    subscribed: sub !== null,
    remindAt: sub?.remindAt ?? null,
    // What a phone not yet subscribed would get: the owner's defaults.
    kahf: sub?.kahf ?? true,
    followed: sub?.followed ?? true,
    circles: sub?.circles ?? false,
    weekly: sub?.weekly ?? false,
    preview,
  });
}

type Body = {
  subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  remindAt?: number | null;
  timeZone?: string;
  /** The phone moved zones (components/time-zone-cookie.tsx): nothing else changes. */
  zoneOnly?: boolean;
} & Partial<Record<NotifyKind, unknown>>;

/**
 * The push services a phone's browser actually subscribes with. The endpoint
 * is where lib/push.ts POSTs every notification, so taking any https address
 * let a tester point the server's sends at a host of their choosing, and
 * register as many as they liked for every pass to work through (Nov 29 2026
 * audit). Apple's for iPhone, FCM for Android Chrome, Mozilla's and Windows'
 * for the rest. (scripts/test-push-send.ts writes its stand-in's row
 * directly, so it never comes through here.)
 */
const PUSH_HOSTS = /^(?:[a-z0-9-]+\.)*(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/i;
// A phone each, and some to spare for re-subscribing; a person with more is
// not a person.
const MAX_SUBSCRIPTIONS_PER_ACCOUNT = 10;

function isPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === "https:" && PUSH_HOSTS.test(url.hostname);
}

export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  const body = (await req.json().catch(() => ({}))) as Body;
  const endpoint = body.subscription?.endpoint;
  const p256dh = body.subscription?.keys?.p256dh;
  const auth = body.subscription?.keys?.auth;
  const timeZone = body.timeZone;

  if (!endpoint || !isPushEndpoint(endpoint) || !p256dh || !auth) {
    return NextResponse.json({ error: "Not a push subscription" }, { status: 400 });
  }
  if (body.remindAt !== undefined && body.remindAt !== null && !isRemindAt(body.remindAt)) {
    return NextResponse.json({ error: "Not a time of day" }, { status: 400 });
  }
  if (!timeZone || !dateKeyIn(timeZone)) {
    return NextResponse.json({ error: "Unknown time zone" }, { status: 400 });
  }
  // Sent unasked when a phone finds itself in a new zone, so it may only
  // move the zone of a subscription this account already has: never make
  // one, and never take a phone over for whoever is signed in on it now.
  if (body.zoneOnly) {
    const moved = await prisma.pushSubscription.updateMany({
      where: { endpoint, accountId, NOT: { timeZone } },
      data: { timeZone },
    });
    if (moved.count) markPushScheduleStale();
    return NextResponse.json({ ok: true });
  }
  const switches: Partial<Record<NotifyKind, boolean>> = {};
  for (const kind of NOTIFY_KINDS) {
    const v = body[kind];
    if (v === undefined) continue;
    if (typeof v !== "boolean") return NextResponse.json({ error: `Not a switch: ${kind}` }, { status: 400 });
    switches[kind] = v;
  }

  const existing = await prisma.pushSubscription.findUnique({
    where: { endpoint },
    select: { accountId: true, remindAt: true, kahf: true, followed: true, circles: true, weekly: true },
  });
  // The phone's endpoint is the phone, so a sign-in as someone else takes
  // it over with the defaults rather than with the last person's choices.
  const mine = existing?.accountId === accountId ? existing : null;
  const next = {
    remindAt: body.remindAt !== undefined ? body.remindAt : (mine?.remindAt ?? null),
    kahf: switches.kahf ?? mine?.kahf ?? true,
    followed: switches.followed ?? mine?.followed ?? true,
    circles: switches.circles ?? mine?.circles ?? false,
    weekly: switches.weekly ?? mine?.weekly ?? false,
  };

  if (next.remindAt === null && !next.kahf && !next.followed && !next.circles && !next.weekly) {
    await prisma.pushSubscription.deleteMany({ where: { endpoint, accountId } });
    return NextResponse.json({ ok: true, subscribed: false, ...next });
  }
  if (!mine && (await prisma.pushSubscription.count({ where: { accountId } })) >= MAX_SUBSCRIPTIONS_PER_ACCOUNT) {
    return NextResponse.json({ error: "Too many phones" }, { status: 429 });
  }

  // Turned on now: what was published before isn't news to announce.
  const followedFresh = next.followed && !mine?.followed ? { followedSeenAt: new Date() } : {};
  const data = { accountId, p256dh, auth, timeZone, ...next, ...followedFresh };
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { endpoint, ...data },
    update: mine ? data : { ...data, lastSentOn: null, kahfSentOn: null, followedSentOn: null, circleSentOn: null, circleAhead: Prisma.DbNull, weeklySentOn: null },
  });
  // A new time or switch the notification pass hasn't seen yet.
  markPushScheduleStale();
  return NextResponse.json({ ok: true, subscribed: true, ...next });
}
export async function DELETE(req: Request) {
  const { accountId } = await requestAccount(req);
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint, accountId } });
  return NextResponse.json({ ok: true });
}
