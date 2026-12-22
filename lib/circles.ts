/**
 * Circles: private groups that see each other's listening for today.
 *
 * One of two places a person's listening is read for someone else to see
 * (the other is a friend's profile, lib/friends.ts, since Dec 21 2026), and
 * here it is only ever read for a viewer who is a member of the same circle — every
 * read below goes through `membership()` or starts from the viewer's own
 * CircleMember rows. `pnpm test:listening-private` names this file and why.
 * What is shown is a name, a picture, today's minutes and this week's
 * (Sunday to today, the owner's ask, Dec 4 2026: a day missed can be made
 * up over the week), and this week's minutes a day at a time (Day by day,
 * the owner's pick Dec 10 2026), and since Dec 11 2026 the weeks before
 * it back to the circle's first day (`getCircleDays`, the owner's ask), each
 * member's only from the day they joined. No time of day, no recitations,
 * no streak: a member's streak is on their profile, which the board's rows
 * open, under that file's rules and not these.
 *
 * **Today is the circles' day, Central time, for every viewer** (the owner's
 * pick, Dec 13 2026; lib/circle-day.ts says why). Callers pass
 * `circleToday()`, and every day read here is a `CircleListenDay`: the same
 * seconds as a person's ListenDay, counted under Central's date as they
 * were reported. Until then the board read each member's phone-dated row
 * for the viewer's own date, which put a member abroad on the wrong day.
 */
import { prisma } from "@/lib/prisma";
import { newInviteCode, normalizeInviteCode } from "@/lib/invite-code";
import { identityFor, parseAvatar } from "@/lib/account-identity";
import { getGoalSeconds } from "@/lib/listen-days";
import {
  MAX_CIRCLES,
  MAX_MEMBERS,
  MAX_NAME_LENGTH,
  minutesOf,
  rankStandings,
  weekStandings,
  weekDayKeys,
  weekStartKey,
  type Ranked,
  type Standing,
} from "@/lib/circle-sky";
import type { Role } from "@/lib/auth";
import { circleDateOf } from "@/lib/circle-day";
import { CircleError } from "@/lib/circle-error";
import { circleQuran, forgetLeft } from "@/lib/circle-juz";
import type { CircleQuran } from "@/lib/juz";

const DAY_MS = 24 * 60 * 60 * 1000;

export { CircleError };

export function cleanCircleName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new CircleError("Give the circle a name", 400);
  if ([...name].length > MAX_NAME_LENGTH) throw new CircleError(`At most ${MAX_NAME_LENGTH} characters`, 400);
  return name;
}

export async function createCircle(accountId: string, rawName: unknown): Promise<{ id: string; code: string; name: string }> {
  const name = cleanCircleName(rawName);
  const count = await prisma.circleMember.count({ where: { accountId } });
  if (count >= MAX_CIRCLES) throw new CircleError(`You're in ${MAX_CIRCLES} circles already`, 409);
  // A clash in 31^8 is not going to happen twice running; once is retried.
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = newInviteCode();
    try {
      const circle = await prisma.circle.create({
        data: { name, code, createdById: accountId, members: { create: { accountId } } },
        select: { id: true, code: true, name: true },
      });
      return circle;
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err;
    }
  }
  throw new CircleError("Couldn't make the circle", 500);
}

/** What the invite page may show before joining: the name and who is in it. Never minutes. */
export async function circleInvite(rawCode: string): Promise<{ id: string; name: string; names: string[]; full: boolean } | null> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return null;
  const circle = await prisma.circle.findUnique({
    where: { code },
    select: {
      id: true,
      name: true,
      // Not someone switched off: the board doesn't show them, so their place
      // read as "This circle is full" over seven people (Dec 22 2026).
      members: { where: { account: { disabledAt: null } }, orderBy: { joinedAt: "asc" }, select: { account: { select: { name: true, role: true, avatar: true } } } },
    },
  });
  if (!circle) return null;
  const names = circle.members.map((m) => displayName(m.account));
  return { id: circle.id, name: circle.name, names, full: names.length >= MAX_MEMBERS };
}

