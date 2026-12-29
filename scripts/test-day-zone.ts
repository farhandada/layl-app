/**
 * Whose midnight ends a streak's day (lib/day-zone.ts) and the cities it can
 * be set to (lib/cities.ts). Pure, no database.
 */
import { cities, cityOf, cityZone, findCities } from "../lib/cities";
import { chooseZone, NO_DAY_ZONE, onOpen, sameClock, startOfDay, zoneAt, type DayZone } from "../lib/day-zone";
import { addDays } from "../lib/streak";
import { dateKeyIn } from "../lib/time-zone";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `   ${detail}` : ""}`);
}
const CHI = "America/Chicago";
const LON = "Europe/London";
const HAW = "Pacific/Honolulu";
const auto = (zone: string): DayZone => ({ ...NO_DAY_ZONE, zone });
const at = (iso: string) => new Date(iso);
const dateOf = (d: DayZone, t: Date) => dateKeyIn(zoneAt(d, t)!, t)!;

// The case it was made for: 00:30 in London is still the evening before at home.
const late = at("2026-12-28T00:30:00Z");
check("kept on Chicago, half past midnight in London is still Sunday", dateOf(auto(CHI), late) === "2026-12-27");
check("on London it is Monday", dateOf(auto(LON), late) === "2026-12-28");

// A change starts tomorrow, and the date only moves forward, a day at a time.
const now = at("2026-12-28T04:00:00Z"); // 10 PM Sunday in Chicago
const toLondon = chooseZone(auto(CHI), LON, null, now);
check("a switch leaves tonight alone", zoneAt(toLondon, now) === CHI && dateOf(toLondon, now) === "2026-12-27");
check("east: London from Chicago's midnight", toLondon.nextAt === "2026-12-28T06:00:00.000Z", String(toLondon.nextAt));
const toHawaii = chooseZone(auto(CHI), HAW, "Honolulu", now);
check("west: tonight still ends at Chicago's midnight", dateOf(toHawaii, at("2026-12-28T06:00:01Z")) === "2026-12-28");
check("west: Honolulu once its own Monday has begun", toHawaii.nextAt === "2026-12-28T10:00:00.000Z", String(toHawaii.nextAt));
let bad = "";
for (const from of [CHI, LON, "Asia/Karachi", "Asia/Kathmandu", "Africa/Cairo", HAW]) {
  for (const to of [CHI, LON, "Asia/Karachi", "Asia/Tokyo", "Africa/Cairo", HAW]) {
    for (const h of [0, 5, 11, 17, 23]) {
      const t0 = Date.UTC(2026, 2, 7, h, 20); // over the US change of clocks
      const d = chooseZone(auto(from), to, null, new Date(t0));
      let prev = dateOf(d, new Date(t0));
      for (let m = 10; m <= 72 * 60; m += 10) {
        const key = dateOf(d, new Date(t0 + m * 60_000));
        if (key !== prev && key !== addDays(prev, 1)) bad ||= `${from} to ${to} at ${h}h: ${prev} then ${key}`;
        prev = key;
      }
      if (zoneAt(d, new Date(t0 + 72 * 3_600_000)) !== to) bad ||= `${from} to ${to} never started`;
    }
  }
}
check("over 180 switches no date is repeated or skipped", !bad, bad);
check("changed back the same evening: nothing waits", JSON.stringify(chooseZone(toLondon, CHI, null, now)) === JSON.stringify(auto(CHI)));
check("the same clock starts at once", chooseZone(auto(CHI), "America/Winnipeg", null, now).next === null && sameClock(CHI, "America/Winnipeg", now));
check("a day's first second, where midnight is skipped", dateKeyIn("Africa/Cairo", new Date(startOfDay("Africa/Cairo", "2026-04-24"))) === "2026-04-24" && dateKeyIn("Africa/Cairo", new Date(startOfDay("Africa/Cairo", "2026-04-24") - 1000)) === "2026-04-23");

// What a phone opening means.
check("the first phone's zone is taken, unasked", JSON.stringify(onOpen(NO_DAY_ZONE, LON, null, now)) === JSON.stringify({ zone: auto(LON), ask: false }));
check("at home: nothing asked", !onOpen(auto(CHI), CHI, CHI, now).ask);
check("landed in London: asked", onOpen(auto(CHI), LON, CHI, now).ask);
check("asked again until answered, and nothing moved meanwhile", onOpen(auto(CHI), LON, CHI, now).zone.zone === CHI);
const kept = chooseZone(auto(CHI), CHI, "Chicago", now);
check("kept Chicago: not asked again on that trip", !onOpen(kept, LON, LON, now).ask);
check("…nor on landing home", !onOpen(kept, CHI, LON, now).ask);
check("…but asked on the next trip", onOpen(kept, "Asia/Dubai", CHI, now).ask);
check("using London: not asked again there, even before it starts", !onOpen(toLondon, LON, LON, now).ask);
check("Makkah chosen from Texas is no trip", !onOpen({ ...NO_DAY_ZONE, zone: "Asia/Riyadh", city: "Makkah" }, CHI, null, now).ask);

// The cities.
const broken = cities().filter((c) => !dateKeyIn(c.zone));
check("every city is on a real zone", broken.length === 0 && cities().length > 400, `${cities().length} cities ${broken.map((c) => c.name)}`);
check("no city twice", new Set(cities().map((c) => c.name)).size === cities().length);
const top = (q: string) => findCities(q)[0]?.name;
for (const [q, want] of [["mecca", "Makkah"], ["medina", "Madinah"], ["dallas", "Dallas"], ["new y", "New York"], ["lond", "London"], ["calcutta", "Kolkata"], ["Kuala", "Kuala Lumpur"], ["st louis", "St. Louis"], ["são", "Sao Paulo"]]) {
  check(`"${q}" finds ${want}`, top(q) === want, String(top(q)));
}
check("central finds Chicago", findCities("central").some((c) => c.name === "Chicago"));
check("nonsense finds nothing", findCities("zzqx").length === 0);
check("the first list is all there", findCities("").length === 15, String(findCities("").length));
check("a phone's zone reads as its city", cityOf("America/New_York") === "New York" && cityOf("Asia/Calcutta") === "Kolkata" && cityZone("Dallas") === CHI);

if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall passed");
