/**
 * Friends: the people who may open your profile, and what it shows them.
 *
 * The owner, Dec 21 2026, from a tester's ask: "you can actually look at a
 * friend's stats, not just from circles, but you can actually go to their
 * profile". Their answers that day, each a rule here:
 *
 * - **Who is a friend.** Everyone you share a circle with ("if you have
 *   somebody in their circle, that automatically indicates that you guys are
 *   friends"), read off CircleMember each time and never copied, so leaving
 *   a circle ends it; and anyone joined to you by a friend link (a
 *   Friendship row, app/f/[code]). No requests, no search.
 * - **What a friend sees.** The current streak and the best, the reciters
 *   listened to most this month *in order*, and the three recitations most
 *   on repeat *in order*. Never minutes, plays, a goal's length, a day or a
 *   time: nothing here returns one, so no screen can draw one.
 * - **Only once the person has been told, and while they allow it.** People
 *   already in circles joined when circle-mates saw only the day's minutes,
 *   so a profile stays shut until its owner has seen what friends see
 *   (`profileNoticeAt`: the one-time sheet, or a join page that said so) and
 *   for as long as "Show my profile" is on. Shut, a friend gets the picture
 *   and the name and nothing of the listening.
 *
 * **Every read of another person's listening in the app is in this file or
 * lib/circles.ts, and every one here sits behind `friendship()`**: a viewer
 * who is not a friend gets null, the same as for an id that doesn't exist.
 * `pnpm test:listening-private` names this file; `pnpm test:friends` proves
 * the gate on throwaway accounts and fails with it taken out.
 */
import { prisma } from "@/lib/prisma";
import { identityFor, parseAvatar } from "@/lib/account-identity";
import { circleToday } from "@/lib/circle-day";
import { zoneAt } from "@/lib/day-zone";
import { DAY_ZONE_SELECT, dayZoneOf } from "@/lib/day-zone-store";
import { friendStreak } from "@/lib/friend-streak";
import { newInviteCode, normalizeInviteCode } from "@/lib/invite-code";
import { onRepeatMonths, onRepeatOrder, RECENT_DAYS } from "@/lib/on-repeat";
import { DEFAULT_GOAL_SECONDS } from "@/lib/streak";
import { dateKeyIn } from "@/lib/time-zone";
import type { Role } from "@/lib/auth";

/** How many reciters a profile names, and how many recitations. */
export const PROFILE_RECITERS = 5;
export const PROFILE_ON_REPEAT = 3;

export class FriendError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Who = { id: string; name: string; role: string; avatar: string | null };

function displayName(a: { name: string; role: string; avatar: string | null }): string {
  return identityFor(a.role as Role, a.name, parseAvatar(a.avatar)).name;
}

/** One row a pair, the smaller id first (prisma/schema.prisma, Friendship). */
export function pairOf(x: string, y: string): { aId: string; bId: string } {
  return x < y ? { aId: x, bId: y } : { aId: y, bId: x };
}

/** Told, and not switched off. */
function open(a: { showProfile: boolean; profileNoticeAt: Date | null }): boolean {
  return a.showProfile && a.profileNoticeAt !== null;
}

/**
 * How these two are friends, or null if they are not: a circle they are
 * both in (its name), or a friend link (`link`). The gate every profile
 * read goes through.
 */
async function friendship(viewerId: string, otherId: string): Promise<{ circle: string | null; link: boolean } | null> {
  if (viewerId === otherId) return null;
  const [shared, row] = await Promise.all([
    prisma.circleMember.findFirst({
      where: { accountId: otherId, circle: { members: { some: { accountId: viewerId } } } },
      orderBy: { joinedAt: "asc" },
      select: { circle: { select: { name: true } } },
    }),
    prisma.friendship.findUnique({ where: { aId_bId: pairOf(viewerId, otherId) }, select: { aId: true } }),
  ]);
  if (!shared && !row) return null;
  return { circle: shared?.circle.name ?? null, link: row !== null };
}