export async function joinCircle(accountId: string, rawCode: unknown): Promise<{ id: string }> {
  const code = typeof rawCode === "string" ? normalizeInviteCode(rawCode) : null;
  if (!code) throw new CircleError("That invite isn't active", 404);
  // Under the same lock as a newcomer's join, so two people tapping the last
  // place in a circle can't both get it.
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('open-join'))`;
    const circle = await tx.circle.findUnique({ where: { code }, select: { id: true, _count: { select: { members: { where: { account: { disabledAt: null } } } } } } });
    if (!circle) throw new CircleError("That invite isn't active", 404);
    const already = await tx.circleMember.findUnique({
      where: { circleId_accountId: { circleId: circle.id, accountId } },
      select: { circleId: true },
    });
    if (already) return { id: circle.id };
    if (circle._count.members >= MAX_MEMBERS) throw new CircleError("This circle is full", 409);
    const mine = await tx.circleMember.count({ where: { accountId } });
    if (mine >= MAX_CIRCLES) throw new CircleError(`You're in ${MAX_CIRCLES} circles already`, 409);
    await tx.circleMember.create({ data: { circleId: circle.id, accountId } });
    return { id: circle.id };
  });
}

/**
 * Any member may rename it, as anyone in a group chat can: a circle has no
 * owner once it's made (the maker can leave and it carries on). A
 * non-member gets the same 404 as a wrong id, so learns nothing.
 */
export async function renameCircle(accountId: string, circleId: string, rawName: unknown): Promise<{ name: string }> {
  const name = cleanCircleName(rawName);
  if (!(await membership(accountId, circleId))) throw new CircleError("Circle not found", 404);
  await prisma.circle.update({ where: { id: circleId }, data: { name } });
  return { name };
}

/** Leaving is the only way out; the last one out takes the circle with them. */
export async function leaveCircle(accountId: string, circleId: string): Promise<void> {
  await prisma.circleMember.deleteMany({ where: { circleId, accountId } });
  await forgetLeft(accountId);
  const left = await prisma.circleMember.count({ where: { circleId } });
  if (left === 0) await prisma.circle.deleteMany({ where: { id: circleId } });
}

/**
 * Whoever started the circle may remove someone from it (the owner's pick,
 * Nov 29 2026), while they are in it themselves; once they leave, nobody
 * can. Not Layl's owner, who is a member like any other. The invite link is
 * swapped in the same step: the old one is what the person removed still
 * holds, and with it they would be back in a tap. Anyone else gets the 404
 * a wrong id gets.
 */
export async function removeMember(accountId: string, circleId: string, rawTarget: unknown): Promise<void> {
  const target = typeof rawTarget === "string" ? rawTarget : "";
  const circle = (await membership(accountId, circleId))
    ? await prisma.circle.findUnique({ where: { id: circleId }, select: { createdById: true } })
    : null;
  if (!circle) throw new CircleError("Circle not found", 404);
  if (circle.createdById !== accountId) throw new CircleError("Only whoever started the circle can remove someone", 403);
  if (!target || target === accountId) throw new CircleError("Pick someone else to remove", 400);
  const gone = await prisma.circleMember.deleteMany({ where: { circleId, accountId: target } });
  if (gone.count === 0) throw new CircleError("They're not in this circle", 404);
  await forgetLeft(target);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await prisma.circle.update({ where: { id: circleId }, data: { code: newInviteCode() } });
      return;
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err;
    }
  }
}

export type CircleBoard = {
  id: string;
  name: string;
  code: string;
  goalSeconds: number;
  /** The viewer started this circle and is still in it, so may remove a member. */
  canRemove: boolean;
  ranked: Ranked[];
  /** The same members on the week's minutes, Sunday to today. */
  weekRanked: Ranked[];
  /** The circles' today (Central), which Day by day's weeks are counted from. */
  today: string;
  /** Who has which juz, and which are done (lib/circle-juz.ts); null outside Ramadan. */
  quran: CircleQuran | null;
};

/** The board, or null for anyone who isn't a member: they learn nothing, not even that it exists. */
export async function getCircleBoard(accountId: string, circleId: string, today: string): Promise<CircleBoard | null> {
  if (!(await membership(accountId, circleId))) return null;
  const circle = await prisma.circle.findUnique({
    where: { id: circleId },
    select: { id: true, name: true, code: true, createdById: true },
  });
  if (!circle) return null;
  const [standings, goalSeconds, quran] = await Promise.all([
    standingsFor([circleId], today),
    getGoalSeconds(accountId),
    circleQuran(circleId),
  ]);
  return {
    id: circle.id,
    name: circle.name,
    code: circle.code,
    goalSeconds,
    canRemove: circle.createdById === accountId,
    ranked: rankStandings(standings.get(circleId) ?? [], accountId),
    weekRanked: rankStandings(weekStandings(standings.get(circleId) ?? []), accountId),
    today,
    quran,
  };
}

