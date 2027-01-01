/**
 * Friends (lib/friends.ts): who may open a profile, and what it holds.
 *
 * This is the one place besides a circle's board where someone else's
 * listening is read, so the gate is proved here on throwaway accounts in
 * the local database: a stranger gets what a wrong id gets, a friend whose
 * profile is shut gets the picture and name only, and what an open profile
 * returns holds an order and two streak lengths, never a minute, a play, a
 * goal or a date. With `if (!how) return null` taken out of getFriendProfile
 * the first block fails (checked Dec 21 2026).
 *
 * The streak's day (lib/friend-streak.ts) is pure and checked first.
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { createTester } from "@/lib/testers";
import { createCircle, joinCircle, leaveCircle } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";
import { joinFriendAsNew } from "@/lib/friend-newcomer";
import { friendStreak } from "@/lib/friend-streak";
import {
  FriendError,
  addFriendByCode,
  countFriends,
  ensureFriendCode,
  getFriendProfile,
  getFriends,
  markProfileNotice,
  profileSharing,
  removeFriend,
  setShowProfile,
} from "@/lib/friends";
import { addDays } from "@/lib/streak";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

// ---- the streak's day ------------------------------------------------------

const GOAL = 300;
const met = (date: string) => ({ date, secondsListened: 600, goalSeconds: GOAL });
const run = (last: string, n: number) => Array.from({ length: n }, (_, i) => met(addDays(last, -i)));

{
  const day = "2026-12-21";
  // Their zone is known: exactly their own phone's reading.
  check("zone known, listened today", friendStreak(run(day, 5), GOAL, { zoneToday: day, circleDay: day }).streakDays === 5);
  // A friend a day behind the circles' day (Honolulu at 1am Central): their
  // today is the 20th and they have listened; read on the 21st alone their
  // 21st is unfinished, which is still alive, so both agree.
  check("a day behind, listened on their today", friendStreak(run("2026-12-20", 5), GOAL, { zoneToday: null, circleDay: day }).streakDays === 5);
  // A friend a day ahead (Sydney): their phone has written the 22nd. Read
  // on the 21st the 22nd's row is in the future and would be ignored.
  const ahead = friendStreak(run("2026-12-22", 5), GOAL, { zoneToday: null, circleDay: day });
  check("a day ahead, today's row counted", ahead.streakDays === 5, String(ahead.streakDays));
  // A day behind and not yet listened on their 20th: last met the 19th.
  // Read on the 21st that is a missed day; on their real today it stands.
  const waiting = run("2026-12-19", 9);
  const late = friendStreak(waiting, GOAL, { zoneToday: null, circleDay: day });
  const theirs = friendStreak(waiting, GOAL, { zoneToday: "2026-12-20", circleDay: day });
  check("a day behind, not yet listened: never shown broken", late.streakDays === theirs.streakDays && late.streakDays >= 9, `${late.streakDays} vs ${theirs.streakDays}`);
  // Really ended a week ago: no reading revives it.
  check("ended long ago reads 0", friendStreak(run("2026-12-10", 6), GOAL, { zoneToday: null, circleDay: day }).streakDays === 0);
  check("best outlives the streak", friendStreak(run("2026-12-10", 6), GOAL, { zoneToday: null, circleDay: day }).bestDays === 6);
  // Missed yesterday, still to be won back today: the old number, until the day is over.
  const lost = run("2027-03-08", 12);
  const on = (zoneToday: string) => friendStreak(lost, GOAL, { zoneToday, circleDay: zoneToday }).streakDays;
  check("can be won back today: friends see the old number", on("2027-03-10") === 12, String(on("2027-03-10")));
  check("…and 0 once that day is over", on("2027-03-11") === 0, String(on("2027-03-11")));
  check("nothing played", friendStreak([], GOAL, { zoneToday: null, circleDay: day }).streakDays === 0);
}

// ---- the gate, on throwaway accounts --------------------------------------

/** Every key anywhere in a value: what a screen could draw from it. */
function keysOf(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      keysOf(x, out);
    }
  return out;
}
const LEAKS = /second|minute|play|goal|date|time|listen|count|last/i;

async function refused(fn: () => Promise<unknown>, status: number): Promise<boolean> {
  try {
    await fn();
    return false;
  } catch (err) {
    return err instanceof FriendError && err.status === status;
  }
}

