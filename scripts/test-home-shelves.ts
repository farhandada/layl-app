/**
 * Home's timed shelves (lib/home-shelves.ts) and the clock they read
 * (clockIn in lib/time-zone.ts).
 *
 *   pnpm test:home-shelves
 */
import { hoursSinceJumuahBegan, kahfIsDue } from "../lib/home-shelves";
import { clockIn } from "../lib/time-zone";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}
const at = (weekday: number, hour: number) => kahfIsDue({ weekday, hour });

// Al-Kahf: Thursday from 18:00, all of Friday, never Saturday.
check("Thursday 17:00 has no Al-Kahf", !at(4, 17));
check("Thursday 18:00 has Al-Kahf", at(4, 18));
check("Friday 00:00 has Al-Kahf", at(5, 0));
check("Friday 13:00 has Al-Kahf", at(5, 13));
check("Friday 23:00 has Al-Kahf", at(5, 23));
check("Saturday 00:00 has no Al-Kahf", !at(6, 0));
check("Wednesday 20:00 has no Al-Kahf", !at(3, 20));

// Count over a week: 6 hours of Thursday and 24 of Friday.
let kahf = 0;
for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) if (at(d, h)) kahf++;
check("Al-Kahf shows 30 hours a week", kahf === 30, `${kahf}`);

// How far back "heard this Jumu'ah" looks: to Thursday 18:00, an hour over
// at most, and never as far as the Friday before.
check("Thursday 18:00 looks back 1 hour", hoursSinceJumuahBegan({ weekday: 4, hour: 18 }) === 1);
check("Thursday 23:00 looks back 6 hours", hoursSinceJumuahBegan({ weekday: 4, hour: 23 }) === 6);
check("Friday 00:00 looks back 7 hours", hoursSinceJumuahBegan({ weekday: 5, hour: 0 }) === 7);
check("Friday 23:00 looks back 30 hours", hoursSinceJumuahBegan({ weekday: 5, hour: 23 }) === 30);
let worst = 0;
for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++)
  if (at(d, h)) worst = Math.max(worst, hoursSinceJumuahBegan({ weekday: d, hour: h }));
check("it never reaches a week back", worst < 7 * 24 - 30, `${worst}`);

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