export type FriendProfile = Who & {
  /** The circle you share, or null for a friend by link alone. */
  circle: string | null;
  /** Joined by a friend link, so either of you can remove the other. */
  link: boolean;
} & (
    | { shown: false }
    | {
        shown: true;
        streakDays: number;
        bestDays: number;
        /** Most listened this month, first to fifth. Order only. */
        reciters: { id: string; name: string; photoUrl: string | null }[];
        /** Most on repeat lately (lib/on-repeat.ts), ids in order; the page reads the tracks as the viewer. */
        onRepeatIds: string[];
      }
  );

/**
 * A friend's profile, or null for anyone who isn't their friend: they learn
 * nothing, not even that the account exists.
 */
export async function getFriendProfile(viewerId: string, otherId: string, now: Date = new Date()): Promise<FriendProfile | null> {
  const how = await friendship(viewerId, otherId);
  if (!how) return null;
  const account = await prisma.account.findUnique({
    where: { id: otherId },
    select: { id: true, name: true, role: true, avatar: true, disabledAt: true, showProfile: true, profileNoticeAt: true, dailyGoalSeconds: true, ...DAY_ZONE_SELECT },
  });
  // A switched-off tester can't sign in to see anyone; nor are they seen.
  if (!account || account.disabledAt) return null;
  const who = { id: account.id, name: displayName(account), role: account.role, avatar: account.avatar, ...how };
  if (!open(account)) return { ...who, shown: false };

  const accountId = account.id;
  const zone = zoneAt(dayZoneOf(account), now) ?? (await zoneOf(accountId));
  const theirToday = dateKeyIn(zone ?? undefined, now);
  const today = theirToday ?? circleToday(now);
  const month = today.slice(0, 7);
  const since = new Date(now.getTime() - (RECENT_DAYS + 1) * 86_400_000);
  const [days, byReciter, monthPlays, states] = await Promise.all([
    prisma.listenDay.findMany({ where: { accountId }, select: { date: true, secondsListened: true, goalSeconds: true, forgiven: true, wonBack: true, restoring: true } }),
    prisma.reciterListenDay.groupBy({
      by: ["reciterId"],
      where: { accountId, date: { startsWith: month }, reciter: { hiddenAt: null } },
      _sum: { secondsListened: true },
      orderBy: { _sum: { secondsListened: "desc" } },
      take: PROFILE_RECITERS,
    }),
    prisma.trackListenMonth.findMany({
      where: { accountId, month: { in: onRepeatMonths(today) }, track: { publishedAt: { not: null }, reciter: { hiddenAt: null } } },
      select: { trackId: true, month: true, plays: true },
    }),
    prisma.trackState.findMany({
      where: { accountId, playCount: { gt: 0 }, lastPlayedAt: { gte: since }, track: { publishedAt: { not: null }, reciter: { hiddenAt: null } } },
      select: { trackId: true, playCount: true, lastPlayedAt: true },
    }),
  ]);
  // A minute to be ranked, as on your own Most listened (lib/queries.ts).
  const ranked = byReciter.filter((g) => (g._sum.secondsListened ?? 0) >= 60).map((g) => g.reciterId);
  const rows = ranked.length
    ? await prisma.reciter.findMany({ where: { id: { in: ranked } }, select: { id: true, name: true, photoUrl: true } })
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    ...who,
    shown: true,
    ...friendStreak(days, account.dailyGoalSeconds ?? DEFAULT_GOAL_SECONDS, { zoneToday: theirToday, circleDay: circleToday(now) }),
    reciters: ranked.flatMap((id) => byId.get(id) ?? []),
    onRepeatIds: onRepeatOrder(monthPlays, states, PROFILE_ON_REPEAT, today, now),
  };
}

/** For an account with no zone of its own yet: the phone's they last turned notifications on with, if any. */
async function zoneOf(accountId: string): Promise<string | null> {
  const sub = await prisma.pushSubscription.findFirst({
    where: { accountId },
    orderBy: { createdAt: "desc" },
    select: { timeZone: true },
  });
  return sub?.timeZone ?? null;
}

