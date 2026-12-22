/**
 * A circle finishing the Qur'an together: each juz taken by someone, all 30
 * on one screen (the owner's pick 2 of three, Dec 21 2026,
 * mockups/circle-quran).
 *
 * What the circle sees is who has a juz and that it is done. Not when, not
 * whether it was heard here or ticked by hand, and never how far along
 * someone is: that is JuzHeard, read only for the person it belongs to.
 *
 * **A holder is read against the circle's members every time**, rather than
 * tidied up as people go: there are six ways out (leaving, being removed,
 * the tutorial's reset, two account deletes, being switched off) and the
 * next one would be missed. So a juz not done whose holder has gone is open,
 * and a done one stays done with nobody's face on it.
 */
import { Prisma } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { circleDateOf, circleToday } from "@/lib/circle-day";
import { CircleError } from "@/lib/circle-error";
import { formatHeard, heardAll, isJuz, joinRanges, JUZ_COUNT, juzOfSurah, parseHeard, placesInJuz, type CircleQuran, type Range } from "@/lib/juz";
import { ramadanSince } from "@/lib/ramadan";

/**
 * The first day of the Ramadan going on, or null outside it, when there is no
 * tab and nothing here can be changed (lib/ramadan.ts). A juz taken before
 * that day was another year's and counts as open. `JUZ_SEASON` stands in for
 * the day off production, to work on it the rest of the year.
 */
function season(): string | null {
  if (process.env.NODE_ENV !== "production" && process.env.JUZ_SEASON) return process.env.JUZ_SEASON;
  return ramadanSince(circleToday());
}

type Db = Prisma.TransactionClient | typeof prisma;

/** All 30, for a caller who has already shown the viewer is a member. Null outside Ramadan. */
export async function circleQuran(circleId: string, db: Db = prisma): Promise<CircleQuran | null> {
  const since = season();
  if (!since) return null;
  const [taken, members] = await Promise.all([
    db.circleJuz.findMany({ where: { circleId }, select: { juz: true, accountId: true, takenAt: true, doneAt: true } }),
    db.circleMember.findMany({ where: { circleId, account: { disabledAt: null } }, select: { accountId: true } }),
  ]);
  const rows = taken.filter((r) => circleDateOf(r.takenAt) >= since);
  const here = new Set(members.map((m) => m.accountId));
  const byJuz = new Map(rows.map((r) => [r.juz, r]));
  const tiles = Array.from({ length: JUZ_COUNT }, (_, i) => {
    const row = byJuz.get(i + 1);
    const holder = row?.accountId && here.has(row.accountId) ? row.accountId : null;
    return { juz: i + 1, holder, done: !!row?.doneAt };
  });
  const last = Math.max(0, ...rows.map((r) => r.doneAt?.getTime() ?? 0));
  return { tiles, finished: tiles.every((t) => t.done) ? circleDateOf(new Date(last)) : null };
}

export type JuzAction = "take" | "give" | "done" | "undone" | "again";
export const JUZ_ACTIONS: JuzAction[] = ["take", "give", "done", "undone", "again"];

/** One tap on the Qur'an tab, by a member. Anyone else gets a wrong id's 404. */
export async function changeJuz(accountId: string, circleId: string, action: JuzAction, juz: unknown): Promise<CircleQuran | null> {
  if (action !== "again" && !isJuz(juz)) throw new CircleError("Pick a juz", 400);
  const n = juz as number;
  return prisma.$transaction(async (tx) => {
    // One change to a circle at a time, so two people tapping the same juz
    // can't both get it.
    await tx.$executeRaw`SELECT 1 FROM "Circle" WHERE id = ${circleId} FOR UPDATE`;
    const member = await tx.circleMember.findUnique({ where: { circleId_accountId: { circleId, accountId } }, select: { circleId: true } });
    if (!member) throw new CircleError("Circle not found", 404);
    const now = await circleQuran(circleId, tx);
    if (!now) throw new CircleError("Opens in Ramadan", 409);

    if (action === "again") {
      if (!now.finished) throw new CircleError("Not all 30 are done", 409);
      await tx.circleJuz.deleteMany({ where: { circleId } });
      return circleQuran(circleId, tx);
    }

    const tile = now.tiles[n - 1];
    const where = { circleId_juz: { circleId, juz: n } };
    if (action === "take") {
      if (tile.holder === accountId) return now;
      if (tile.holder || tile.done) throw new CircleError("Someone has that one", 409);
      const row = { accountId, takenAt: new Date(), doneAt: null };
      // Counted from here, unless they are part way through the same juz for
      // another of their circles: one listen does for both.
      if ((await openClaims(accountId, [n], tx)).length === 0) {
        await tx.juzHeard.upsert({ where: { accountId_juz: { accountId, juz: n } }, create: { accountId, juz: n }, update: { heard: "" } });
      }
      await tx.circleJuz.upsert({ where, create: { circleId, juz: n, ...row }, update: row });
    } else {
      if (tile.holder !== accountId) throw new CircleError("That one isn't yours", 409);
      if (action === "give") {
        if (tile.done) throw new CircleError("That one is done", 409);
        await tx.circleJuz.delete({ where });
      } else if (action === "done") {
        if (!tile.done) await tx.circleJuz.update({ where, data: { doneAt: new Date() } });
      } else {
        await tx.circleJuz.update({ where, data: { doneAt: null } });
        await tx.juzHeard.upsert({ where: { accountId_juz: { accountId, juz: n } }, create: { accountId, juz: n }, update: {} });
      }
      await forgetHeard(accountId, n, tx);
    }
    return circleQuran(circleId, tx);
  });
}

