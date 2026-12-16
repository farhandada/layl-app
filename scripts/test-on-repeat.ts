/**
 * On repeat ranks this month's plays, topped up from lately
 * (lib/on-repeat.ts). The owner, Dec 16 2026: the tiles were recitations
 * they hadn't played in a while, because the ranking was all-time.
 *
 *   pnpm test:on-repeat
 */
import { onRepeatOrder, RECENT_DAYS } from "../lib/on-repeat";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}
const NOW = new Date("2026-12-16T18:00:00Z");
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
  { trackId: "rahman-now", plays: 3 },
  { trackId: "mulk-now", plays: 3 },
];

const got = onRepeatOrder(month, states, 6, NOW);
check("This month's plays lead", got[0] === "rahman-now" && got[1] === "mulk-now", got.join(","));
check("Equal plays: the one played last first", got.indexOf("rahman-now") < got.indexOf("mulk-now"));
check("Topped up from lately", got[2] === "waqiah-lately", got.join(","));
check("Not played in a month: not On repeat", !got.includes("kahf-nov") && !got.includes("yasin-nov"), got.join(","));

// What the old all-time ranking gave, to show the test tells them apart.
const allTime = [...states].sort((a, b) => b.playCount - a.playCount).map((s) => s.trackId);
check("The old ranking would have led with November", allTime[0] === "kahf-nov");
check("…and this one does not", got[0] !== allTime[0]);

// The 1st of the month: nothing this month yet, lately fills it.
const first = onRepeatOrder([], states, 6, NOW);
check("Empty month: lately, by plays", first.join(",") === "waqiah-lately,mulk-now,rahman-now", first.join(","));

// The edge of "lately".
const edge = onRepeatOrder(
  [],
  [
    { trackId: "in", playCount: 1, lastPlayedAt: daysAgo(RECENT_DAYS - 0.01) },
    { trackId: "out", playCount: 9, lastPlayedAt: daysAgo(RECENT_DAYS + 0.01) },
  ],
  6,
  NOW,
);
check(`${RECENT_DAYS} days is the edge`, edge.join(",") === "in", edge.join(","));

// Limit, no repeats, zero rows ignored.
const many = onRepeatOrder(
  [{ trackId: "a", plays: 2 }, { trackId: "b", plays: 0 }],
  [
    { trackId: "a", playCount: 2, lastPlayedAt: daysAgo(1) },
    { trackId: "c", playCount: 1, lastPlayedAt: daysAgo(2) },
  ],
  1,
  NOW,
);
check("Limit holds", many.join(",") === "a", many.join(","));
const noDup = onRepeatOrder([{ trackId: "a", plays: 2 }], [{ trackId: "a", playCount: 9, lastPlayedAt: daysAgo(1) }], 6, NOW);
check("A month's row is not topped up twice", noDup.join(",") === "a", noDup.join(","));
const zero = onRepeatOrder([{ trackId: "b", plays: 0 }], [], 6, NOW);
check("A zero-play row is not On repeat", zero.length === 0);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall ok");
