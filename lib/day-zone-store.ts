import { prisma } from "@/lib/prisma";
import { zoneAt, type DayZone } from "@/lib/day-zone";
import { dateKeyIn } from "@/lib/time-zone";

/** The account's zone in the database; the rules are lib/day-zone.ts. */
export const DAY_ZONE_SELECT = { dayZone: true, dayZoneCity: true, nextDayZone: true, nextDayZoneAt: true } as const;

type Row = { dayZone: string | null; dayZoneCity: string | null; nextDayZone: string | null; nextDayZoneAt: Date | null };

export function dayZoneOf(row: Row): DayZone {
  return { zone: row.dayZone, city: row.dayZoneCity, next: row.nextDayZone, nextAt: row.nextDayZoneAt?.toISOString() ?? null };
}

export async function readDayZone(accountId: string): Promise<DayZone | null> {
  const row = await prisma.account.findUnique({ where: { id: accountId }, select: DAY_ZONE_SELECT });
  return row && dayZoneOf(row);
}

export async function writeDayZone(accountId: string, d: DayZone): Promise<void> {
  await prisma.account.update({
    where: { id: accountId },
    data: { dayZone: d.zone, dayZoneCity: d.city, nextDayZone: d.next, nextDayZoneAt: d.nextAt ? new Date(d.nextAt) : null },
    select: { id: true },
  });
}

/** The zone the account's day is counted in now, or null before any phone has said. */
export async function accountZone(accountId: string, now: Date = new Date()): Promise<string | null> {
  const d = await readDayZone(accountId);
  return d && zoneAt(d, now);
}

/**
 * Today for this account. The phone's own answer only where the account has
 * no zone yet: a page opened before a change goes on sending the date it knew.
 */
export async function accountToday<T extends string | undefined>(accountId: string, phoneDate: T): Promise<string | T> {
  return dateKeyIn((await accountZone(accountId)) ?? undefined) ?? phoneDate;
}
