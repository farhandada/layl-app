/**
 * The "New" mark on a recitation row (lib/new-track.ts): three days from
 * going live, gone once you've played it, and none in a list that is
 * mostly new (a mushaf published in one go).
 */
import { isNewTrack, newMarks, tooManyNew, NEW_FOR_MS, MAX_NEW_MARKS } from "../lib/new-track";

const now = Date.UTC(2026, 11, 5, 12);
const hour = 60 * 60 * 1000;
let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
const row = (id: string, ago: number | null, heard = false, isDraft = false) => ({
  id,
  publishedAtMs: ago === null ? null : now - ago,
  heardByYou: heard,
  isDraft,
});

check("published an hour ago", isNewTrack(row("a", hour), now), true);
check("just under three days", isNewTrack(row("a", NEW_FOR_MS - 1), now), true);
check("three days exactly", isNewTrack(row("a", NEW_FOR_MS), now), false);
check("played by you", isNewTrack(row("a", hour, true), now), false);
check("a draft", isNewTrack(row("a", null, false, true), now), false);
check("no publish time", isNewTrack(row("a", null), now), false);
check("phone clock a little behind the server", isNewTrack(row("a", -5000), now), true);
check(
  "a row saved before the fields existed",
  isNewTrack({ id: "a" } as Parameters<typeof isNewTrack>[0], now),
  false,
);

const four = ["a", "b", "c", "d"].map((id) => row(id, hour));
check("Home's four from one batch", [...newMarks(four, now)], ["a", "b", "c", "d"]);
check("a mix", [...newMarks([row("a", hour), row("b", 10 * NEW_FOR_MS), row("c", hour, true)], now)], ["a"]);
const mushaf = Array.from({ length: 114 }, (_, i) => row(String(i), hour));
check("a whole mushaf on one page", newMarks(mushaf, now).size, 0);
check(`${MAX_NEW_MARKS} new is still marked`, newMarks(mushaf.slice(0, MAX_NEW_MARKS), now).size, MAX_NEW_MARKS);
check("a reciter's page after a batch", tooManyNew(mushaf, now), true);
check("a reciter's page with a few new", tooManyNew([...four, row("e", 10 * NEW_FOR_MS)], now), false);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
