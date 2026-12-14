/**
 * A circle's board as numbers (lib/circle-sky.ts): the ranking, where each
 * star sits, and the invite text. Who may read a board is `pnpm
 * test:accounts`; this is what the board then draws.
 */
import { circleDateOf, circleToday } from "@/lib/circle-day";
import {
  circleCodeFrom,
  circleRowLine,
  circleLink,
  circleMessage,
  labelPlaces,
  labelWidth,
  minutesOf,
  rankStandings,
  skyName,
  skyPlaces,
  type Standing,
  weekStandings,
  weekDayKeys,
  weekStartKey,
  withLiveSeconds,
  yToPx,
} from "@/lib/circle-sky";
import { knownTodaySeconds, noteTodaySeconds } from "@/lib/today-listening";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const p = (accountId: string, name: string, seconds: number): Standing => ({ accountId, name, role: "listener", avatar: null, seconds, weekSeconds: seconds, weekDays: [seconds], metGoal: seconds >= 300, isNew: false });
const people = [p("y", "Yusuf", 1560), p("a", "Abdullah", 2520), p("m", "Musa", 1140), p("me", "Farhan", 190), p("b", "Bilal", 0)];
const ranked = rankStandings(people, "me");

check("most minutes first", ranked.map((r) => r.accountId).join() === "a,y,m,me,b", ranked.map((r) => r.accountId).join());
check("you are marked", ranked.find((r) => r.me)?.accountId === "me");
const tied = rankStandings([p("x", "Xa", 125), p("z", "Za", 170), p("w", "Wa", 60)], "w");
check("the same minutes on screen share a place", tied[0].rank === 1 && tied[1].rank === 1 && tied[2].rank === 3, JSON.stringify(tied.map((t) => t.rank)));
check("minutes are whole and never negative", minutesOf(119) === 1 && minutesOf(-5) === 0);

const goal = 300;
const { stars, goalY } = skyPlaces(ranked, goal);
const y = (id: string) => stars.find((s) => s.accountId === id)!.y;
check("more minutes sit higher", y("a") > y("y") && y("y") > y("m") && y("m") > y("me") && y("me") > y("b"));
check("over the goal is above its line, under it below", y("m") > goalY && y("me") < goalY);
check("the leader is gold, you are green, nobody-yet is dark",
  stars.find((s) => s.accountId === "a")!.kind === "lead" && stars.find((s) => s.accountId === "me")!.kind === "me" && stars.find((s) => s.accountId === "b")!.kind === "dark");
check("every star is inside the sky", stars.every((s) => s.y >= 0 && s.y <= 1 && s.x > 0 && s.x < 1));
const xs = stars.map((s) => s.x);
check("neighbours in the ranking sit apart", xs.slice(1).every((x, i) => Math.abs(x - xs[i]) >= 0.18), xs.join());

const quiet = skyPlaces(rankStandings([p("me", "Farhan", 360)], "me"), goal);
check("one quiet five minutes is not the top of an empty sky", quiet.stars[0].y < 0.75, String(quiet.stars[0].y));
const nobody = skyPlaces(rankStandings([p("me", "Farhan", 0), p("b", "Bilal", 0)], "me"), goal);
check("with nobody listening, there is no leader", nobody.stars.every((s) => s.kind !== "lead"));


