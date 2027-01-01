/**
 * Proves what a tester can reach, and that nobody reaches anyone else's lists.
 *
 *   pnpm test:accounts
 *
 * Two halves, both against the local database and the real code:
 *
 * 1. **Every API route, through the real proxy**, as the owner, an active
 *    tester, a switched-off tester, a forged tester cookie, the old shared
 *    tester cookie and nobody. The routes are found by walking app/api, not
 *    listed here, so a route added later is checked the day it exists: a
 *    write a tester can reach that isn't in PERSONAL_WRITES below fails this,
 *    and so does an /api/admin read.
 * 2. **Per-account scoping, through the real handlers**: tester A's playlist
 *    can't be renamed, filled, reordered, emptied or deleted by tester B and
 *    isn't listed for the owner; hearts, plays, resume points and the streak
 *    land on the account that made them; a play still counts toward the
 *    recitation's popularity; a code signs in only while switched on.
 *
 * Makes two throwaway testers and deletes them (their rows cascade) whether
 * it passes or not, and puts back the one track's counters it moves.
 */
import "dotenv/config";
import { circleInvite } from "../lib/circles";
import { themeOf } from "../lib/quran-themes";

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { forgetTester } from "@/lib/account-access";
import { resetListeningGuard } from "@/lib/listening-guard";
import { prisma } from "@/lib/prisma";
import { createTester } from "@/lib/testers";
import { formatInviteCode } from "@/lib/invite-code";

import * as dayZone from "../app/api/account/time-zone/route";
import { dateKeyIn } from "@/lib/time-zone";
import * as playlists from "../app/api/playlists/route";
import * as playlist from "../app/api/playlists/[id]/route";
import * as playlistTracks from "../app/api/playlists/[id]/tracks/route";
import * as favorites from "../app/api/favorites/route";
import * as follows from "../app/api/follows/route";
import * as circles from "../app/api/circles/route";
import * as circleJoin from "../app/api/circles/join/route";
import * as circleLeave from "../app/api/circles/[id]/leave/route";
import * as circleRemove from "../app/api/circles/[id]/remove/route";
import * as circleOne from "../app/api/circles/[id]/route";
import { getCircleBoard, getCircleDays, getMyCircles } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";
import * as clips from "../app/api/clips/route";
import * as plays from "../app/api/plays/route";
import * as avatar from "../app/api/account/avatar/route";
import * as goal from "../app/api/streak/goal/route";
import * as restore from "../app/api/streak/restore/route";
import { getStreak } from "@/lib/listen-days";
import { addDays } from "@/lib/streak";
import * as push from "../app/api/push/subscription/route";
import * as removeSelf from "../app/api/account/delete/route";
import * as feedback from "../app/api/feedback/route";
import * as login from "../app/api/auth/login/route";
import * as join from "../app/join/[code]/go/route";
import * as groupGo from "../app/g/[code]/go/route";
import { createInviteGroup, findInviteGroup, LAYL_SPOTS, listenersOnLayl, openName } from "@/lib/invite-group";
import * as circleGo from "../app/c/[code]/go/route";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

// ---- the routes, as files ------------------------------------------------

type Route = { path: string; methods: string[] };

function routes(dir = path.join(process.cwd(), "app/api")): Route[] {
  const out: Route[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routes(full));
    else if (name === "route.ts") {
      const src = readFileSync(full, "utf8");
      const methods = [
        ...src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD)\b/g),
      ].map((m) => m[1]);
      const rel = path.relative(path.join(process.cwd(), "app"), path.dirname(full));
      // A dynamic segment becomes a plausible id; a catch-all one segment.
      const url = "/" + rel.split(path.sep).map((s) => (s.startsWith("[") ? "x1" : s)).join("/");
      out.push({ path: url, methods });
    }
  }
  return out;
}

/**
 * The writes a tester may make, stated here on its own rather than read from
 * proxy.ts: a test that took its expectations from the code under test would
 * agree with whatever the code said. (It did, the first time — letting testers
 * edit recordings passed.) A new personal route goes in both lists, on
 * purpose.
 */
const PERSONAL_WRITES: Record<string, string[]> = {
  "/api/auth/logout": ["POST"],
  "/api/plays": ["POST"],
  "/api/streak/goal": ["POST"],
  "/api/streak/restore": ["POST"],
  "/api/account/avatar": ["POST"],
  "/api/account/time-zone": ["POST"],
  "/api/account/delete": ["POST"],
  "/api/push/subscription": ["POST", "DELETE"],
  "/api/favorites": ["POST"],
  "/api/follows": ["POST"],
  "/api/clips": ["POST"],
  "/api/feedback": ["POST"],
  "/api/feedback/seen": ["POST"],
  "/api/usage": ["POST"],
  "/api/link-requests": ["POST"],
  "/api/link-requests/file": ["POST", "PUT"],
  "/api/playlists": ["POST"],
  "/api/playlists/x1": ["PATCH", "DELETE"],
  "/api/playlists/x1/tracks": ["POST", "PATCH", "DELETE"],
  "/api/circles": ["POST"],
  "/api/circles/join": ["POST"],
  "/api/circles/x1": ["PATCH"],
  "/api/circles/x1/leave": ["POST"],
  "/api/circles/x1/remove": ["POST"],
  "/api/circles/x1/juz": ["POST"],
  "/api/juz/heard": ["POST"],
  "/api/friends": ["POST", "DELETE"],
  "/api/friends/link": ["POST"],
  "/api/friends/profile": ["POST"],
};

// What proxy.ts lets through before asking who you are.
const PUBLIC = new Set(["/api/auth/login", "/api/artwork", "/api/worker/queue", "/api/worker/published", "/api/build", "/api/claim"]);
const HEAVY = /^\/api\/tracks\/[^/]+\/(sections|silences|peaks)$/;

/** What a switched-on tester should get: through, or refused. */
function testerExpected(p: string, method: string): "next" | "refused" {
  if (PUBLIC.has(p)) return "next";
  if (p.startsWith("/api/admin/")) return "refused";
  if (HEAVY.test(p)) return "refused";
  if (method === "GET" || method === "HEAD") return "next";
  return PERSONAL_WRITES[p]?.includes(method) ? "next" : "refused";
}

async function through(p: string, method: string, token: string | null) {
  const req = new NextRequest(`http://localhost:3000${p}`, {
    method,
    headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {},
  });
  const res = await proxy(req);
  return {
    next: res.headers.get("x-middleware-next") === "1",
    status: res.status,
    cleared: (res.headers.get("set-cookie") ?? "").includes(`${SESSION_COOKIE}=;`),
  };
}

// ---- handlers called directly --------------------------------------------

