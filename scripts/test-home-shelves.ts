/**
 * Home's timed shelves (lib/home-shelves.ts) and the clock they read
 * (clockIn in lib/time-zone.ts).
 *
 *   pnpm test:home-shelves
 */
import { kahfIsDue, minutesSinceJumuahBegan, repeatTiles } from "../lib/home-shelves";
import { sunsetMinutes } from "../lib/sunset";
import { clockIn } from "../lib/time-zone";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}
// Sunset as Dallas had it on Nov 20 2026, the Friday the owner found the
// card still up after maghrib: 5:24 PM.
const SUNSET = 17 * 60 + 24;
const at = (weekday: number, hour: number, minute = 0, sunset = SUNSET) => kahfIsDue({ weekday, minutes: hour * 60 + minute, sunset });

// Al-Kahf: maghrib on Thursday to maghrib on Friday, never after.
check("Thursday 5:23 PM, before maghrib: no Al-Kahf", !at(4, 17, 23));
check("Thursday 5:24 PM, maghrib: Al-Kahf", at(4, 17, 24));
check("Thursday 11 PM: Al-Kahf", at(4, 23));
check("Friday midnight: Al-Kahf", at(5, 0));
check("Friday 1 PM: Al-Kahf", at(5, 13));
check("Friday 5:23 PM, before maghrib: Al-Kahf", at(5, 17, 23));
check("Friday 5:24 PM, maghrib: no Al-Kahf", !at(5, 17, 24));
check("Friday 9 PM, where the owner met it: no Al-Kahf", !at(5, 21));
check("Saturday midnight: no Al-Kahf", !at(6, 0));
check("Wednesday 8 PM: no Al-Kahf", !at(3, 20));
// The season moves both ends: June's sunset in Dallas is 8:37 PM.
check("Friday 7 PM in June: still Al-Kahf", at(5, 19, 0, 20 * 60 + 37));
check("Thursday 7 PM in June: not yet", !at(4, 19, 0, 20 * 60 + 37));

// Whatever the sunset, the card is up for a day: 24 hours a week.
for (const sunset of [16 * 60 + 30, SUNSET, 20 * 60 + 37]) {
  let minutes = 0;
  for (let d = 0; d < 7; d++) for (let m = 0; m < 1440; m++) if (kahfIsDue({ weekday: d, minutes: m, sunset })) minutes++;
  check(`Al-Kahf shows 24 hours a week with sunset at ${Math.floor(sunset / 60)}:${String(sunset % 60).padStart(2, "0")}`, minutes === 1440, `${minutes} minutes`);
}

// How far back "heard this Jumu'ah" looks: to Thursday's maghrib and a
// quarter-hour over, never as far as the Friday before.
const back = (weekday: number, hour: number, minute = 0) => minutesSinceJumuahBegan({ weekday, minutes: hour * 60 + minute, sunset: SUNSET });
check("Thursday at maghrib looks back 15 minutes", back(4, 17, 24) === 15, `${back(4, 17, 24)}`);
check("Friday 1 PM looks back to Thursday's maghrib", back(5, 13) === 19 * 60 + 36 + 15, `${back(5, 13)}`);
let worst = 0;
for (let d = 0; d < 7; d++) for (let m = 0; m < 1440; m++)
  if (kahfIsDue({ weekday: d, minutes: m, sunset: SUNSET })) worst = Math.max(worst, minutesSinceJumuahBegan({ weekday: d, minutes: m, sunset: SUNSET }));
check("it never reaches more than a day and a quarter-hour back", worst <= 24 * 60 + 15, `${worst}`);

// The real thing, end to end: the instant the owner reported it, 9 PM on
// Friday Nov 20 2026 in Chicago's zone, and that afternoon.
const zone = "America%2FChicago";
const due = (iso: string) => {
  const c = clockIn(zone, new Date(iso))!;
  return kahfIsDue({ weekday: c.weekday, minutes: c.minutes, sunset: sunsetMinutes(zone, "2026-11-20") });
};
check("Friday Nov 20 2026, 3 PM Central: the card is up", due("2026-11-20T21:00:00Z"));
check("Friday Nov 20 2026, 9 PM Central: the card is gone", !due("2026-11-21T03:00:00Z"));

// The clock: a fixed instant in two zones, and a zone Intl doesn't know.
const instant = new Date("2026-11-20T02:30:00Z"); // Thu 20:30 in Chicago, Fri 05:30 in Riyadh
const chicago = clockIn("America%2FChicago", instant);
check("clockIn reads Chicago as Thursday 20:30", chicago?.weekday === 4 && chicago.hour === 20 && chicago.minutes === 20 * 60 + 30, JSON.stringify(chicago));
const riyadh = clockIn("Asia/Riyadh", instant);
check("clockIn reads Riyadh as Friday 05:00", riyadh?.weekday === 5 && riyadh.hour === 5, JSON.stringify(riyadh));
const midnight = clockIn("UTC", new Date("2026-11-20T00:15:00Z"));
check("clockIn says hour 0 at midnight, not 24", midnight?.hour === 0, JSON.stringify(midnight));
check("clockIn refuses a zone it doesn't know", clockIn("Not/AZone", instant) === null);

// On repeat's tiles leave out what Home already shows above them.
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).join("");
const played = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => ({ id }));
check("nothing in progress: the six most played", ids(repeatTiles(played, [], 6)) === "abcdef", ids(repeatTiles(played, [], 6)));
check("what is in progress is left out, the next ones move up", ids(repeatTiles(played, [{ id: "a" }, { id: "c" }], 6)) === "bdefgh", ids(repeatTiles(played, [{ id: "a" }, { id: "c" }], 6)));
check("a listener whose only two are both in progress has no tiles", repeatTiles(played.slice(0, 2), played.slice(0, 2), 6).length === 0);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