// Labels: nothing written over anything else, on boards that crowd them.
// The first is the owner's screenshot (Nov 24 2026): Haaris A. at 7 minutes
// against a 5-minute goal had his name written through YOUR 5 MIN GOAL.
function labelClash(people: Standing[], goalSec: number, width: number): string {
  const r = rankStandings(people, people[0].accountId);
  const sky = skyPlaces(r, goalSec);
  const goalText = `YOUR ${Math.round(goalSec / 60)} MIN GOAL`;
  const { labels, goal: g } = labelPlaces(
    sky.stars,
    r.map((x) => ({ accountId: x.accountId, width: labelWidth(x.me ? "You" : skyName(x.name, r.length), minutesOf(x.seconds) ? `${minutesOf(x.seconds)}m` : "") })),
    sky.goalY,
    Math.ceil(goalText.length * 8.4),
    width,
  );
  const lineY = yToPx(sky.goalY);
  const boxes = labels.map((l) => ({ id: l.accountId, x: l.left, y: l.top, w: l.width, h: 16 }));
  const hit = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
  for (const st of sky.stars) {
    const cx = st.x * width, cy = yToPx(st.y);
    if (hit(g.box, { x: cx - st.size / 2, y: cy - st.size / 2, w: st.size, h: st.size })) return `goal label on ${st.accountId}'s star`;
  }
  for (const b of boxes) {
    if (b.x < 0 || b.x + b.w > width) return `${b.id} off the edge`;
    if (hit(b, g.box)) return `${b.id} on the goal label`;
    if (hit(b, { x: 20, y: lineY - 2, w: width - 40, h: 4 })) return `${b.id} struck through by the goal line`;
    for (const c of boxes) if (c !== b && hit(b, c)) return `${b.id} on ${c.id}`;
  }
  return "";
}
const boards: [string, Standing[], number][] = [
  ["the screenshot: one just over the goal", [p("me", "Farhan", 900), p("h", "Haaris A.", 420)], 300],
  ["everyone at the goal", ["a", "b", "c", "d", "e", "f"].map((id) => p(id, `Member ${id.toUpperCase()}.`, 300)), 300],
  ["twelve members, two minutes apart", Array.from({ length: 12 }, (_, i) => p(`m${i}`, `Abdulrahman ${i}`, 240 + i * 120)), 300],
  ["twelve with nobody listening", Array.from({ length: 12 }, (_, i) => p(`z${i}`, `Muhammad Ibrahim ${i}`, 0)), 300],
  ["long names at the edges", [p("me", "Farhan", 3600), p("l1", "Abdullah Abualnaja Senior", 3500), p("l2", "Muhammad Al-Hassan", 1900), p("l3", "Sulaiman Ahmed Raza", 1800)], 600],
];
// The iPhones current iOS runs on: SE/mini 375, 390, 402, Pro Max 430.
for (const width of [375, 390, 402, 430]) {
  for (const [label, people, goalSec] of boards) {
    const clash = labelClash(people, goalSec, width);
    check(`labels clear at ${width}px: ${label}`, !clash, clash);
  }
}
// One day for every circle, Central's (the owner, Dec 13 2026), wherever the
// phone is: 9 AM Monday in India is still Sunday evening on the board.
check("a Monday morning in India is the circles' Sunday", circleDateOf(new Date("2026-12-14T03:30:00Z")) === "2026-12-13", circleDateOf(new Date("2026-12-14T03:30:00Z")));
check("Central's own midnight turns the day", circleDateOf(new Date("2026-12-14T05:59:00Z")) === "2026-12-13" && circleDateOf(new Date("2026-12-14T06:00:00Z")) === "2026-12-14");
check("…an hour earlier by UTC in summer", circleDateOf(new Date("2026-07-01T05:00:00Z")) === "2026-07-01" && circleDateOf(new Date("2026-07-01T04:59:00Z")) === "2026-06-30");
check("today is that day", circleToday(new Date("2026-12-14T03:30:00Z")) === "2026-12-13");

// The week (the owner, Dec 13 2026): Sunday to Saturday. It was Saturday to
// Friday from Dec 4. Dec 6 2026 is a Sunday, Dec 12 a Saturday.
check("a Sunday starts its own week", weekStartKey("2026-12-06") === "2026-12-06", weekStartKey("2026-12-06"));
check("a Saturday belongs to the Sunday before", weekStartKey("2026-12-12") === "2026-12-06", weekStartKey("2026-12-12"));
check("a Wednesday too", weekStartKey("2026-12-09") === "2026-12-06", weekStartKey("2026-12-09"));
check("a week crosses a month and a year", weekStartKey("2027-01-01") === "2026-12-27", weekStartKey("2027-01-01"));
// Day by day: one column per day so far, Sunday first.
check("a Sunday is one day", weekDayKeys("2026-12-06").join() === "2026-12-06", weekDayKeys("2026-12-06").join());
check("a Friday is six days, Sunday first", weekDayKeys("2026-12-11").join() === "2026-12-06,2026-12-07,2026-12-08,2026-12-09,2026-12-10,2026-12-11", weekDayKeys("2026-12-11").join());
check("a Saturday is the whole week", weekDayKeys("2026-12-12").length === 7 && weekDayKeys("2026-12-12")[6] === "2026-12-12", weekDayKeys("2026-12-12").join());
check("days cross a year", weekDayKeys("2027-01-01").join() === "2026-12-27,2026-12-28,2026-12-29,2026-12-30,2026-12-31,2027-01-01", weekDayKeys("2027-01-01").join());
// Bilal missed two days and caught up: today he leads, the week he is near the top.
const wk = [
  { ...p("me", "Farhan", 720), weekSeconds: 5820 },
  { ...p("a", "Amina", 0), weekSeconds: 5580 },
  { ...p("b", "Bilal", 3720), weekSeconds: 5220 },
];
const today = rankStandings(wk, "me");
const week = rankStandings(weekStandings(wk), "me");
check("the week is ranked on the week's minutes", week.map((r) => r.accountId).join() === "me,a,b" && today[0].accountId === "b", week.map((r) => r.accountId).join());
check("the week shows no goal met", week.every((r) => !r.metGoal) && today.some((r) => r.metGoal));
const weekSky = skyPlaces(week, 300, { week: true });
check("the week's stars are never sized by a goal", weekSky.stars.filter((s) => s.kind === "lit").every((s) => s.size === 9));

