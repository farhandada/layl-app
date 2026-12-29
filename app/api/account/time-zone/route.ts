import { NextResponse } from "next/server";
import { requestAccount } from "@/lib/account";
import { cityOf, cityZone } from "@/lib/cities";
import { chooseZone, onOpen, settledZone, type DayZone } from "@/lib/day-zone";
import { readDayZone, writeDayZone } from "@/lib/day-zone-store";
import { markPushScheduleStale } from "@/lib/push";
import { dateKeyIn } from "@/lib/time-zone";

export const runtime = "nodejs";

const isZone = (v: unknown): v is string => typeof v === "string" && v.length <= 64 && dateKeyIn(v) !== null;

/**
 * The caller's own zone (lib/day-zone.ts), only ever their account's.
 *
 * `{ phone, settled }` is a phone opening: it answers the zone and whether
 * to ask about a trip. `{ choose: { city } }` picks a city Layl lists, and
 * `{ choose: { phone } }` is Automatic, and `{ choose: { keep: true } }` holds
 * the zone there was before a trip. A change starts tomorrow.
 */
export async function POST(req: Request) {
  const { accountId } = await requestAccount(req);
  const body = (await req.json().catch(() => null)) as {
    phone?: unknown;
    settled?: unknown;
    choose?: { city?: unknown; phone?: unknown; keep?: unknown };
  } | null;
  const before = await readDayZone(accountId);
  if (!before) return NextResponse.json({ error: "Sign in" }, { status: 401 });

  const choice = body?.choose;
  let answer: { zone: DayZone; ask: boolean } | null = null;
  if (choice) {
    const home = choice.keep === true ? settledZone(before) : null;
    const city = home ? (before.city ?? cityOf(home)) : typeof choice.city === "string" ? choice.city : null;
    const zone = home ?? (city ? cityZone(city) : isZone(choice.phone) ? choice.phone : null);
    if (zone) answer = { zone: chooseZone(before, zone, city), ask: false };
  } else if (isZone(body?.phone)) {
    answer = onOpen(before, body.phone, isZone(body.settled) ? body.settled : null);
  }
  if (!answer) return NextResponse.json({ error: "Unknown time zone" }, { status: 400 });
  const { zone, ask } = answer;
  if (JSON.stringify(zone) !== JSON.stringify(before)) {
    await writeDayZone(accountId, zone);
    // The reminder goes by this zone, and its next moment has moved.
    markPushScheduleStale();
  }
  return NextResponse.json({ zone, ask });
}