export type Friend = Who & {
  circle: string | null;
  link: boolean;
  /** Null where their profile is shut: no streak is read for them at all. */
  streakDays: number | null;
};

/** The viewer's friends' ids, each with how: their circles first, in the order joined. */
async function friendsOf(viewerId: string): Promise<Map<string, { circle: string | null; link: boolean }>> {
  const [mates, links] = await Promise.all([
    prisma.circleMember.findMany({
      where: { accountId: { not: viewerId }, circle: { members: { some: { accountId: viewerId } } } },
      orderBy: [{ circle: { createdAt: "asc" } }, { joinedAt: "asc" }],
      select: { accountId: true, circle: { select: { name: true } } },
    }),
    prisma.friendship.findMany({
      where: { OR: [{ aId: viewerId }, { bId: viewerId }] },
      orderBy: { createdAt: "asc" },
      select: { aId: true, bId: true },
    }),
  ]);
  const out = new Map<string, { circle: string | null; link: boolean }>();
  for (const m of mates) if (!out.has(m.accountId)) out.set(m.accountId, { circle: m.circle.name, link: false });
  for (const l of links) {
    const id = l.aId === viewerId ? l.bId : l.aId;
    const had = out.get(id);
    out.set(id, { circle: had?.circle ?? null, link: true });
  }
  return out;
}

/** How many friends the viewer has: the line under their name. */
export async function countFriends(viewerId: string): Promise<number> {
  const ids = [...(await friendsOf(viewerId)).keys()];
  if (ids.length === 0) return 0;
  return prisma.account.count({ where: { id: { in: ids }, disabledAt: null } });
}

/**
 * The Friends screen: everyone the viewer may open, circle by circle and
 * then those by link, each with their streak where their profile is open.
 */
export async function getFriends(viewerId: string, now: Date = new Date()): Promise<Friend[]> {
  const how = await friendsOf(viewerId);
  if (how.size === 0) return [];
  const accounts = await prisma.account.findMany({
    where: { id: { in: [...how.keys()] }, disabledAt: null },
    select: { id: true, name: true, role: true, avatar: true, showProfile: true, profileNoticeAt: true, dailyGoalSeconds: true, ...DAY_ZONE_SELECT },
  });
  const shown = accounts.filter(open).map((a) => a.id);
  const [days, subs] = shown.length
    ? await Promise.all([
        prisma.listenDay.findMany({
          where: { accountId: { in: shown } },
          select: { accountId: true, date: true, secondsListened: true, goalSeconds: true, forgiven: true, wonBack: true, restoring: true },
        }),
        prisma.pushSubscription.findMany({
          where: { accountId: { in: shown } },
          orderBy: { createdAt: "asc" },
          select: { accountId: true, timeZone: true },
        }),
      ])
    : [[], []];
  const daysOf = new Map<string, typeof days>();
  for (const d of days) daysOf.set(d.accountId, [...(daysOf.get(d.accountId) ?? []), d]);
  // Oldest first, so the newest subscription's zone is the one left.
  const zone = new Map(subs.map((s) => [s.accountId, s.timeZone]));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const circleDay = circleToday(now);
  return [...how].flatMap(([id, via]) => {
    const a = byId.get(id);
    if (!a) return [];
    const streakDays = open(a)
      ? friendStreak(daysOf.get(id) ?? [], a.dailyGoalSeconds ?? DEFAULT_GOAL_SECONDS, {
          zoneToday: dateKeyIn(zoneAt(dayZoneOf(a), now) ?? zone.get(id), now),
          circleDay,
        }).streakDays
      : null;
    return [{ id, name: displayName(a), role: a.role, avatar: a.avatar, ...via, streakDays }];
  });
}

/** Whose link this is, for its page: the name and picture, nothing else. */
export async function friendInvite(rawCode: string): Promise<Who | null> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return null;
  const a = await prisma.account.findUnique({
    where: { friendCode: code },
    select: { id: true, name: true, role: true, avatar: true, disabledAt: true },
  });
  if (!a || a.disabledAt) return null;
  return { id: a.id, name: displayName(a), role: a.role, avatar: a.avatar };
}

