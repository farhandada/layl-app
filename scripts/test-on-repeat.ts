/**
 * On repeat ranks this month's plays, topped up from lately
 * (lib/on-repeat.ts). The owner, Dec 16 2026: the tiles were recitations
 * they hadn't played in a while, because the ranking was all-time.
 *
 *   pnpm test:on-repeat
 */
import { carriedWeight, onRepeatMonths, onRepeatOrder, RECENT_DAYS } from "../lib/on-repeat";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}
const NOW = new Date("2026-12-16T18:00:00Z");
const TODAY = "2026-12-16";
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

// The owner's Home: November's favourites, played twenty times and not since,
// against what they play now.
const states = [
  { trackId: "kahf-nov", playCount: 22, lastPlayedAt: daysAgo(40) },
  { trackId: "yasin-nov", playCount: 18, lastPlayedAt: daysAgo(35) },
  { trackId: "mulk-now", playCount: 4, lastPlayedAt: daysAgo(1) },
  { trackId: "rahman-now", playCount: 3, lastPlayedAt: daysAgo(0) },
  { trackId: "waqiah-lately", playCount: 6, lastPlayedAt: daysAgo(20) },
];
const month = [
  { trackId: "rahman-now", month: "2026-12", plays: 3 },
  { trackId: "mulk-now", month: "2026-12", plays: 3 },
];

const got = onRepeatOrder(month, states, 6, TODAY, NOW);
check("This month's plays lead", got[0] === "rahman-now" && got[1] === "mulk-now", got.join(","));
check("Equal plays: the one played last first", got.indexOf("rahman-now") < got.indexOf("mulk-now"));
check("Topped up from lately", got[2] === "waqiah-lately", got.join(","));
check("Not played in a month: not On repeat", !got.includes("kahf-nov") && !got.includes("yasin-nov"), got.join(","));

// What the old all-time ranking gave, to show the test tells them apart.
const allTime = [...states].sort((a, b) => b.playCount - a.playCount).map((s) => s.trackId);
check("The old ranking would have led with November", allTime[0] === "kahf-nov");
check("…and this one does not", got[0] !== allTime[0]);

// The 1st of the month: nothing this month yet, lately fills it.
const first = onRepeatOrder([], states, 6, TODAY, NOW);
check("Empty month: lately, by plays", first.join(",") === "waqiah-lately,mulk-now,rahman-now", first.join(","));

// The edge of "lately".
const edge = onRepeatOrder(
  [],
  [
    { trackId: "in", playCount: 1, lastPlayedAt: daysAgo(RECENT_DAYS - 0.01) },
    { trackId: "out", playCount: 9, lastPlayedAt: daysAgo(RECENT_DAYS + 0.01) },
  ],
  6,
  TODAY,
  NOW,
);
check(`${RECENT_DAYS} days is the edge`, edge.join(",") === "in", edge.join(","));

// Limit, no repeats, zero rows ignored.
const many = onRepeatOrder(
  [{ trackId: "a", month: "2026-12", plays: 2 }, { trackId: "b", month: "2026-12", plays: 0 }],
  [
    { trackId: "a", playCount: 2, lastPlayedAt: daysAgo(1) },
    { trackId: "c", playCount: 1, lastPlayedAt: daysAgo(2) },
  ],
  1,
  TODAY,
  NOW,
);
check("Limit holds", many.join(",") === "a", many.join(","));
const noDup = onRepeatOrder([{ trackId: "a", month: "2026-12", plays: 2 }], [{ trackId: "a", playCount: 9, lastPlayedAt: daysAgo(1) }], 6, TODAY, NOW);
check("A month's row is not topped up twice", noDup.join(",") === "a", noDup.join(","));
const zero = onRepeatOrder([{ trackId: "b", month: "2026-12", plays: 0 }], [], 6, TODAY, NOW);
check("A zero-play row is not On repeat", zero.length === 0);

// Last month fades out across this one (the owner, Jan 1 2027: one play on the
// 1st had outranked all of December).
check("January reads December of the year before", onRepeatMonths("2027-01-01").join() === "2027-01,2026-12");
check("October reads September", onRepeatMonths("2027-10-05").join() === "2027-10,2027-09");
check("Full on the 1st, nothing on the last day", carriedWeight("2027-01-01") === 1 && carriedWeight("2027-01-31") === 0 && carriedWeight("2027-02-28") === 0);
const at = (day: string) => new Date(`${day}T18:00:00Z`);
const turn = [
  { trackId: "fave", month: "2026-12", plays: 9 },
  { trackId: "second", month: "2026-12", plays: 4 },
  { trackId: "just-now", month: "2027-01", plays: 1 },
];
const turnStates = [
  { trackId: "fave", playCount: 9, lastPlayedAt: at("2026-12-30") },
  { trackId: "second", playCount: 4, lastPlayedAt: at("2026-12-29") },
  { trackId: "just-now", playCount: 1, lastPlayedAt: at("2027-01-01") },
];
const jan1 = onRepeatOrder(turn, turnStates, 6, "2027-01-01", at("2027-01-01"));
check("On the 1st, December's favourites beat one play today", jan1.join() === "fave,second,just-now", jan1.join());

const both = onRepeatOrder(
  [...turn, { trackId: "second", month: "2027-01", plays: 6 }],
  turnStates,
  6,
  "2027-01-01",
  at("2027-01-01"),
);
check("Played in both months: added up, listed once", both.join() === "second,fave,just-now", both.join());

const lateRows = [
  { trackId: "fave", month: "2026-12", plays: 20 },
  { trackId: "new", month: "2027-01", plays: 3 },
];
const late = onRepeatOrder(
  lateRows,
  [
    { trackId: "fave", playCount: 20, lastPlayedAt: at("2026-12-31") },
    { trackId: "new", playCount: 3, lastPlayedAt: at("2027-01-28") },
  ],
  6,
  "2027-01-29",
  at("2027-01-29"),
);
check("Late in the month, three plays beat December's twenty", late.join() === "new,fave", late.join());

const dropped = onRepeatOrder(
  lateRows,
  [{ trackId: "new", playCount: 3, lastPlayedAt: at("2027-01-09") }, { trackId: "fave", playCount: 20, lastPlayedAt: at("2026-12-05") }],
  6,
  "2027-01-10",
  at("2027-01-10"),
);
check("December's, not played in 30 days: out", dropped.join() === "new", dropped.join());

// Midnight on the 1st moves nothing.
const janRows = [
  { trackId: "a", month: "2027-01", plays: 5 },
  { trackId: "b", month: "2027-01", plays: 2 },
  { trackId: "c", month: "2027-01", plays: 1 },
  { trackId: "b", month: "2026-12", plays: 30 },
];
const janStates = ["a", "b", "c"].map((trackId) => ({ trackId, playCount: 5, lastPlayedAt: at("2027-01-20") }));
const eve = onRepeatOrder(janRows, janStates, 6, "2027-01-31", at("2027-01-31"));
const feb1 = onRepeatOrder(janRows, janStates, 6, "2027-02-01", at("2027-02-01"));
check("The last day's order is the order the 1st opens with", eve.join() === "a,b,c" && feb1.join() === eve.join(), `${eve.join()} / ${feb1.join()}`);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall ok");