/**
 * The Day by day sheet's history: every member's minutes a day at a time,
 * from the circle's first day to today (the owner's pick 3, Dec 11 2026,
 * `mockups/circle-days-2`). Null for anyone not in it, as the board is.
 *
 * Only current members, and each only from the day they joined: what someone
 * listened to before they were in the circle was never shared with it. A day
 * before someone joined leaves them out of that day altogether, since a "–"
 * would say they didn't listen. Joining is a moment, read as the circles'
 * day it fell on (lib/circle-day.ts). This week's total on the board still counts the whole week.
 *
 * The circle's start is clamped here, never taken from the client. Rows are
 * at most MAX_MEMBERS (8; up to 12 in a circle from before Dec 11) members times the circle's age in days: one query.
 */
export type CircleDays = {
  /** The circle's first day, on the circles' dates. */
  start: string;
  today: string;
  members: { accountId: string; name: string; role: string; avatar: string | null; me: boolean; from: string }[];
  /** Days with listening, each on or after its member's `from`. */
  days: { accountId: string; date: string; seconds: number }[];
};

export async function getCircleDays(
  accountId: string,
  circleId: string,
  today: string,
): Promise<CircleDays | null> {
  if (!(await membership(accountId, circleId))) return null;
  const circle = await prisma.circle.findUnique({
    where: { id: circleId },
    select: {
      createdAt: true,
      members: {
        select: {
          joinedAt: true,
          account: { select: { id: true, name: true, role: true, avatar: true, disabledAt: true } },
        },
      },
    },
  });
  if (!circle) return null;
  const start = minKey(circleDateOf(circle.createdAt), today);
  const members = circle.members
    .filter((m) => !m.account.disabledAt)
    .map((m) => ({
      accountId: m.account.id,
      name: displayName(m.account),
      role: m.account.role,
      avatar: m.account.avatar,
      me: m.account.id === accountId,
      from: maxKey(circleDateOf(m.joinedAt), start),
    }));
  const rows = await prisma.circleListenDay.findMany({
    where: { accountId: { in: members.map((m) => m.accountId) }, date: { gte: start, lte: today }, secondsListened: { gt: 0 } },
    select: { accountId: true, date: true, secondsListened: true },
  });
  const from = new Map(members.map((m) => [m.accountId, m.from]));
  const days = rows
    .filter((r) => r.date >= (from.get(r.accountId) ?? today))
    .map((r) => ({ accountId: r.accountId, date: r.date, seconds: r.secondsListened }));
  return { start, today, members, days };
}

const minKey = (a: string, b: string) => (a < b ? a : b);
const maxKey = (a: string, b: string) => (a > b ? a : b);

export type CircleSummary = {
  id: string;
  name: string;
  rank: number;
  count: number;
  /** How many members have a minute or more today. */
  listened: number;
  /** The viewer has a minute or more today: Home counts who has until then (`circleRowLine`). */
  meListened: boolean;
  /** The top three, for the faces on Home's row. */
  top: Ranked[];
};

/** Every circle the viewer is in, with where they stand today: Home's rows. */
export async function getMyCircles(accountId: string, today: string): Promise<CircleSummary[]> {
  const mine = await prisma.circleMember.findMany({
    where: { accountId },
    orderBy: { joinedAt: "asc" },
    select: { circle: { select: { id: true, name: true } } },
  });
  if (mine.length === 0) return [];
  const ids = mine.map((m) => m.circle.id);
  const standings = await standingsFor(ids, today);
  const summaries = mine.map(({ circle }) => {
    const ranked = rankStandings(standings.get(circle.id) ?? [], accountId);
    return {
      id: circle.id,
      name: circle.name,
      rank: ranked.find((r) => r.me)?.rank ?? ranked.length,
      meListened: minutesOf(ranked.find((r) => r.me)?.seconds ?? 0) > 0,
      count: ranked.length,
      listened: ranked.filter((r) => minutesOf(r.seconds) > 0).length,
      top: ranked.slice(0, 3),
    };
  });
  // Home shows the first and folds the rest (components/circle-rows.tsx), so
  // the first is the circle where the most people have listened today. The
  // sort is stable: before anyone has, and between ties, it is the order
  // joined, so the row doesn't change hands for no reason.
  return summaries.sort((a, b) => b.listened - a.listened);
}

/**
 * For the Circles notification (lib/push.ts): in each of the viewer's own
 * circles, which other members have listened today. Starts from the
 * viewer's CircleMember rows like Home's, so it reads nothing a member
 * couldn't see on the board itself.
 */