function req(url: string, method: string, token: string, body?: unknown) {
  return new Request(`http://localhost:3000${url}`, {
    method,
    headers: { cookie: `${SESSION_COOKIE}=${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function main() {
  const a = await createTester("test-accounts A");
  const b = await createTester("test-accounts B");
  // Not by a reciter the owner follows here: the follow check counts the
  // owner's too, and which row comes first changes whenever one is played.
  const track = await prisma.track.findFirst({
    where: { publishedAt: { not: null }, reciter: { follows: { none: { accountId: "owner" } } } },
    select: { id: true, playCount: true, lastPlayedAt: true, surahNumber: true },
  });
  if (!track) throw new Error("No published track in the local database to test with");

  const owner = await createSessionToken("admin");
  const ta = await createSessionToken("listener", a.id);
  const tb = await createSessionToken("listener", b.id);
  // A's signature on B's id: the payload no longer matches what was signed.
  const forged = ta.replace(`.t.${a.id}.`, `.t.${b.id}.`);
  // The shared-password shape testers used before Nov 2026.
  const oldShape = `${Date.now() + 86_400_000}.l.${"0".repeat(64)}`;

  try {
    console.log("\n=== every API route, through proxy.ts ===");
    const all = routes();
    let checked = 0;
    for (const r of all) {
      for (const method of r.methods) {
        checked++;
        const asOwner = await through(r.path, method, owner);
        if (!asOwner.next) check(`owner ${method} ${r.path}`, false, `status ${asOwner.status}`);

        const want = testerExpected(r.path, method);
        const asTester = await through(r.path, method, ta);
        if ((want === "next") !== asTester.next) {
          check(`tester ${method} ${r.path}`, false, `expected ${want}, got ${asTester.next ? "next" : asTester.status}`);
        }

        if (!PUBLIC.has(r.path)) {
          for (const [who, token] of [["nobody", null], ["forged", forged], ["old shared", oldShape]] as const) {
            const res = await through(r.path, method, token);
            if (res.next || res.status !== 401) {
              check(`${who} ${method} ${r.path}`, false, `status ${res.status}${res.next ? " (let through)" : ""}`);
            }
          }
        }
      }
    }
    check(`${checked} route methods: owner through, tester as listed, strangers 401`, failures === 0);

    const adminPage = await through("/admin", "GET", ta);
    check("tester opening /admin is sent home", adminPage.status === 307 || adminPage.status === 308);
    // The tester's Add tab (app/(app)/add): where they send a link.
    // It must open, and opening it must not have widened what /admin refuses.
    const soon = await through("/add", "GET", ta);
    check("tester opening /add is let through", soon.next);
    const soonWrite = await through("/add", "POST", ta);
    check("tester posting to /add is refused", !soonWrite.next);

    await prisma.account.update({ where: { id: b.id }, data: { disabledAt: new Date() } });
    forgetTester(b.id);
    const off = await through("/api/playlists", "GET", tb);
    check("switched-off tester: 401 and the cookie cleared", !off.next && off.status === 401 && off.cleared);
    const offPage = await through("/", "GET", tb);
    check("switched-off tester opening Home goes to sign-in", offPage.status === 307);
    await prisma.account.update({ where: { id: b.id }, data: { disabledAt: null } });
    forgetTester(b.id);
    check("switched back on: through again", (await through("/api/playlists", "GET", tb)).next);

    console.log("\n=== each account's own ===");
    const made = await (await playlists.POST(req("/api/playlists", "POST", ta, { name: "A's" }))).json();
    const pid: string = made.playlist.id;
    const listB = await (await playlists.GET(req("/api/playlists", "GET", tb))).json();
    const listOwner = await (await playlists.GET(req("/api/playlists", "GET", owner))).json();
    const listA = await (await playlists.GET(req("/api/playlists", "GET", ta))).json();
    check("A's playlist is listed for A", listA.playlists.some((p: { id: string }) => p.id === pid));
    check("…and not for B or the owner",
      !listB.playlists.some((p: { id: string }) => p.id === pid) &&
      !listOwner.playlists.some((p: { id: string }) => p.id === pid));

    const rename = await playlist.PATCH(req(`/api/playlists/${pid}`, "PATCH", tb, { name: "B was here" }), ctx(pid));
    const add = await playlistTracks.POST(req(`/api/playlists/${pid}/tracks`, "POST", tb, { trackId: track.id }), ctx(pid));
    const order = await playlistTracks.PATCH(req(`/api/playlists/${pid}/tracks`, "PATCH", tb, { trackIds: [] }), ctx(pid));
    const empty = await playlistTracks.DELETE(req(`/api/playlists/${pid}/tracks?trackId=${track.id}`, "DELETE", tb), ctx(pid));
    const del = await playlist.DELETE(req(`/api/playlists/${pid}`, "DELETE", tb), ctx(pid));
    check("B can't rename, fill, reorder, empty or delete A's playlist",
      [rename, add, order, empty, del].every((r) => r.status === 404),
      [rename, add, order, empty, del].map((r) => r.status).join(","));
    const still = await prisma.playlist.findUnique({ where: { id: pid } });
    check("…and it is untouched", still?.name === "A's");
    const addOwn = await playlistTracks.POST(req(`/api/playlists/${pid}/tracks`, "POST", ta, { trackId: track.id }), ctx(pid));
    check("A can fill their own", addOwn.status === 200);

    await favorites.POST(req("/api/favorites", "POST", ta, { trackId: track.id, favorite: true }));
    const hearts = await prisma.favorite.findMany({ where: { trackId: track.id, accountId: { in: [a.id, b.id] } } });
    check("A's heart is A's alone", hearts.length === 1 && hearts[0].accountId === a.id);

    // A's picture and daily goal are settings on A's own row. The owner asked
    // (Nov 2026) that a tester's everything be theirs alone; these two were
    // added after the checks around them and had none.
    const othersBefore = await prisma.account.findMany({
      where: { id: { in: [b.id, "owner"] } },
      select: { id: true, avatar: true, dailyGoalSeconds: true },
      orderBy: { id: "asc" },
    });
    await avatar.POST(req("/api/account/avatar", "POST", ta, { avatar: "emblem:crescent:gold" }));
    await goal.POST(req("/api/streak/goal", "POST", ta, { minutes: 15 }));
    const rowA = await prisma.account.findUnique({ where: { id: a.id }, select: { avatar: true, dailyGoalSeconds: true } });
    const othersAfter = await prisma.account.findMany({
      where: { id: { in: [b.id, "owner"] } },
      select: { id: true, avatar: true, dailyGoalSeconds: true },
      orderBy: { id: "asc" },
    });
    check("A's picture and daily goal are set on A", rowA?.avatar === "emblem:crescent:gold" && rowA.dailyGoalSeconds === 900, JSON.stringify(rowA));
    check("…and B's and the owner's are exactly as they were", JSON.stringify(othersAfter) === JSON.stringify(othersBefore));

    // The zone a streak's day ends in (lib/day-zone.ts): a phone opening, a
    // trip answered both ways, a city picked, and whose day a report lands on.
    {
      type Said = { zone: { zone: string | null; city: string | null; next: string | null }; ask: boolean };
      const say = async (body: unknown, as = ta) => (await dayZone.POST(req("/api/account/time-zone", "POST", as, body))).json() as Promise<Said>;
      const first = await say({ phone: "America/Chicago", settled: null });
      check("zone: the first phone's is taken, unasked", first.zone.zone === "America/Chicago" && !first.ask, JSON.stringify(first));
      const landed = await say({ phone: "Pacific/Kiritimati", settled: "America/Chicago" });
      check("zone: a phone in another zone asks and moves nothing", landed.ask && landed.zone.zone === "America/Chicago" && !landed.zone.next, JSON.stringify(landed));
      const held = await say({ choose: { keep: true } });
      check("zone: Keep holds the city", held.zone.city === "Chicago" && held.zone.zone === "America/Chicago" && !held.zone.next, JSON.stringify(held));
      const day = "1999-01-01";
      const heard = (await (await plays.POST(req("/api/plays", "POST", ta, { trackId: track.id, event: "clip", elapsedSeconds: 2, localDate: day, accountId: a.id }))).json()) as { date?: string };
      const home = dateKeyIn("America/Chicago");
      check("zone: listening lands on the account's day, not the date the phone sent", heard.date === home && (await prisma.listenDay.count({ where: { accountId: a.id, date: day } })) === 0, JSON.stringify(heard));
      await prisma.listenDay.deleteMany({ where: { accountId: a.id } });
      await prisma.reciterListenDay.deleteMany({ where: { accountId: a.id } });
      await prisma.circleListenDay.deleteMany({ where: { accountId: a.id } });
      const makkah = await say({ choose: { city: "Makkah" } });
      check("zone: a city picked starts tomorrow", makkah.zone.city === "Makkah" && makkah.zone.zone === "America/Chicago" && makkah.zone.next === "Asia/Riyadh", JSON.stringify(makkah));
      const bad = await Promise.all([{ choose: { city: "Nowhere" } }, { choose: { phone: "Not/AZone" } }, { phone: 5 }, {}, null].map((b) => dayZone.POST(req("/api/account/time-zone", "POST", ta, b))));
      check("zone: anything else is refused", bad.every((r) => r.status === 400), bad.map((r) => r.status).join());
      check("zone: B's is untouched", (await prisma.account.findUnique({ where: { id: b.id }, select: { dayZone: true } }))?.dayZone === null);
      const gate = await proxy(new NextRequest("http://localhost:3000/api/account/time-zone", { method: "POST", headers: { cookie: `${SESSION_COOKIE}=${ta}` } }));
      check("zone: a tester may set their own", gate.status !== 403, String(gate.status));
      // The rest of this file sends its own dates, as a phone with no zone kept.
      await prisma.account.update({ where: { id: a.id }, data: { dayZone: null, dayZoneCity: null, nextDayZone: null, nextDayZoneAt: null } });
      resetListeningGuard();
    }

    // A phone that travelled (components/time-zone-cookie.tsx) moves the
    // zone of its own reminder and nothing else; signed in as someone else,
    // or with no reminder, it changes and makes nothing.
    const endpoint = `https://web.push.apple.com/test-zone-${a.id}`;
    const subscription = { endpoint, keys: { p256dh: "p", auth: "a" } };
    await prisma.pushSubscription.create({
      data: { accountId: a.id, endpoint, p256dh: "p", auth: "a", timeZone: "America/Chicago", remindAt: 21 * 60, weekly: true, kahf: false },
    });
    const subRow = () => prisma.pushSubscription.findUnique({ where: { endpoint }, select: { accountId: true, timeZone: true, remindAt: true, weekly: true, kahf: true } });
    await push.POST(req("/api/push/subscription", "POST", tb, { subscription, timeZone: "Asia/Kolkata", zoneOnly: true }));
    check("a travelled phone signed in as B leaves A's reminder alone", JSON.stringify(await subRow()) === JSON.stringify({ accountId: a.id, timeZone: "America/Chicago", remindAt: 1260, weekly: true, kahf: false }), JSON.stringify(await subRow()));
    await push.POST(req("/api/push/subscription", "POST", ta, { subscription, timeZone: "Asia/Kolkata", zoneOnly: true }));
    check("A's travelled phone moves its reminder's zone, the time and switches kept", JSON.stringify(await subRow()) === JSON.stringify({ accountId: a.id, timeZone: "Asia/Kolkata", remindAt: 1260, weekly: true, kahf: false }), JSON.stringify(await subRow()));
    await prisma.pushSubscription.delete({ where: { endpoint } });
    await push.POST(req("/api/push/subscription", "POST", ta, { subscription, timeZone: "Asia/Kolkata", zoneOnly: true }));
    check("…and with no reminder on the phone, makes none", (await subRow()) === null);

    const followId = (await prisma.track.findUnique({ where: { id: track.id }, select: { reciterId: true } }))!.reciterId;
    await follows.POST(req("/api/follows", "POST", ta, { reciterId: followId, follow: true }));
    const followed = await prisma.reciterFollow.findMany({
      where: { reciterId: followId, accountId: { in: [a.id, b.id, "owner"] } },
    });
    check("A's follow is A's alone", followed.length === 1 && followed[0].accountId === a.id);
    await follows.POST(req("/api/follows", "POST", tb, { reciterId: followId, follow: false }));
    check("B unfollowing leaves A's follow", (await prisma.reciterFollow.count({ where: { accountId: a.id, reciterId: followId } })) === 1);

    // Circles: the one place someone else's minutes are shown, and only to a
    // member. B can't read A's circle until B has joined it by its code.
    const madeCircle = await circles.POST(req("/api/circles", "POST", ta, { name: "test-accounts circle" }));
    const circle = (await madeCircle.json()) as { id: string; code: string };
    check("A makes a circle", madeCircle.status === 200 && !!circle.id);
    const circleDay = "2099-01-03";
    await prisma.circleListenDay.create({ data: { accountId: a.id, date: circleDay, secondsListened: 600 } });
    check("B, not in it, can't read its board", (await getCircleBoard(b.id, circle.id, circleDay)) === null);
    // The owner is no exception (Nov 25 2026: "don't allow me to see other
    // people's circles"): running the app gives no way into a circle.
    check("the owner, not in it, can't read its board", (await getCircleBoard("owner", circle.id, circleDay)) === null);
    check("…nor finds it among their circles", !(await getMyCircles("owner", circleDay)).some((c) => c.id === circle.id));
    const ownerRename = await circleOne.PATCH(req(`/api/circles/${circle.id}`, "PATCH", owner, { name: "Owner's now" }), { params: Promise.resolve({ id: circle.id }) });
    check("…nor renames it", ownerRename.status === 404);
    const outsiderDays = await circleOne.GET(req(`/api/circles/${circle.id}?date=${circleDay}`, "GET", tb), { params: Promise.resolve({ id: circle.id }) });
    const ownerDays = await circleOne.GET(req(`/api/circles/${circle.id}?date=${circleDay}`, "GET", owner), { params: Promise.resolve({ id: circle.id }) });
    check("…nor reads its days, nor does B", ownerDays.status === 404 && outsiderDays.status === 404);
    const wrongCode = await circleJoin.POST(req("/api/circles/join", "POST", tb, { code: "ZZZZZZZZ" }));
    check("a wrong code joins nothing", wrongCode.status === 404);
    const joined = await circleJoin.POST(req("/api/circles/join", "POST", tb, { code: circle.code }));
    const boardForB = await getCircleBoard(b.id, circle.id, circleDay);
    check("B joins with the code and sees A's minutes for the day",
      joined.status === 200 && boardForB?.ranked.find((r) => r.accountId === a.id)?.seconds === 600);
    const circleParams = { params: Promise.resolve({ id: circle.id }) };
    // Day by day's history (Dec 11 2026): members only, from the circle's
    // first day, and each member only from the day they joined.
    const daysOf = async (who: typeof ta) =>
      circleOne.GET(req(`/api/circles/${circle.id}?date=${circleDay}`, "GET", who), { params: Promise.resolve({ id: circle.id }) });
    const preCircle = "2026-01-02";
    await prisma.circleListenDay.create({ data: { accountId: a.id, date: preCircle, secondsListened: 777 } });
    await prisma.circleMember.update({ where: { circleId_accountId: { circleId: circle.id, accountId: b.id } }, data: { joinedAt: new Date("2098-06-10T12:00:00Z") } });
    await prisma.circleListenDay.createMany({ data: [
      { accountId: b.id, date: "2098-06-01", secondsListened: 1111 },
      { accountId: b.id, date: "2098-06-11", secondsListened: 222 },
    ] });
    // Through the library with the test's far-off day: the route reads the
    // circles' real today (lib/circle-day.ts), which these rows are after.
    const history = (await getCircleDays(a.id, circle.id, circleDay))!;
    check("the route gives a member the days", (await daysOf(ta)).status === 200);
    const has = (id: string, date: string) => history.days.some((d) => d.accountId === id && d.date === date);
    check("A reads the circle's days: A's day and B's after joining", has(a.id, circleDay) && has(b.id, "2098-06-11"), JSON.stringify(history.days));
    check("…but none of B's from before B joined", !has(b.id, "2098-06-01"));
    check("…nor anything from before the circle was made", !has(a.id, preCircle));
    check("…and B is listed from the day B joined", history.members.find((m) => m.accountId === b.id)?.from === "2098-06-10");
    await prisma.circleListenDay.deleteMany({ where: { OR: [{ accountId: a.id, date: preCircle }, { accountId: b.id, date: { in: ["2098-06-01", "2098-06-11"] } }] } });
    const renamed = await circleOne.PATCH(req(`/api/circles/${circle.id}`, "PATCH", tb, { name: "  Fajr   crew " }), circleParams);
    check("B, a member, renames it, tidied",
      renamed.status === 200 && (await getCircleBoard(a.id, circle.id, circleDay))?.name === "Fajr crew");
    const blank = await circleOne.PATCH(req(`/api/circles/${circle.id}`, "PATCH", tb, { name: "   " }), circleParams);
    check("a blank name is refused", blank.status === 400);
    // A's goal was set to 15 minutes above: 10 minutes is not it, 15 is.
    check("ten minutes under A's own 15-minute goal is no tick, for A or B",
      boardForB?.ranked.find((r) => r.accountId === a.id)?.metGoal === false && boardForB?.ranked.find((r) => r.accountId === b.id)?.metGoal === false);
    await prisma.circleListenDay.update({ where: { accountId_date: { accountId: a.id, date: circleDay } }, data: { secondsListened: 900 } });
    check("…and at fifteen the board says A met it",
      (await getCircleBoard(b.id, circle.id, circleDay))?.ranked.find((r) => r.accountId === a.id)?.metGoal === true);
    await prisma.circleListenDay.update({ where: { accountId_date: { accountId: a.id, date: circleDay } }, data: { secondsListened: 600 } });
    // Removing is for whoever started it (the owner's pick, Nov 29 2026).
    const bRemoves = await circleRemove.POST(req(`/api/circles/${circle.id}/remove`, "POST", tb, { accountId: a.id }), circleParams);
    check("B, who didn't start it, can't remove A", bRemoves.status === 403 && (await getCircleBoard(a.id, circle.id, circleDay)) !== null);
    const selfRemove = await circleRemove.POST(req(`/api/circles/${circle.id}/remove`, "POST", ta, { accountId: a.id }), circleParams);
    check("A can't remove themself that way", selfRemove.status === 400);
    const ownerRemoves = await circleRemove.POST(req(`/api/circles/${circle.id}/remove`, "POST", owner, { accountId: b.id }), circleParams);
    check("the owner, not in it, removes no one", ownerRemoves.status === 404 && (await getCircleBoard(b.id, circle.id, circleDay)) !== null);
    const aRemoves = await circleRemove.POST(req(`/api/circles/${circle.id}/remove`, "POST", ta, { accountId: b.id }), circleParams);
    check("A, who started it, removes B", aRemoves.status === 200 && (await getCircleBoard(b.id, circle.id, circleDay)) === null);
    const oldLink = await circleJoin.POST(req("/api/circles/join", "POST", tb, { code: circle.code }));
    check("…and the old invite no longer joins", oldLink.status === 404);
    const newCode = (await getCircleBoard(a.id, circle.id, circleDay))?.code;
    const back = await circleJoin.POST(req("/api/circles/join", "POST", tb, { code: newCode }));
    check("…but the new one does", newCode !== circle.code && back.status === 200);
    await circleLeave.POST(req(`/api/circles/${circle.id}/leave`, "POST", tb), { params: Promise.resolve({ id: circle.id }) });
    const outsider = await circleOne.PATCH(req(`/api/circles/${circle.id}`, "PATCH", tb, { name: "Taken over" }), circleParams);
    check("B, out of it, can't rename it",
      outsider.status === 404 && (await getCircleBoard(a.id, circle.id, circleDay))?.name === "Fajr crew");
    check("B leaves and can't read it again", (await getCircleBoard(b.id, circle.id, circleDay)) === null);
    check("…and A is still in it", (await getCircleBoard(a.id, circle.id, circleDay)) !== null);
    await circleLeave.POST(req(`/api/circles/${circle.id}/leave`, "POST", tb), { params: Promise.resolve({ id: circle.id }) });
    check("leaving twice changes nothing", (await prisma.circleMember.count({ where: { circleId: circle.id } })) === 1);
    await circleLeave.POST(req(`/api/circles/${circle.id}/leave`, "POST", ta), { params: Promise.resolve({ id: circle.id }) });
    check("the last one out takes the circle", (await prisma.circle.count({ where: { id: circle.id } })) === 0);
    await prisma.circleListenDay.deleteMany({ where: { accountId: a.id, date: circleDay } });

    // What Discover's feed noticed of A is A's: it shapes nobody else's feed.
    await clips.POST(req("/api/clips", "POST", ta, { trackId: track.id, kind: "heard" }));
    const tastes = await prisma.clipTaste.findMany({ where: { reciterId: followId, accountId: { in: [a.id, b.id] } } });
    check("A's clip taste is A's alone", tastes.length === 1 && tastes[0].accountId === a.id && tastes[0].heard === 1);
    // The same for the passage's theme (ClipThemeTaste), and a like is
    // counted for the theme alone: the reciter's count does not move.
    const surah = track.surahNumber;
    const themed = surah ? Array.from({ length: 286 }, (_, i) => i + 1).find((n) => themeOf(surah, n)) : undefined;
    if (surah && themed) {
      await clips.POST(req("/api/clips", "POST", ta, { trackId: track.id, kind: "liked", ayahFrom: themed, ayahTo: themed }));
      const themes = await prisma.clipThemeTaste.findMany({ where: { accountId: { in: [a.id, b.id] } } });
      check("A's theme taste is A's alone",
        themes.length === 1 && themes[0].accountId === a.id && themes[0].liked === 1 && themes[0].theme === themeOf(surah, themed),
        JSON.stringify(themes.map((t) => [t.theme, t.liked])));
      const after = await prisma.clipTaste.findMany({ where: { reciterId: followId, accountId: a.id } });
      check("…and a like leaves the reciter's count as it was", after.length === 1 && after[0].heard === 1 && after[0].skipped === 0);
      const none = await clips.POST(req("/api/clips", "POST", ta, { trackId: track.id, kind: "heard" }));
      check("a signal with no passage counts no theme",
        none.status === 200 && (await prisma.clipThemeTaste.count({ where: { accountId: a.id } })) === 1);
    } else {
      console.log("skip  theme taste: the local track's surah has no labelled ayah");
    }
    // A clip is listening, not a play: the day counts, the recitation's
    // resume point and play count don't move.
    const stateBefore = await prisma.trackState.findUnique({ where: { accountId_trackId: { accountId: a.id, trackId: track.id } } });
    const clipPlay = await plays.POST(req("/api/plays", "POST", ta, { trackId: track.id, event: "clip", elapsedSeconds: 15, localDate: "2026-11-20", accountId: a.id }));
    const stateAfter = await prisma.trackState.findUnique({ where: { accountId_trackId: { accountId: a.id, trackId: track.id } } });
    const day = await prisma.listenDay.findFirst({ where: { accountId: a.id, date: "2026-11-20" } });
    check("a clip counts toward A's day and leaves the recitation's state alone",
      clipPlay.status === 200 && (day?.secondsListened ?? 0) >= 15 && JSON.stringify(stateBefore) === JSON.stringify(stateAfter),
      `${clipPlay.status} ${day?.secondsListened}`);
    // A goal changed mid-day moves the circle day's goal with it (the
    // board's tick), unless that day was already met under the old one.
    await prisma.circleListenDay.upsert({
      where: { accountId_date: { accountId: a.id, date: circleToday() } },
      create: { accountId: a.id, date: circleToday(), secondsListened: 400, goalSeconds: 900 },
      update: { secondsListened: 400, goalSeconds: 900 },
    });
    const circleGoal = async () => (await prisma.circleListenDay.findUnique({ where: { accountId_date: { accountId: a.id, date: circleToday() } } }))?.goalSeconds;
    await goal.POST(req("/api/streak/goal", "POST", ta, { minutes: 5 }));
    check("a goal lowered mid-day lowers the circle day's goal", (await circleGoal()) === 300, String(await circleGoal()));
    await goal.POST(req("/api/streak/goal", "POST", ta, { minutes: 15 }));
    check("…and a circle day already met keeps the goal it was met under", (await circleGoal()) === 300, String(await circleGoal()));

    // Winning a streak back (lib/streak.ts, WinBack): a far date, so nothing
    // above is near it, and everything through the real handlers.
    {
      const T = "2098-06-11";
      const five = { goalSeconds: 300 };
      await goal.POST(req("/api/streak/goal", "POST", ta, { minutes: 5 }));
      const reset = async (todaySeconds: number) => {
        await prisma.listenDay.deleteMany({ where: { accountId: a.id, date: { startsWith: "2098-" } } });
        await prisma.listenDay.createMany({
          data: [
            ...[6, 5, 4, 3, 2].map((n) => ({ accountId: a.id, date: addDays(T, -n), secondsListened: 400, ...five })),
            ...(todaySeconds ? [{ accountId: a.id, date: T, secondsListened: todaySeconds, ...five }] : []),
          ],
        });
      };
      const tap = async () => {
        const res = await restore.POST(req("/api/streak/restore", "POST", ta, { localDate: T }));
        return { status: res.status, body: await res.json() };
      };
      const report = async () => {
        resetListeningGuard();
        const res = await plays.POST(req("/api/plays", "POST", ta, { trackId: track.id, event: "clip", elapsedSeconds: 30, localDate: T, accountId: a.id }));
        return (await res.json()).streakEarned as { streakDays: number; wonBack?: boolean } | undefined;
      };
      await reset(0);
      const taken = await tap();
      check("restore: taken on, and said back", taken.status === 200 && taken.body.view.winBack?.taken === true && !taken.body.streakEarned, JSON.stringify(taken.body.view?.winBack));
      check("restore: a second tap changes nothing", (await tap()).status === 200);
      const set = (secondsListened: number) => prisma.listenDay.update({ where: { accountId_date: { accountId: a.id, date: T } }, data: { secondsListened } });
      await set(285);
      check("restore: the goal alone is no moment while restoring", (await report()) === undefined);
      await set(585);
      const won = await report();
      check("restore: the double wins it, the missed day and today both counted", won?.streakDays === 7 && won.wonBack === true, JSON.stringify(won));
      check("restore: once", (await report()) === undefined);
      check("restore: nothing left to restore", (await tap()).status === 409);

      await reset(620);
      const atOnce = await tap();
      check("restore: what was listened before the tap counts", atOnce.body.streakEarned?.streakDays === 7 && atOnce.body.streakEarned.wonBack === true, JSON.stringify(atOnce.body.streakEarned));

      await reset(285);
      check("restore: not tapped, the goal is day one as ever", JSON.stringify(await report()) === JSON.stringify({ streakDays: 1 }));
      await set(620);
      check("restore: double listened but never tapped wins nothing", (await getStreak(a.id, T)).streakDays === 1);

      // Two phones report at once across the line: one of them celebrates.
      await reset(570);
      await tap();
      resetListeningGuard();
      const both = await Promise.all([15, 15].map((elapsedSeconds) =>
        plays.POST(req("/api/plays", "POST", ta, { trackId: track.id, event: "clip", elapsedSeconds, localDate: T, accountId: a.id })).then((r) => r.json())));
      check("restore: two phones at once, one moment", both.filter((r) => r.streakEarned?.wonBack).length === 1, JSON.stringify(both.map((r) => r.streakEarned)));

      // The goal lowered while restoring moves the double with it.
      await reset(0);
      await goal.POST(req("/api/streak/goal", "POST", ta, { minutes: 15, localDate: T }));
      await tap();
      await set(700);
      const lowered = await (await goal.POST(req("/api/streak/goal", "POST", ta, { minutes: 5, localDate: T }))).json();
      check("restore: a goal lowered past the double wins it there", lowered.streakEarned?.wonBack === true && lowered.streakEarned.streakDays === 7, JSON.stringify(lowered.streakEarned));
      const other = await restore.POST(req("/api/streak/restore", "POST", tb, { localDate: T }));
      check("restore: B has nothing of A's to restore", other.status === 409, String(other.status));
      await prisma.listenDay.deleteMany({ where: { accountId: a.id, date: { startsWith: "2098-" } } });
      await goal.POST(req("/api/streak/goal", "POST", ta, { minutes: 15 }));
    }

    // The same seconds are counted for circles on Central's day, whatever
    // date the phone gave (the owner, Dec 13 2026: one day for a circle).
    const circleDays = await prisma.circleListenDay.findMany({ where: { accountId: a.id }, select: { date: true, secondsListened: true } });
    check("…and counts for circles on Central's today, not the phone's date",
      (circleDays.find((d) => d.date === circleToday())?.secondsListened ?? 0) >= 15 && !circleDays.some((d) => d.date === "2026-11-20"),
      JSON.stringify(circleDays));

    // A tester never sees drafts, so can't heart one by id either.
    const source = await prisma.track.findUnique({ where: { id: track.id }, select: { reciterId: true } });
    const draft = await prisma.track.create({
      data: {
        reciterId: source!.reciterId,
        title: "test-accounts draft",
        audioUrl: "https://example.test/test-accounts-draft.mp3",
        sourceUrl: "https://example.test/test-accounts-draft",
        durationSeconds: 60,
        publishedAt: null,
      },
    });
    try {
      const asTester = await favorites.POST(req("/api/favorites", "POST", ta, { trackId: draft.id, favorite: true }));
      const asOwner = await favorites.POST(req("/api/favorites", "POST", owner, { trackId: draft.id, favorite: true }));
      check("a tester can't heart a draft; the owner can", asTester.status === 404 && asOwner.status === 200);
    } finally {
      await prisma.track.delete({ where: { id: draft.id } });
    }

    const ownerStateBefore = await prisma.trackState.findUnique({
      where: { accountId_trackId: { accountId: "owner", trackId: track.id } },
    });
    const today = "2099-01-01";
    // Each scenario's reports go in the same instant, which lib/listening-guard
    // refuses on purpose; this one starts with a full bucket.
    resetListeningGuard();
    await plays.POST(req("/api/plays", "POST", ta, { trackId: track.id, event: "start", localDate: today }));
    // Every report's write to the recitation is asked to send back its id
    // and nothing else: without a select, Postgres returns the whole row,
    // ayahTimings included (up to 81 KB on Al-Baqarah), four times a minute
    // per listener, and Neon's free plan counts every byte (Dec 8 2026).
    const trackWrite = prisma.track.update.bind(prisma.track);
    let reportSelect: unknown = "no write seen";
    (prisma.track as { update: unknown }).update = (args: Parameters<typeof trackWrite>[0]) => {
      reportSelect = args.select;
      return trackWrite(args);
    };
    await plays.POST(req("/api/plays", "POST", ta, {
      trackId: track.id, event: "progress", positionSeconds: 95, localDate: today, elapsedSeconds: 20,
    }));
    (prisma.track as { update: unknown }).update = trackWrite;
    check("a report's write to the recitation sends back only its id",
      JSON.stringify(reportSelect) === JSON.stringify({ id: true }), JSON.stringify(reportSelect));
    const stateA = await prisma.trackState.findUnique({
      where: { accountId_trackId: { accountId: a.id, trackId: track.id } },
    });
    const ownerStateAfter = await prisma.trackState.findUnique({
      where: { accountId_trackId: { accountId: "owner", trackId: track.id } },
    });
    const after = await prisma.track.findUnique({ where: { id: track.id }, select: { playCount: true } });
    check("A's play: A's resume point and play count", stateA?.resumePositionSeconds === 95 && stateA.playCount === 1);
    check("…the owner's place in it untouched",
      JSON.stringify(ownerStateBefore) === JSON.stringify(ownerStateAfter));
    check("…and it counts toward the recitation's popularity", after?.playCount === track.playCount + 1);
    const daysA = await prisma.listenDay.findMany({ where: { accountId: a.id, date: today } });
    const daysOwner = await prisma.listenDay.findMany({ where: { accountId: "owner", date: today } });
    check("…on A's streak, not the owner's", daysA.length === 1 && daysA[0].secondsListened === 20 && daysOwner.length === 0);

    // A page opened as the owner keeps reporting for a moment after the
    // cookie changes under it (the dev switch, or a tester's invite opened
    // in a browser that's playing). Its reports name the account it was
    // opened as; one that names somebody else is ignored, not credited.
    const stray = await plays.POST(req("/api/plays", "POST", ta, {
      trackId: track.id, event: "progress", positionSeconds: 777, localDate: "2099-01-02",
      elapsedSeconds: 20, accountId: "owner",
    }));
    const strayState = await prisma.trackState.findUnique({
      where: { accountId_trackId: { accountId: a.id, trackId: track.id } },
    });
    const strayDay = await prisma.listenDay.findMany({ where: { accountId: a.id, date: "2099-01-02" } });
    check("a report from a page opened as another account isn't credited",
      stray.status === 409 && strayState?.resumePositionSeconds !== 777 && strayDay.length === 0,
      `status ${stray.status}, position ${strayState?.resumePositionSeconds}, days ${strayDay.length}`);
    const own = await plays.POST(req("/api/plays", "POST", ta, {
      trackId: track.id, event: "progress", positionSeconds: 96, localDate: today, elapsedSeconds: 5, accountId: a.id,
    }));
    check("…and one naming the account it's sent as still is", own.status === 200);

    console.log("\n=== feedback ===");
    const note = (body: unknown) => feedback.POST(req("/api/feedback", "POST", ta, body));
    const said = await note({ kind: "reciter", message: "test-accounts: a reciter" });
    const kept = await prisma.feedback.findFirst({ where: { accountId: a.id, message: "test-accounts: a reciter" } });
    check("A's note is kept under A, with what it was about", said.status === 200 && kept?.kind === "reciter" && kept.fromName === a.name,
      `status ${said.status}, kind ${kept?.kind}`);
    const bare = await note({ message: "test-accounts: no kind" });
    const bareKept = await prisma.feedback.findFirst({ where: { accountId: a.id, message: "test-accounts: no kind" } });
    check("a note with no kind still arrives", bare.status === 200 && !!bareKept && bareKept.kind === null);
    const odd = await note({ kind: "everything", message: "test-accounts: odd kind" });
    check("a kind the sheet doesn't offer is refused", odd.status === 400
      && (await prisma.feedback.count({ where: { message: "test-accounts: odd kind" } })) === 0, `status ${odd.status}`);

    console.log("\n=== signing in with a code ===");
    const typed = formatInviteCode(a.inviteCode!).toLowerCase().replace("-", " ");
    const signIn = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.1" },
      body: JSON.stringify({ password: typed }),
    }));
    const cookie = signIn.headers.get("set-cookie") ?? "";
    check("A's code, typed loosely, signs in as A", signIn.status === 200 && cookie.includes(`.t.${a.id}.`));

    // The first invite sent to a real tester: the copied message was pasted
    // as one link, its second line percent-encoded onto the end of the code.
    const shown = formatInviteCode(a.inviteCode!);
    // The invite page's Join button: the tap that signs in and spends the link.
    const open = (tail: string, from: string) =>
      join.POST(new Request("http://localhost:3000/join/x/go", { method: "POST", headers: { "x-forwarded-for": from } }), {
        params: Promise.resolve({ code: tail }),
      });
    const longer = await open(`${shown}X`, "10.9.9.4");
    check("a ninth character is a different code, not A's",
      longer.headers.get("location") === "/login?error=invite", `went to ${longer.headers.get("location")}`);
    check("…and spends nothing of A's", (await prisma.account.findUnique({ where: { id: a.id } }))?.inviteLinkUsedAt === null);
    const glued = await open(`${shown}%0ACode:%20${shown}`, "10.9.9.3");
    check("A's link with the rest of the message glued on signs in as A",
      glued.headers.get("location") === "/joined" && (glued.headers.get("set-cookie") ?? "").includes(`.t.${a.id}.`),
      `went to ${glued.headers.get("location")}`);
    // The owner's ask, Nov 22 2026: an invite sent to a group chat was
    // everyone's. A link works once; the code goes on working.
    check("…and the link is spent", (await prisma.account.findUnique({ where: { id: a.id } }))?.inviteLinkUsedAt != null);
    const again = await open(shown, "10.9.9.5");
    check("A's link a second time signs nobody in",
      again.headers.get("location") === "/login?error=invite-used" && !(again.headers.get("set-cookie") ?? "").includes(SESSION_COOKIE),
      `went to ${again.headers.get("location")}`);
    const twice = await Promise.all([open(formatInviteCode(b.inviteCode!), "10.9.9.6"), open(formatInviteCode(b.inviteCode!), "10.9.9.7")]);
    check("two taps on B's link at once sign in one of them",
      twice.filter((r) => r.headers.get("location") === "/joined").length === 1, twice.map((r) => r.headers.get("location")).join(", "));
    const codeAfter = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.8" },
      body: JSON.stringify({ password: a.inviteCode }),
    }));
    check("A's code, typed, still signs in after the link is spent",
      codeAfter.status === 200 && (codeAfter.headers.get("set-cookie") ?? "").includes(`.t.${a.id}.`));
    await prisma.account.update({ where: { id: a.id }, data: { disabledAt: new Date() } });
    const refused = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.2" },
      body: JSON.stringify({ password: a.inviteCode }),
    }));
    check("switched off, the code no longer signs in", refused.status === 401);

    console.log("\n=== a group invite ===");
    // The owner's ask, Nov 27 2026: one link for the family, a name to tap
    // each. A name works once, and only for a member of that group.
    const d = await createTester("test-accounts D");
    const e = await createTester("test-accounts E");
    const stranger = await createTester("test-accounts F");
    const group = await createInviteGroup("test-accounts group", [d.id, e.id]);
    const tap = (who: string, from: string, code = group.code) => {
      const body = new FormData();
      body.set("who", who);
      return groupGo.POST(new Request("http://localhost:3000/g/x/go", { method: "POST", headers: { "x-forwarded-for": from }, body }), {
        params: Promise.resolve({ code: formatInviteCode(code) }),
      });
    };
    const asD = await tap(d.id, "10.9.10.1");
    check("tapping D's name signs in as D and greets them",
      asD.headers.get("location") === "/joined?greet=1" && (asD.headers.get("set-cookie") ?? "").includes(`.t.${d.id}.`),
      `went to ${asD.headers.get("location")}`);
    check("…and D's name shows as joined, E's doesn't",
      (await findInviteGroup(group.code))?.members.map((m) => `${m.first}:${m.joined}`).join(",") === "test-accounts:true,test-accounts:false");
    const dAgain = await tap(d.id, "10.9.10.2");
    check("D's name a second time signs nobody in",
      dAgain.headers.get("location") === `/g/${formatInviteCode(group.code)}` && !(dAgain.headers.get("set-cookie") ?? "").includes(SESSION_COOKIE));
    const asStranger = await tap(stranger.id, "10.9.10.3");
    check("the group's link can't sign in a tester outside it",
      asStranger.headers.get("location") === "/login?error=invite" && !(asStranger.headers.get("set-cookie") ?? "").includes(SESSION_COOKIE)
        && (await prisma.account.findUnique({ where: { id: stranger.id } }))?.inviteLinkUsedAt === null);
    const wrongGroup = await tap(e.id, "10.9.10.4", "ZZZZZZZZ");
    check("a wrong group code signs nobody in", wrongGroup.headers.get("location") === "/login?error=invite");

    console.log("\n=== an open link ===");
    // The Instagram launch, Dec 9 2026: one link, a first name and last
    // initial typed, capped at its spots.
    check("names are made as friends see them",
      openName(" farah ", "d") === "Farah D." && openName("Abdur-Rahman", "s.") === "Abdur-Rahman S." && openName("عائشة", "م") === "عائشة م.");
    check("…and junk is refused",
      openName("", "D") === null && openName("Farah", "") === null && openName("Farah", "DD") === null
        && openName("<b>", "D") === null && openName("https://x.co", "D") === null && openName("a".repeat(30), "D") === null);
    // Spots count everyone on Layl (the owner, Dec 9 2026), so two left here.
    const openGroup = await createInviteGroup("test-accounts open", [], (await listenersOnLayl()) + 2);
    const joinOpen = (f: string, l: string, from: string) => {
      const body = new FormData();
      body.set("f", f);
      body.set("l", l);
      return groupGo.POST(new Request("http://localhost:3000/g/x/go", { method: "POST", headers: { "x-forwarded-for": from }, body }), {
        params: Promise.resolve({ code: formatInviteCode(openGroup.code) }),
      });
    };
    const openBack = `/g/${formatInviteCode(openGroup.code)}`;
    const bad = await joinOpen("<script>", "D", "10.9.12.1");
    check("a bad name goes back to the boxes, nobody made",
      bad.headers.get("location") === `${openBack}?error=name` && (await prisma.account.count({ where: { inviteGroupId: openGroup.id } })) === 0);
    const one = await joinOpen("test-accounts", "o", "10.9.12.2");
    const oneAcc = await prisma.account.findFirst({ where: { inviteGroupId: openGroup.id } });
    check("Join makes a listener named as typed, signed in and greeted",
      one.headers.get("location") === "/joined?greet=1" && oneAcc?.name === "Test-accounts O." && oneAcc.role === "listener"
        && oneAcc.inviteLinkUsedAt !== null && (one.headers.get("set-cookie") ?? "").includes(`.t.${oneAcc.id}.`));
    check("the open page lists nobody and counts down", (await findInviteGroup(openGroup.code))?.members.length === 0
      && (await findInviteGroup(openGroup.code))?.spotsLeft === 1);
    const both = await Promise.all([joinOpen("test-accounts", "p", "10.9.12.3"), joinOpen("test-accounts", "q", "10.9.12.4")]);
    check("two taps on the last spot: exactly one gets it",
      both.filter((r) => r.headers.get("location") === "/joined?greet=1").length === 1
        && (await prisma.account.count({ where: { inviteGroupId: openGroup.id } })) === 2);
    const late = await joinOpen("test-accounts", "r", "10.9.12.5");
    check("full: nobody made, back to the page", late.headers.get("location") === openBack
      && (await findInviteGroup(openGroup.code))?.spotsLeft === 0);
    const big = await createInviteGroup("test-accounts open big", [], (await listenersOnLayl()) + 10);
    const spam = [];
    for (let i = 0; i < 4; i++) {
      const body = new FormData();
      body.set("f", "test-accounts");
      body.set("l", "s");
      spam.push(await groupGo.POST(new Request("http://localhost:3000/g/x/go", { method: "POST", headers: { "x-forwarded-for": "10.9.12.9" }, body }), {
        params: Promise.resolve({ code: formatInviteCode(big.code) }),
      }));
    }
    check("one address makes three a day, not more",
      spam[3].headers.get("location") === "/login?error=limited" && (await prisma.account.count({ where: { inviteGroupId: big.id } })) === 3);
    const eCode = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.10.5" },
      body: JSON.stringify({ password: d.inviteCode }),
    }));
    check("D's code still signs in after the name is taken", eCode.status === 200);

    console.log("\n=== joining from a friend's circle link ===");
    const friends = await createTester("test-accounts F");
    const tf = await createSessionToken("listener", friends.id);
    const friendsCircle = (await (await circles.POST(req("/api/circles", "POST", tf, { name: "test-accounts friends" }))).json()) as { id: string; code: string };
    const link = `/c/${formatInviteCode(friendsCircle.code)}`;
    for (const who of [["stranger", null], ["switched-off tester", await createSessionToken("listener", "gone")]] as const) {
      check(`the proxy lets a ${who[0]} open a circle's link`, (await through(link, "GET", who[1])).next);
      check(`…and tap its button`, (await through(`${link}/go`, "POST", who[1])).next);
    }
    check("…but a circle's board still needs a sign-in", !(await through(`/circles/${friendsCircle.id}`, "GET", null)).next);
    const tapCircle = (from: string, fields: Record<string, string>, o: { code?: string; token?: string; site?: string } = {}) => {
      const body = new FormData();
      for (const [k, v] of Object.entries(fields)) body.set(k, v);
      const code = formatInviteCode(o.code ?? friendsCircle.code);
      return circleGo.POST(
        new Request(`http://localhost:3000/c/${code}/go`, {
          method: "POST",
          headers: {
            "x-forwarded-for": from,
            ...(o.token ? { cookie: `${SESSION_COOKIE}=${o.token}` } : {}),
            ...(o.site ? { "sec-fetch-site": o.site } : {}),
          },
          body,
        }),
        { params: Promise.resolve({ code }) },
      );
    };
    const newcomers = () => prisma.account.count({ where: { name: { startsWith: "Test-accounts" } } });
    const members = () => prisma.circleMember.count({ where: { circleId: friendsCircle.id } });
    const nameOf = (i: string) => ({ f: "test-accounts", l: i });
    const before = await newcomers();

    const badName = await tapCircle("10.9.20.1", { f: "<b>", l: "n" });
    check("a bad name goes back to the boxes, nobody made",
      badName.headers.get("location") === `${link}?error=name` && (await newcomers()) === before);
    const foreign = await tapCircle("10.9.20.2", nameOf("x"), { site: "cross-site" });
    check("another site's form makes nobody", (await newcomers()) === before && !foreign.headers.get("set-cookie"));
    const dead = await tapCircle("10.9.20.3", nameOf("z"), { code: "ZZZZZZZZ" });
    check("a dead code makes nobody", (await newcomers()) === before && !dead.headers.get("set-cookie"));

    const n = await tapCircle("10.9.20.4", nameOf("n"));
    const newcomer = await prisma.account.findFirst({ where: { name: "Test-accounts N." } });
    const nt = (n.headers.get("set-cookie") ?? "").match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
    const ntoken = nt ? decodeURIComponent(nt) : "";
    check("a newcomer gets an account, is signed in and greeted",
      !!newcomer && ntoken.includes(`.t.${newcomer.id}.`) && n.headers.get("location") === "/joined?greet=1",
      `${n.status} ${n.headers.get("location")}`);
    check("…and is in the circle", (await members()) === 2);
    check("…with their link already used", !!newcomer?.inviteLinkUsedAt);
    const nApp = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.20.5" },
      body: JSON.stringify({ password: newcomer?.inviteCode }),
    }));
    check("…and their code signs the Home Screen app in", nApp.status === 200);

    const count = await newcomers();
    const resent = await tapCircle("10.9.20.4", nameOf("n"), { token: ntoken });
    check("Back and Join again goes to the board, no second account",
      resent.headers.get("location") === `/circles/${friendsCircle.id}` && (await newcomers()) === count && (await members()) === 2);
    const known = await tapCircle("10.9.20.6", nameOf("q"), { token: tb });
    check("someone already on Layl joins as themself",
      known.headers.get("location") === `/circles/${friendsCircle.id}` && (await newcomers()) === count && (await members()) === 3);

    const pasted = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.20.7" },
      body: JSON.stringify({ password: friendsCircle.code }),
    }));
    const pastedBody = (await pasted.json()) as { goto?: string };
    check("a circle's code in the sign-in boxes leads to its page, signing no one in",
      pastedBody.goto === link && !pasted.headers.get("set-cookie"), JSON.stringify(pastedBody));

    // The last place in the circle, two phones at once.
    for (let i = await members(); i < 7; i++) {
      const filler = await createTester(`test-accounts filler ${i}`);
      await prisma.circleMember.create({ data: { circleId: friendsCircle.id, accountId: filler.id } });
    }
    const atSeven = await newcomers();
    const race = await Promise.all([tapCircle("10.9.20.8", nameOf("r")), tapCircle("10.9.20.9", nameOf("s"))]);
    check("two taps on the last place make one member",
      (await members()) === 8 && (await newcomers()) === atSeven + 1 && race.filter((r) => r.headers.get("set-cookie")).length === 1,
      `${await members()} members`);
    const fullTap = await tapCircle("10.9.20.10", nameOf("t"));
    check("a full circle makes nobody", fullTap.headers.get("location") === link && (await newcomers()) === atSeven + 1);
    const fullKnown = await tapCircle("10.9.20.11", nameOf("t"), { token: ta });
    check("…and takes no one already on Layl either", fullKnown.headers.get("location") === link && (await members()) === 8);
    // One switched off is on no board, so holds no place (Dec 22 2026).
    const filler = await prisma.circleMember.findFirstOrThrow({ where: { circleId: friendsCircle.id, account: { name: { startsWith: "test-accounts filler" } } } });
    await prisma.account.update({ where: { id: filler.accountId }, data: { disabledAt: new Date() } });
    const freed = await circleInvite(friendsCircle.code);
    check("someone switched off gives up their place", freed?.full === false && freed.names.length === 7, `${freed?.names.length} named`);
    const intoFreed = await tapCircle("10.9.20.14", nameOf("u"));
    check("…which someone else can take", Boolean(intoFreed.headers.get("set-cookie")) && (await circleInvite(friendsCircle.code))?.names.length === 8);
    // The same for someone already on Layl, by link and by typed code.
    const known2 = await createTester("test-accounts filler known");
    const tk = await createSessionToken("listener", known2.id);
    const joinByCode = () => circleJoin.POST(req("/api/circles/join", "POST", tk, { code: friendsCircle.code }));
    check("full, the code refuses someone already on Layl", (await joinByCode()).status === 409);
    const another = await prisma.circleMember.findFirstOrThrow({ where: { circleId: friendsCircle.id, account: { disabledAt: null, name: { startsWith: "test-accounts filler" } } } });
    await prisma.account.update({ where: { id: another.accountId }, data: { disabledAt: new Date() } });
    check("a place freed again, the code takes them", (await joinByCode()).ok);
    await prisma.circleMember.deleteMany({ where: { circleId: friendsCircle.id, accountId: known2.id } });
    const byLink = await tapCircle("10.9.20.16", nameOf("w"), { token: tk });
    check("and so does the link", byLink.headers.get("location") === `/circles/${friendsCircle.id}`);
    const ninth = await tapCircle("10.9.20.15", nameOf("v"));
    check("…and then it is full again", ninth.headers.get("location") === link && !ninth.headers.get("set-cookie"));

    // Layl full: fill to the cap, then a circle with room.
    const roomy = (await (await circles.POST(req("/api/circles", "POST", tb, { name: "test-accounts roomy" }))).json()) as { id: string; code: string };
    const short = LAYL_SPOTS - (await listenersOnLayl());
    if (short > 0) {
      await prisma.account.createMany({ data: Array.from({ length: short }, (_, i) => ({ name: `test-accounts cap ${i}`, role: "listener" })) });
    }
    const atCap = await newcomers();
    const capped = await tapCircle("10.9.20.12", nameOf("u"), { code: roomy.code });
    check(`at ${LAYL_SPOTS} on Layl a circle link makes nobody`,
      capped.headers.get("location") === `/c/${formatInviteCode(roomy.code)}` && (await newcomers()) === atCap);
    const knownAtCap = await tapCircle("10.9.20.13", nameOf("u"), { code: roomy.code, token: ta });
    check("…while someone already on Layl still joins", knownAtCap.headers.get("location") === `/circles/${roomy.id}`);
    await prisma.account.deleteMany({ where: { name: { startsWith: "test-accounts cap " } } });

    // Removed from a circle: the link they hold is dead.
    await circleRemove.POST(req(`/api/circles/${friendsCircle.id}/remove`, "POST", tf, { accountId: b.id }), { params: Promise.resolve({ id: friendsCircle.id }) });
    const atRemoved = await newcomers();
    const stale = await tapCircle("10.9.20.14", nameOf("v"));
    check("after a removal the old link makes nobody", !stale.headers.get("set-cookie") && (await newcomers()) === atRemoved);

    const spamCircle = (await (await circles.POST(req("/api/circles", "POST", ta, { name: "test-accounts spam" }))).json()) as { code: string };
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) last = await tapCircle("10.9.20.99", { f: "test-accounts", l: "w" }, { code: "ZZZZZZZZ" });
    check("one address makes ten a day, not more", last?.headers.get("location") === "/login?error=limited" && !!spamCircle.code);
    await prisma.circle.deleteMany({ where: { name: { startsWith: "test-accounts" } } });

    console.log("\n=== a tester deleting their own data ===");
    // C has one of everything kept under an account, then removes themself.
    const c = await createTester("test-accounts C");
    const tc = await createSessionToken("listener", c.id);
    await favorites.POST(req("/api/favorites", "POST", tc, { trackId: track.id, favorite: true }));
    await playlists.POST(req("/api/playlists", "POST", tc, { name: "C's" }));
    await follows.POST(req("/api/follows", "POST", tc, { reciterId: followId, follow: true }));
    await plays.POST(req("/api/plays", "POST", tc, {
      trackId: track.id, event: "start", positionSeconds: 5, localDate: "2099-01-02", elapsedSeconds: 10, accountId: c.id,
    }));
    await prisma.feedback.create({ data: { accountId: c.id, fromName: "test-accounts C", message: "to be deleted" } });
    await circles.POST(req("/api/circles", "POST", tc, { name: "test-accounts C's circle" }));
    await prisma.linkRequest.create({ data: { accountId: c.id, sourceUrl: "https://example.test/test-accounts-c" } });
    const held = async (id: string) =>
      (await prisma.favorite.count({ where: { accountId: id } })) +
      (await prisma.playlist.count({ where: { accountId: id } })) +
      (await prisma.reciterFollow.count({ where: { accountId: id } })) +
      (await prisma.clipThemeTaste.count({ where: { accountId: id } })) +
      (await prisma.listenDay.count({ where: { accountId: id } })) +
      (await prisma.trackState.count({ where: { accountId: id } })) +
      (await prisma.feedback.count({ where: { accountId: id } })) +
      (await prisma.linkRequest.count({ where: { accountId: id } })) +
      (await prisma.circleMember.count({ where: { accountId: id } }));
    await prisma.clipThemeTaste.create({ data: { accountId: c.id, theme: "stories", liked: 1 } });
    const heldBefore = await held(c.id);
    const othersHeld = [await held(b.id), await held("owner")];
    const gone = await removeSelf.POST(req("/api/account/delete", "POST", tc));
    check("C had something of every kind to lose", heldBefore >= 9, `${heldBefore} rows`);
    check("Delete my data answers and clears the sign-in", gone.status === 200 && (gone.headers.get("set-cookie") ?? "").includes(`${SESSION_COOKIE}=;`));
    check("C's account is gone", (await prisma.account.count({ where: { id: c.id } })) === 0);
    check("…and every row kept under it, feedback included", (await held(c.id)) === 0, `${await held(c.id)} left`);
    check("…and the circle only C was in", (await prisma.circle.count({ where: { name: "test-accounts C's circle" } })) === 0);
    check("…and nothing left behind with C's name on it", (await prisma.feedback.count({ where: { fromName: "test-accounts C" } })) === 0);
    check("B's and the owner's rows are exactly as many as before",
      JSON.stringify([await held(b.id), await held("owner")]) === JSON.stringify(othersHeld));
    check("the deleted sign-in no longer gets through", !(await through("/api/playlists", "GET", tc)).next);
    const ownerTry = await removeSelf.POST(req("/api/account/delete", "POST", owner));
    check("the owner's account can't be deleted this way", ownerTry.status === 403 && (await prisma.account.count({ where: { id: "owner" } })) === 1);

    console.log("\n=== the tutorial account ===");
    // The owner's ask, Nov 27 2026: one code that opens first-open as a new
    // tester sees it, every time, on a real phone.
    const t = await createTester("test-accounts T");
    await prisma.account.update({ where: { id: t.id }, data: { resetsOnSignIn: true, avatar: "emblem:crescent:gold", dailyGoalSeconds: 900 } });
    const tt = await createSessionToken("listener", t.id);
    await favorites.POST(req("/api/favorites", "POST", tt, { trackId: track.id, favorite: true }));
    await playlists.POST(req("/api/playlists", "POST", tt, { name: "T's" }));
    await follows.POST(req("/api/follows", "POST", tt, { reciterId: followId, follow: true }));
    await plays.POST(req("/api/plays", "POST", tt, {
      trackId: track.id, event: "start", positionSeconds: 5, localDate: "2099-01-02", elapsedSeconds: 10, accountId: t.id,
    }));
    await prisma.feedback.create({ data: { accountId: t.id, fromName: "test-accounts T", message: "to be reset" } });
    await circles.POST(req("/api/circles", "POST", tt, { name: "test-accounts T's circle" }));
    const tHeld = await held(t.id);
    const beside = [await held(b.id), await held("owner")];
    const bBefore = await prisma.account.findUnique({ where: { id: b.id } });
    const tIn = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.11.1" },
      body: JSON.stringify({ password: t.inviteCode }),
    }));
    const tAfter = await prisma.account.findUnique({ where: { id: t.id } });
    check("T had something of every kind before signing in", tHeld >= 7, `${tHeld} rows`);
    check("T's code signs in as T", tIn.status === 200 && (tIn.headers.get("set-cookie") ?? "").includes(`.t.${t.id}.`));
    check("…with every row under T gone", (await held(t.id)) === 0, `${await held(t.id)} left`);
    check("…no picture, so first-open runs, and the goal back to 5 min",
      tAfter?.avatar === null && tAfter?.dailyGoalSeconds === 300);
    check("…the same code and still flagged", tAfter?.inviteCode === t.inviteCode && tAfter?.resetsOnSignIn === true);
    check("…and the circle only T was in", (await prisma.circle.count({ where: { name: "test-accounts T's circle" } })) === 0);
    const bIn = await login.POST(new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.11.2" },
      body: JSON.stringify({ password: b.inviteCode }),
    }));
    const bAfter = await prisma.account.findUnique({ where: { id: b.id } });
    check("an ordinary tester's code signs in and resets nothing", bIn.status === 200
      && JSON.stringify([await held(b.id), await held("owner")]) === JSON.stringify(beside)
      && bAfter?.avatar === bBefore?.avatar);
    await prisma.account.update({ where: { id: t.id }, data: { avatar: "initial::sand" } });
    const tLink = await open(formatInviteCode(t.inviteCode!), "10.9.11.3");
    check("T's link works again after use, and resets the same way",
      tLink.headers.get("location") === "/joined" && (await prisma.account.findUnique({ where: { id: t.id } }))?.avatar === null);
    const tLink2 = await open(formatInviteCode(t.inviteCode!), "10.9.11.4");
    check("…every time", tLink2.headers.get("location") === "/joined");
  } finally {
    await prisma.account.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    // C removes themself in the test; this is for a run that stopped before that.
    await prisma.feedback.deleteMany({ where: { fromName: { startsWith: "test-accounts" } } });
    await prisma.circle.deleteMany({ where: { name: { startsWith: "test-accounts" } } });
    await prisma.inviteGroup.deleteMany({ where: { name: { startsWith: "test-accounts" } } });
    // An open link's joiners are named "Test-accounts O.", capitalised.
    await prisma.account.deleteMany({ where: { name: { startsWith: "test-accounts", mode: "insensitive" } } });
    await prisma.track.update({
      where: { id: track.id },
      data: { playCount: track.playCount, lastPlayedAt: track.lastPlayedAt },
    });
    const left = await prisma.account.count({ where: { name: { startsWith: "test-accounts", mode: "insensitive" } } });
    const orphans = await prisma.listenDay.count({ where: { date: { in: ["2099-01-01", "2099-01-02"] } } });
    check("cleanup: no test accounts or days left", left === 0 && orphans === 0);
    await prisma.$disconnect();
  }

  console.log(failures === 0 ? "\nall account checks passed" : `\n${failures} FAILING`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main();