/**
 * The viewer's own friend link code, made the first time they ask for it.
 * Sharing it is their yes to being seen by whoever opens it, and the screen
 * it is shared from says what that is, so it counts as their notice unless
 * they are in a circle (`toldByLink`).
 */
export async function ensureFriendCode(accountId: string): Promise<string> {
  const row = await prisma.account.findUnique({ where: { id: accountId }, select: { friendCode: true } });
  if (!row) throw new FriendError("Account not found", 404);
  await toldByLink(accountId);
  if (row.friendCode) return row.friendCode;
  return newFriendCode(accountId);
}

async function newFriendCode(accountId: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const code = newInviteCode();
      await prisma.account.update({ where: { id: accountId }, data: { friendCode: code } });
      return code;
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002" || attempt >= 3) throw err;
    }
  }
}

/**
 * Someone on Layl opening a friend's link and tapping Add: friends at once,
 * both ways (the owner's pick: no request step). Its page says what friends
 * see, so the tap is their notice too, unless they are in a circle
 * (`toldByLink`).
 */
export async function addFriendByCode(accountId: string, rawCode: unknown): Promise<{ id: string }> {
  const code = typeof rawCode === "string" ? normalizeInviteCode(rawCode) : null;
  const other = code ? await friendInvite(code) : null;
  if (!other) throw new FriendError("That link isn't active", 404);
  if (other.id === accountId) throw new FriendError("That's your own link", 400);
  const pair = pairOf(accountId, other.id);
  await prisma.friendship.upsert({ where: { aId_bId: pair }, create: pair, update: {} });
  await toldByLink(accountId);
  return { id: other.id };
}

/**
 * Removing a friend who came by link, from either side. Your link is
 * swapped in the same step, as a circle's is on a removal: the one removed
 * may still hold it, and with it would be back in a tap. Someone you share
 * a circle with stays a friend while you both are in it.
 */
export async function removeFriend(accountId: string, rawOther: unknown): Promise<void> {
  const other = typeof rawOther === "string" ? rawOther : "";
  const gone = other ? await prisma.friendship.deleteMany({ where: pairOf(accountId, other) }) : { count: 0 };
  if (gone.count === 0) throw new FriendError("Friend not found", 404);
  const mine = await prisma.account.findUnique({ where: { id: accountId }, select: { friendCode: true } });
  if (mine?.friendCode) await newFriendCode(accountId);
}

export async function setShowProfile(accountId: string, on: boolean): Promise<void> {
  await prisma.account.update({ where: { id: accountId }, data: { showProfile: on } });
}

/** They have been told what friends see. Kept from the first time only. */
export async function markProfileNotice(accountId: string): Promise<void> {
  await prisma.account.updateMany({ where: { id: accountId, profileNoticeAt: null }, data: { profileNoticeAt: new Date() } });
}

/**
 * Told by a friend link's own line, which speaks of the friends it makes
 * and says nothing of circles. So it counts only for someone in no circle:
 * a circle member is opened to their circle-mates by the sheet and nothing
 * else, and stays owed it (with the bare `markProfileNotice` here, sharing
 * a link opened them to a whole circle unseen; `pnpm test:friends`).
 */
async function toldByLink(accountId: string): Promise<void> {
  await prisma.account.updateMany({
    where: { id: accountId, profileNoticeAt: null, circleMembers: { none: {} } },
    data: { profileNoticeAt: new Date() },
  });
}

/**
 * What the viewer's own switch says, and whether the one-time sheet is
 * still owed: someone in a circle who has never been told.
 */
export async function profileSharing(accountId: string): Promise<{ showProfile: boolean; owedNotice: boolean }> {
  const a = await prisma.account.findUnique({
    where: { id: accountId },
    select: { showProfile: true, profileNoticeAt: true, _count: { select: { circleMembers: true } } },
  });
  if (!a) return { showProfile: true, owedNotice: false };
  return { showProfile: a.showProfile, owedNotice: a.profileNoticeAt === null && a._count.circleMembers > 0 };
}
