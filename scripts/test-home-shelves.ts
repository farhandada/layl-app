/**
 * Home's timed shelves (lib/home-shelves.ts) and the clock they read
 * (clockIn in lib/time-zone.ts).
 *
 *   pnpm test:home-shelves
 */
import { timedShelves } from "../lib/home-shelves";
import { clockIn } from "../lib/time-zone";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}
const at = (weekday: number, hour: number) => timedShelves({ weekday, hour }).join(",");

// Al-Kahf: Thursday from 18:00, all of Friday, never Saturday.
check("Thursday 17:00 has no Al-Kahf", !at(4, 17).includes("kahf"));
check("Thursday 18:00 has Al-Kahf", at(4, 18).includes("kahf"));
check("Friday 00:00 has Al-Kahf", at(5, 0).includes("kahf"));
check("Friday 13:00 has Al-Kahf", at(5, 13).includes("kahf"));
check("Friday 23:00 has Al-Kahf", at(5, 23).includes("kahf"));
check("Saturday 00:00 has no Al-Kahf", !at(6, 0).includes("kahf"));
check("Wednesday 20:00 has no Al-Kahf", !at(3, 20).includes("kahf"));

// Before sleep: 20:00 to 04:00 any day.
check("19:00 is not night", !at(2, 19).includes("night"));
check("20:00 is night", at(2, 20).includes("night"));
check("03:00 is night", at(2, 3).includes("night"));
check("04:00 is not night", !at(2, 4).includes("night"));
check("Thursday 21:00 has both, Al-Kahf first", at(4, 21) === "kahf,night");

// Count over a week: Al-Kahf 6 + 24 hours, night 8 hours a day.
let kahf = 0, night = 0;
for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) {
  const s = timedShelves({ weekday: d, hour: h });
  if (s.includes("kahf")) kahf++;
  if (s.includes("night")) night++;
}
check("Al-Kahf shows 30 hours a week", kahf === 30, `${kahf}`);
check("Before sleep shows 56 hours a week", night === 56, `${night}`);

// The clock: a fixed instant in two zones, and a zone Intl doesn't know.
const instant = new Date("2026-11-20T02:30:00Z"); // Thu 20:30 in Chicago, Fri 05:30 in Riyadh
const chicago = clockIn("America%2FChicago", instant);
check("clockIn reads Chicago as Thursday 20:00", chicago?.weekday === 4 && chicago.hour === 20, JSON.stringify(chicago));
const riyadh = clockIn("Asia/Riyadh", instant);
check("clockIn reads Riyadh as Friday 05:00", riyadh?.weekday === 5 && riyadh.hour === 5, JSON.stringify(riyadh));
const midnight = clockIn("UTC", new Date("2026-11-20T00:15:00Z"));
check("clockIn says hour 0 at midnight, not 24", midnight?.hour === 0, JSON.stringify(midnight));
check("clockIn refuses a zone it doesn't know", clockIn("Not/AZone", instant) === null);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
