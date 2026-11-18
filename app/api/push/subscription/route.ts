import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { prisma } from "@/lib/prisma";
import { REMIND_AT_CHOICES, vapidPublicKey } from "@/lib/push";
import { dateKeyIn } from "@/lib/time-zone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The daily reminder for this phone (lib/push.ts). GET hands the phone the
 * public key to subscribe with — served rather than built in, since the image
 * is built where the keys aren't — and this phone's current choice; POST
 * turns it on or changes the time; DELETE turns it off. Everyone's own: a
 * tester's reminder is about a tester's streak.
 */
export async function GET(req: Request) {
  const { accountId } = await requestAccount(req);
  const endpoint = new URL(req.url).searchParams.get("endpoint");
  const sub = endpoint
    ? await prisma.pushSubscription.findFirst({ where: { endpoint, accountId }, select: { remindAt: true } })
    : null;
  return NextResponse.json({ publicKey: vapidPublicKey(), remindAt: sub?.remindAt ?? null });
}

type Body = {
  subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  remindAt?: number;
  timeZone?: string;
};

export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  const body = (await req.json().catch(() => ({}))) as Body;
  const endpoint = body.subscription?.endpoint;
  const p256dh = body.subscription?.keys?.p256dh;
  const auth = body.subscription?.keys?.auth;
  const remindAt = body.remindAt;
  const timeZone = body.timeZone;

  if (!endpoint || !/^https:\/\//.test(endpoint) || !p256dh || !auth) {
    return NextResponse.json({ error: "Not a push subscription" }, { status: 400 });
  }
  if (!(REMIND_AT_CHOICES as readonly number[]).includes(remindAt as number)) {
    return NextResponse.json({ error: "Not an offered time" }, { status: 400 });
  }
  if (!timeZone || !dateKeyIn(timeZone)) {
    return NextResponse.json({ error: "Unknown time zone" }, { status: 400 });
  }

  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { accountId, endpoint, p256dh, auth, remindAt: remindAt as number, timeZone },
    // The phone's endpoint is the phone, so a sign-in as someone else moves
    // it to them rather than reminding the last person on this phone.
    update: { accountId, p256dh, auth, remindAt: remindAt as number, timeZone },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const { accountId } = await requestAccount(req);
  const { endpoint } = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint, accountId } });
  return NextResponse.json({ ok: true });
}
