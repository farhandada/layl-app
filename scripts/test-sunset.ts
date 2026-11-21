/**
 * Sunset from a time zone (lib/sunset.ts), against sunsets as published for
 * the city each zone stands for, summer time included.
 *
 *   pnpm test:sunset
 *
 * Eight minutes is the bar: the formula is good to one or two, and the
 * expected times were entered by hand as each city's published sunset, not
 * fetched, so a minute either way is theirs. What this guards is a sign or a
 * summer-time mistake, which is an hour or twelve, not a minute.
 */
import { sunsetMinutes } from "../lib/sunset";

let failed = 0;
const clock = (m: number) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")}`;
function near(label: string, zone: string | undefined, day: string, want: string) {
  const [h, m] = want.split(":").map(Number);
  const got = sunsetMinutes(zone, day);
  const ok = Math.abs(got - (h * 60 + m)) <= 8;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}: ${clock(got)} (published ${want})`);
}

near("Dallas, the day the owner reported it", "America/Chicago", "2026-11-20", "17:24");
near("Dallas, midsummer, on summer time", "America/Chicago", "2026-06-19", "20:37");
near("Dallas, midwinter", "America/Chicago", "2026-12-18", "17:24");
near("the zone as the cookie writes it", "America%2FChicago", "2026-11-20", "17:24");
near("New York, midsummer", "America/New_York", "2026-06-19", "20:30");
near("New York, midwinter", "America/New_York", "2026-12-18", "16:30");
near("Los Angeles, March, after the clocks change", "America/Los_Angeles", "2026-03-20", "19:05");
near("London, midwinter", "Europe/London", "2026-12-18", "15:52");
near("London, midsummer", "Europe/London", "2026-06-19", "21:21");
near("Riyadh, November", "Asia/Riyadh", "2026-11-20", "17:05");
near("Sydney, December, southern summer", "Australia/Sydney", "2026-12-18", "20:04");
near("a zone with no city gets Central's clock time", "America/Indiana/Knox", "2026-11-20", "17:24");
near("no zone at all gets Central's", undefined, "2026-11-20", "17:24");
near("a date that isn't one gets 18:00", "America/Chicago", "tomorrow", "18:00");

// It always answers, every day of a year, in the evening.
let worst = "";
for (let d = 0; d < 366; d++) {
  const day = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
  const m = sunsetMinutes("America/Chicago", day);
  if (!(m > 16 * 60 && m < 21 * 60)) worst = `${day} ${clock(m)}`;
}
if (worst) failed++;
console.log(`${worst ? "FAIL" : "ok  "}  Central's sunset is between 4 and 9 PM every day of the year${worst ? ` (${worst})` : ""}`);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