check("a long name is cut", skyName("Abdullah Abualnaja Senior") === "Abdullah Ab…", skyName("Abdullah Abualnaja Senior"));

const link = circleLink("https://laylapp.duckdns.org", "FCAYF4CX");
check("links carry the name to hand out, the code in groups", link === "https://layl-app.duckdns.org/c/FCAY-F4CX", link);
const msg = circleMessage("The brothers", link);
check("the invite opens with a sentence, not a scheme", !/^\S+:/.test(msg) && msg.includes(link));

check("a pasted invite gives the link's code, not the circle's eight-letter name", circleCodeFrom(msg) === "FCAY-F4CX", circleCodeFrom(msg));
check("a typed code is passed as typed", circleCodeFrom(" fcay f4cx ") === "fcay f4cx");

// Home's row (components/circle-rows.tsx): a place only once you have listened.
check("before you listen, the row counts who has", circleRowLine({ count: 5, listened: 3, rank: 4, meListened: false }) === "3 of 5 listened today");
check("after you listen, your place", circleRowLine({ count: 5, listened: 4, rank: 2, meListened: true }) === "You're 2nd of 5 today");
check("nobody yet is not a place", circleRowLine({ count: 5, listened: 0, rank: 1, meListened: false }) === "No one has listened yet");
check("alone, invite", circleRowLine({ count: 1, listened: 1, rank: 1, meListened: true }) === "Just you · Invite friends");
check("places read as places", circleRowLine({ count: 12, listened: 12, rank: 11, meListened: true }) === "You're 11th of 12 today");

// Your own row live (withLiveSeconds, the owner Dec 12 2026: a friend saw
// himself 2nd after passing). Board read with you at 20 min, Yusuf at 21.
{
  const read = rankStandings([p("y", "Yusuf", 21 * 60), p("me", "Farhan", 20 * 60 + 30)], "me");
  check("as read, you are 2nd", read.find((r) => r.me)?.rank === 2);
  const live = withLiveSeconds(read, 22 * 60 + 5);
  const me = live.today.find((r) => r.me)!;
  check("counted on, you pass them", me.rank === 1 && live.today[0].me, JSON.stringify(live.today.map((r) => [r.name, r.rank])));
  check("the week counts it too", live.week[0].me && live.week.find((r) => r.me)!.seconds === 22 * 60 + 5, JSON.stringify(live.week.map((r) => [r.name, r.seconds])));
  check("today's day of the week counts it", me.weekDays[me.weekDays.length - 1] === 22 * 60 + 5);
  check("the tick stays the server's", me.metGoal === read.find((r) => r.me)!.metGoal);
  check("never below the server's figure", withLiveSeconds(read, 60).today.find((r) => r.me)!.seconds === 20 * 60 + 30);
  check("nothing live, the board as read", withLiveSeconds(read, null).today.map((r) => r.accountId).join() === "y,me");
  check("others are untouched", live.today.find((r) => !r.me)!.seconds === 21 * 60);
}

// Today's total on the phone (lib/today-listening.ts): the largest the server
// gave for the day, whatever order the answers land in.
noteTodaySeconds("2026-12-12", 300);
noteTodaySeconds("2026-12-12", 285);
check("a late answer never lowers today", knownTodaySeconds("2026-12-12") === 300, String(knownTodaySeconds("2026-12-12")));
noteTodaySeconds("2026-12-13", 15);
check("a new day starts from its own", knownTodaySeconds("2026-12-13") === 15 && knownTodaySeconds("2026-12-12") === 0);
noteTodaySeconds("2026-12-12", 900);
check("yesterday's answer arriving late is ignored", knownTodaySeconds("2026-12-13") === 15);

console.log(failures === 0 ? "\nall circle checks passed" : `\n${failures} FAILING`);
process.exitCode = failures === 0 ? 0 : 1;