/** Their juz still to finish, in circles they are in now. */
async function openClaims(accountId: string, juz: number[], db: Db): Promise<{ circleId: string; juz: number }[]> {
  const since = season();
  if (!since) return [];
  const rows = await db.circleJuz.findMany({
    where: { accountId, doneAt: null, juz: { in: juz }, circle: { members: { some: { accountId } } } },
    select: { circleId: true, juz: true, takenAt: true },
  });
  return rows.filter((r) => circleDateOf(r.takenAt) >= since);
}

/** What was heard of a juz goes once nothing is left to finish with it. */
async function forgetHeard(accountId: string, juz: number, db: Db): Promise<void> {
  if ((await openClaims(accountId, [juz], db)).length > 0) return;
  await db.juzHeard.deleteMany({ where: { accountId, juz } });
}

/** Outside Ramadan nothing is being finished, so nothing heard is kept. Run with the daily tidying (lib/usage-store.ts). */
export async function forgetSeason(): Promise<void> {
  if (season()) return;
  await prisma.juzHeard.deleteMany({});
}

/** The same for someone who has just left a circle, or been removed from one. */
export async function forgetLeft(accountId: string): Promise<void> {
  const rows = await prisma.juzHeard.findMany({ where: { accountId }, select: { juz: true } });
  for (const { juz } of rows) await forgetHeard(accountId, juz, prisma);
}

/** Which of this surah's juz they have still to finish: the player's cue to keep count. */
export async function openJuzOf(accountId: string, surah: number): Promise<number[]> {
  const open = await openClaims(accountId, juzOfSurah(surah), prisma);
  return [...new Set(open.map((c) => c.juz))];
}

/** Adds ayat just heard whole, and ticks a juz off once every one of its ayat has been. */
export async function addHeard(accountId: string, surah: number, ayat: Range[]): Promise<{ done: number[] }> {
  const open = await openJuzOf(accountId, surah);
  const done: number[] = [];
  for (const juz of open) {
    const places = placesInJuz(juz, surah, ayat);
    if (places.length === 0) continue;
    await prisma.$transaction(async (tx) => {
      await tx.juzHeard.upsert({ where: { accountId_juz: { accountId, juz } }, create: { accountId, juz }, update: {} });
      const [row] = await tx.$queryRaw<{ heard: string }[]>`SELECT heard FROM "JuzHeard" WHERE "accountId" = ${accountId} AND juz = ${juz} FOR UPDATE`;
      const heard = joinRanges(parseHeard(row?.heard ?? ""), places);
      if (!heardAll(juz, heard)) {
        await tx.juzHeard.update({ where: { accountId_juz: { accountId, juz } }, data: { heard: formatHeard(heard) } });
        return;
      }
      const claims = await openClaims(accountId, [juz], tx);
      const ticked = await tx.circleJuz.updateMany({
        where: { accountId, juz, doneAt: null, circleId: { in: claims.map((c) => c.circleId) } },
        data: { doneAt: new Date() },
      });
      await tx.juzHeard.deleteMany({ where: { accountId, juz } });
      if (ticked.count > 0) done.push(juz);
    });
  }
  return { done };
}