export async function getCirclesListened(
  accountId: string,
  today: string,
): Promise<{ id: string; name: string; mySeconds: number; members: number; listened: string[] }[]> {
  const mine = await prisma.circleMember.findMany({
    where: { accountId },
    select: { circle: { select: { id: true, name: true } } },
  });
  if (mine.length === 0) return [];
  const standings = await standingsFor(
    mine.map((m) => m.circle.id),
    today,
  );
  return mine.map(({ circle }) => {
    const list = standings.get(circle.id) ?? [];
    return {
      id: circle.id,
      name: circle.name,
      mySeconds: list.find((s) => s.accountId === accountId)?.seconds ?? 0,
      members: list.length,
      // Most minutes first, so the one named alone is whoever listened most.
      listened: list
        .filter((s) => s.accountId !== accountId && minutesOf(s.seconds) > 0)
        .sort((a, b) => b.seconds - a.seconds)
        .map((s) => s.name),
    };
  });
}

async function membership(accountId: string, circleId: string): Promise<boolean> {
  const row = await prisma.circleMember.findUnique({
    where: { circleId_accountId: { circleId, accountId } },
    select: { circleId: true },
  });
  return row !== null;
}

/**
 * Today's and this week's minutes for every member of these circles. Only
 * ever called with circles the caller has already shown the viewer is in.
 * The week leaves as a total and as this week's days; nothing older.
 */
async function standingsFor(circleIds: string[], today: string): Promise<Map<string, Standing[]>> {
  const members = await prisma.circleMember.findMany({
    where: { circleId: { in: circleIds } },
    select: {
      circleId: true,
      joinedAt: true,
      circle: { select: { createdAt: true } },
      account: { select: { id: true, name: true, role: true, avatar: true, disabledAt: true, dailyGoalSeconds: true } },
    },
  });
  const accountIds = [...new Set(members.map((m) => m.account.id))];
  // Dates are YYYY-MM-DD, so the week is a string range (Sunday to today).
  const week = await prisma.circleListenDay.findMany({
    where: { accountId: { in: accountIds }, date: { gte: weekStartKey(today), lte: today } },
    select: { accountId: true, date: true, secondsListened: true, goalSeconds: true },
  });
  const days = week.filter((d) => d.date === today);
  const seconds = new Map(days.map((d) => [d.accountId, d.secondsListened]));
  const weekSeconds = new Map<string, number>();
  for (const d of week) weekSeconds.set(d.accountId, (weekSeconds.get(d.accountId) ?? 0) + d.secondsListened);
  const dayKeys = weekDayKeys(today);
  const daySeconds = new Map(week.map((d) => [`${d.accountId} ${d.date}`, d.secondsListened]));
  // The goal in force today is on the day's own row (lib/listen-days.ts).
  const dayGoal = new Map(days.map((d) => [d.accountId, d.goalSeconds]));
  const out = new Map<string, Standing[]>();
  for (const m of members) {
    // A switched-off tester can't sign in to see the board; nor is their
    // name left on it.
    if (m.account.disabledAt) continue;
    const list = out.get(m.circleId) ?? [];
    list.push({
      accountId: m.account.id,
      name: displayName(m.account),
      role: m.account.role,
      avatar: m.account.avatar,
      seconds: seconds.get(m.account.id) ?? 0,
      weekSeconds: weekSeconds.get(m.account.id) ?? 0,
      weekDays: dayKeys.map((k) => daySeconds.get(`${m.account.id} ${k}`) ?? 0),
      // A day from joining, and not whoever made the circle as they made
      // it: on a new circle everyone would be new, which says nothing.
      isNew: Date.now() - m.joinedAt.getTime() < DAY_MS && m.joinedAt.getTime() - m.circle.createdAt.getTime() > 5000,
      // Met or not, and nothing more: a tick on the board (the owner's pick,
      // Nov 29 2026). How long someone's goal is stays theirs.
      metGoal:
        (seconds.get(m.account.id) ?? 0) > 0 &&
        (seconds.get(m.account.id) ?? 0) >= (dayGoal.get(m.account.id) ?? m.account.dailyGoalSeconds),
    });
    out.set(m.circleId, list);
  }
  return out;
}

function displayName(a: { name: string; role: string; avatar: string | null }): string {
  return identityFor(a.role as Role, a.name, parseAvatar(a.avatar)).name;
}