async function main() {
  const NAME = "test-friends";
  await prisma.account.deleteMany({ where: { name: { startsWith: NAME } } });
  const [a, b, c] = await Promise.all([createTester(`${NAME} A`), createTester(`${NAME} B`), createTester(`${NAME} C`)]);
  const track = await prisma.track.findFirst({
    where: { publishedAt: { not: null }, reciter: { hiddenAt: null } },
    select: { id: true, reciterId: true },
  });
  if (!track) throw new Error("No published track in the local database to test with");
  const now = new Date();
  const today = circleToday(now);
  const month = today.slice(0, 7);

  try {
    // B has listened: three days met, a reciter this month, a track on repeat.
    await prisma.listenDay.createMany({ data: run(today, 3).map((d) => ({ ...d, accountId: b.id, playCount: 2 })) });
    await prisma.reciterListenDay.create({ data: { accountId: b.id, date: today, reciterId: track.reciterId, secondsListened: 1800 } });
    await prisma.trackListenMonth.create({ data: { accountId: b.id, month, trackId: track.id, plays: 4 } });
    await prisma.trackState.create({ data: { accountId: b.id, trackId: track.id, playCount: 4, lastPlayedAt: now, resumePositionSeconds: 30 } });
    await markProfileNotice(b.id);

    // Strangers.
    check("a stranger gets null", (await getFriendProfile(a.id, b.id)) === null);
    check("a wrong id gets the same", (await getFriendProfile(a.id, "no-such-account")) === null);
    check("your own id is no profile", (await getFriendProfile(b.id, b.id)) === null);
    check("a stranger's Friends is empty", (await getFriends(a.id)).length === 0 && (await countFriends(a.id)) === 0);

    // A circle makes them friends.
    const circle = await createCircle(a.id, `${NAME} circle`);
    await joinCircle(b.id, circle.code);
    const seen = await getFriendProfile(a.id, b.id);
    check("a circle-mate opens the profile", seen?.shown === true && seen.circle === `${NAME} circle` && seen.link === false);
    if (seen?.shown) {
      check("streak and best", seen.streakDays === 3 && seen.bestDays === 3, `${seen.streakDays}/${seen.bestDays}`);
      check("most listened names the reciter", seen.reciters.length === 1 && seen.reciters[0].id === track.reciterId);
      check("on repeat names the track", seen.onRepeatIds.join() === track.id);
      const keys = [...keysOf(seen)];
      const leak = keys.filter((k) => LEAKS.test(k));
      check("nothing but order and two streak lengths", leak.length === 0, leak.join());
      check(
        "the keys are exactly these",
        keys.sort().join() === ["avatar", "bestDays", "circle", "id", "link", "name", "onRepeatIds", "photoUrl", "reciters", "role", "shown", "streakDays"].sort().join(),
        keys.join(),
      );
    }
    check("C, in no circle with B, still gets null", (await getFriendProfile(c.id, b.id)) === null);
    const list = await getFriends(a.id);
    check("Friends lists B with the streak", list.length === 1 && list[0].id === b.id && list[0].streakDays === 3);
    check("and counts one", (await countFriends(a.id)) === 1);

    // A was never told: B may not see A, though they share the circle.
    await prisma.listenDay.createMany({ data: run(today, 2).map((d) => ({ ...d, accountId: a.id, playCount: 1 })) });
    const untold = await getFriendProfile(b.id, a.id);
    check("someone not yet told is name and picture only", untold?.shown === false && !("streakDays" in untold!));
    check("and Friends reads no streak for them", (await getFriends(b.id))[0]?.streakDays === null);
    check("they are owed the sheet", (await profileSharing(a.id)).owedNotice === true);
    check("C, in no circle, is owed nothing", (await profileSharing(c.id)).owedNotice === false);
    await markProfileNotice(a.id);
    check("told, the profile opens", (await getFriendProfile(b.id, a.id))?.shown === true);
    check("and the sheet is not owed again", (await profileSharing(a.id)).owedNotice === false);

    // The switch.
    await setShowProfile(b.id, false);
    const off = await getFriendProfile(a.id, b.id);
    check("switched off is name and picture only", off?.shown === false && keysOf(off).has("name") && !keysOf(off).has("reciters"));
    check("switched off, Friends reads no streak", (await getFriends(a.id))[0]?.streakDays === null);
    await setShowProfile(b.id, true);

    // A switched-off account.
    await prisma.account.update({ where: { id: b.id }, data: { disabledAt: now } });
    check("a disabled account is not seen", (await getFriendProfile(a.id, b.id)) === null && (await countFriends(a.id)) === 0);
    await prisma.account.update({ where: { id: b.id }, data: { disabledAt: null } });

    // Leaving the circle ends it.
    await leaveCircle(b.id, circle.id);
    check("leaving the circle ends it", (await getFriendProfile(a.id, b.id)) === null && (await getFriends(a.id)).length === 0);

    // A friend link.
    const code = await ensureFriendCode(b.id);
    check("your own link adds no one", await refused(() => addFriendByCode(b.id, code), 400));
    check("a wrong code is refused", await refused(() => addFriendByCode(a.id, "ZZZZ-ZZZZ"), 404));
    check("C has never been told", (await prisma.account.findUnique({ where: { id: c.id } }))?.profileNoticeAt === null);
    const added = await addFriendByCode(c.id, code);
    await addFriendByCode(c.id, code);
    check("the link makes friends, once", added.id === b.id && (await prisma.friendship.count({ where: { OR: [{ aId: c.id }, { bId: c.id }] } })) === 1);
    const byLink = await getFriendProfile(c.id, b.id);
    check("a link friend opens the profile", byLink?.shown === true && byLink.link === true && byLink.circle === null);
    check("both ways, and adding was C's notice", (await getFriendProfile(b.id, c.id))?.shown === true);
    check("A, not B's friend now, still gets null", (await getFriendProfile(a.id, b.id)) === null);

    // Someone in a circle and never told: the link's one line says nothing
    // of circles, so neither sharing a link nor adding by one opens them to
    // their circle-mates. Only the sheet does.
    const d = await createTester(`${NAME} D`);
    const e = await createTester(`${NAME} E`);
    const untoldCircle = await createCircle(d.id, `${NAME} untold`);
    await joinCircle(e.id, untoldCircle.code);
    await markProfileNotice(e.id);
    await ensureFriendCode(d.id);
    check("sharing a link does not open a circle member never told", (await getFriendProfile(e.id, d.id))?.shown === false && (await profileSharing(d.id)).owedNotice);
    await addFriendByCode(d.id, code);
    check("nor does adding a friend by link", (await getFriendProfile(e.id, d.id))?.shown === false && (await getFriendProfile(b.id, d.id))?.shown === false && (await profileSharing(d.id)).owedNotice);
    await removeFriend(d.id, b.id);
    const codeNow = await ensureFriendCode(b.id);
    check("B's link stands when the other side removes", codeNow === code);

    // Removing.
    check("a stranger removes no one", await refused(() => removeFriend(a.id, b.id), 404));
    await removeFriend(b.id, c.id);
    check("removed, the profile is gone both ways", (await getFriendProfile(c.id, b.id)) === null && (await getFriendProfile(b.id, c.id)) === null);
    check("and the old link is dead", await refused(() => addFriendByCode(c.id, code), 404));
    const fresh = await ensureFriendCode(b.id);
    check("with a new one in its place", fresh !== code);

    // Someone not on Layl, by the link.
    const joined = await joinFriendAsNew(fresh, `${NAME} New N`);
    check("a newcomer joins as a friend", "accountId" in joined && joined.friendId === b.id);
    if ("accountId" in joined) {
      const n = await prisma.account.findUnique({ where: { id: joined.accountId } });
      check("told by the page they joined on", n?.profileNoticeAt !== null && n?.inviteLinkUsedAt !== null);
      check("and sees B", (await getFriendProfile(joined.accountId, b.id))?.shown === true);
    }
    const none = await joinFriendAsNew("ZZZZ-ZZZZ", `${NAME} Nobody N`);
    check("a dead link makes no account", "refused" in none && (await prisma.account.count({ where: { name: `${NAME} Nobody N` } })) === 0);
  } finally {
    await prisma.circle.deleteMany({ where: { name: { startsWith: NAME } } });
    await prisma.account.deleteMany({ where: { name: { startsWith: NAME } } });
  }
  const left = await prisma.friendship.count({ where: { OR: [{ a: { name: { startsWith: NAME } } }, { b: { name: { startsWith: NAME } } }] } });
  check("nothing left behind", left === 0);

  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
