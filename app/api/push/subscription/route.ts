import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";
import { vapidPublicKey } from "@/lib/push";
import { isRemindAt, NOTIFY_KINDS, reminderText, type NotifyKind } from "@/lib/push-rules";
import { getStreak } from "@/lib/listen-days";
import { getResumeFor } from "@/lib/queries";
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
  const today = dateKeyIn(params.get("tz") ?? "") ?? null;
  let preview: { title: string; body: string } | null = null;
  if (today) {
    const [streak, resume] = await Promise.all([
      getStreak(accountId, today),
      getResumeFor(accountId, new Date(Date.now() - 7 * 86_400_000)),
    ]);
    preview = reminderText(streak.streakDays, Math.round(streak.goalSeconds / 60), resume);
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
} & Partial<Record<NotifyKind, unknown>>;

export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  const body = (await req.json().catch(() => ({}))) as Body;
  const endpoint = body.subscription?.endpoint;
  const p256dh = body.subscription?.keys?.p256dh;
  const auth = body.subscription?.keys?.auth;
  const timeZone = body.timeZone;

  if (!endpoint || !/^https:\/\//.test(endpoint) || !p256dh || !auth) {
    return NextResponse.json({ error: "Not a push subscription" }, { status: 400 });
  }
  if (body.remindAt !== undefined && body.remindAt !== null && !isRemindAt(body.remindAt)) {
    return NextResponse.json({ error: "Not a time of day" }, { status: 400 });
  }
  if (!timeZone || !dateKeyIn(timeZone)) {
    return NextResponse.json({ error: "Unknown time zone" }, { status: 400 });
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
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
    return NextResponse.json({ ok: true, subscribed: false, ...next });
  }

  // Turned on now: what was published before isn't news to announce.
  const followedFresh = next.followed && !mine?.followed ? { followedSeenAt: new Date() } : {};
  const data = { accountId, p256dh, auth, timeZone, ...next, ...followedFresh };
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { endpoint, ...data },
    update: mine ? data : { ...data, lastSentOn: null, kahfSentOn: null, followedSentOn: null, circleSentOn: null, circleAhead: Prisma.DbNull, weeklySentOn: null },
  });
  return NextResponse.json({ ok: true, subscribed: true, ...next });
}
export async function DELETE(req: Request) {
  const { accountId } = await requestAccount(req);
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint, accountId } });
  return NextResponse.json({ ok: true });
}
