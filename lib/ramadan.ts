/**
 * When a circle's Qur'an tab is open: Ramadan only (the owner, Dec 22 2026:
 * "lets launch the juz thing for ramadan only"), each year by itself.
 *
 * Dates are the Umm al-Qura calendar's, which every Intl carries. Moon
 * sighting can put a community a day either side, so a day is open when it,
 * the one before or the one after is in Ramadan: from the first night's
 * taraweeh to a thirtieth fast the calendar didn't count. 2027: Feb 7 to
 * Mar 9.
 */
const hijri = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric", timeZone: "UTC" });
const DAY_MS = 24 * 60 * 60 * 1000;
const RAMADAN = 9;

const at = (key: string) => Date.parse(`${key}T12:00:00Z`);
const open = (ms: number) => [-1, 0, 1].some((d) => parseInt(hijri.format(ms + d * DAY_MS), 10) === RAMADAN);

/** The first day of the Ramadan `today` (YYYY-MM-DD) falls in, or null outside it. */
export function ramadanSince(today: string): string | null {
  let ms = at(today);
  if (!open(ms)) return null;
  while (open(ms - DAY_MS)) ms -= DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}
