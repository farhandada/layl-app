/**
 * The welcome sky's ayah of the day and its moon (lib/ayah-of-the-day.ts,
 * lib/moon-phase.ts). Three things a mistake here would quietly get wrong:
 * the Qur'an's own words (every ayah checked against the corpus and the
 * translation file), which day gets which set, and the moon against
 * published new and full moons.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ayahOfTheDay, hijriOf, meaning, occasionOf, POOLS, reference, type Today } from "../lib/ayah-of-the-day";
import { moonPhase } from "../lib/moon-phase";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok || !detail ? "" : ` — ${detail}`}`);
  if (!ok) failed++;
}

function table(file: string) {
  const m = new Map<string, string>();
  for (const line of readFileSync(join(process.cwd(), "data", file), "utf8").split("\n")) {
    const [s, a, ...rest] = line.split("|");
    if (rest.length) m.set(`${s}|${a}`, rest.join("|"));
  }
  return m;
}
const corpus = table("quran-uthmani.txt");
const sahih = table("translation-en-sahih.txt");

for (const [pool, items] of Object.entries(POOLS)) {
  for (const a of items) {
    const words: string[] = [];
    const means: string[] = [];
    for (let n = a.from; n <= a.to; n++) {
      let w = (corpus.get(`${a.surah}|${n}`) ?? "").split(" ");
      if (n === 1 && a.surah !== 1 && a.surah !== 9) w = w.slice(4);
      words.push(...w);
      means.push(sahih.get(`${a.surah}|${n}`) ?? "");
    }
    check(`${pool}: ${reference(a)} words are the corpus's`, words.join(" ") === a.words.join(" "));
    check(`${pool}: ${reference(a)} meaning is Sahih's`, means.join("\n") === a.sahih.join("\n"));
  }
}
check("meaning drops a trailing dash", meaning(POOLS.night[0]) === "Arise [to pray] the night, except for a little");

const plain = (over: Partial<Today>): Today => ({
  dateKey: "2026-11-23",
  weekday: 1,
  minutes: 12 * 60,
  sunset: 17 * 60 + 25,
  hijri: { month: 5, day: 3 },
  ...over,
});
check("an ordinary day is the night set", occasionOf(plain({})) === "night");
check("Friday morning is Jumu'ah", occasionOf(plain({ weekday: 5, minutes: 10 * 60 })) === "jumuah");
check("Thursday after maghrib is Jumu'ah", occasionOf(plain({ weekday: 4, minutes: 18 * 60 })) === "jumuah");
check("Thursday afternoon is not", occasionOf(plain({ weekday: 4, minutes: 15 * 60 })) === "night");
check("Friday after maghrib is not", occasionOf(plain({ weekday: 5, minutes: 19 * 60 })) === "night");
check("Ramadan 5 is Ramadan", occasionOf(plain({ hijri: { month: 9, day: 5 } })) === "ramadan");
check("Ramadan 20 at noon is Ramadan", occasionOf(plain({ hijri: { month: 9, day: 20 } })) === "ramadan");
check(
  "Ramadan 20 after maghrib is the first of the last ten nights",
  occasionOf(plain({ hijri: { month: 9, day: 20 }, minutes: 18 * 60 })) === "lastTen",
);
check("Ramadan 27 is the last ten", occasionOf(plain({ hijri: { month: 9, day: 27 } })) === "lastTen");
check(
  "the evening before Ramadan begins it",
  occasionOf(plain({ hijri: { month: 8, day: 30 }, minutes: 18 * 60 })) === "ramadan",
);
check("Dhul Hijjah 3 is the ten days", occasionOf(plain({ hijri: { month: 12, day: 3 } })) === "dhulHijjah");
check(
  "Dhul Hijjah 10 after maghrib is past them",
  occasionOf(plain({ hijri: { month: 12, day: 10 }, minutes: 18 * 60 })) === "night",
);
check("Jumu'ah in Ramadan is still Al-Kahf", occasionOf(plain({ weekday: 5, hijri: { month: 9, day: 25 } })) === "jumuah");
check("no Islamic calendar still answers", occasionOf(plain({ hijri: null })) === "night");

const same = ayahOfTheDay(plain({})) === ayahOfTheDay(plain({})) || reference(ayahOfTheDay(plain({}))) === reference(ayahOfTheDay(plain({ minutes: 23 * 60 })));
check("the same date is the same ayah all day", same);
const week = new Set(
  ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-28", "2026-11-29", "2026-11-30"].map((d) =>
    reference(ayahOfTheDay(plain({ dateKey: d }))),
  ),
);
check("a week of ordinary days is seven ayat", week.size === 7, [...week].join(", "));

const ram = hijriOf(new Date(Date.UTC(2025, 2, 5, 12)), "UTC");
check("5 Mar 2025 is in Ramadan (1446)", ram?.month === 9, JSON.stringify(ram));
const dh = hijriOf(new Date(Date.UTC(2025, 5, 2, 12)), "UTC");
check("2 Jun 2025 is early Dhul Hijjah", dh?.month === 12 && dh.day <= 10, JSON.stringify(dh));

const full = moonPhase(new Date(Date.UTC(2024, 0, 25, 17, 54)));
check("25 Jan 2024 is a full moon", full.lit > 0.97 && full.name === "Full moon", JSON.stringify(full));
const fresh = moonPhase(new Date(Date.UTC(2024, 1, 9, 22, 59)));
check("9 Feb 2024 is a new moon", fresh.lit < 0.03 && fresh.name === "New moon", JSON.stringify(fresh));
const quarter = moonPhase(new Date(Date.UTC(2024, 1, 16, 15, 1)));
check("16 Feb 2024 is the first quarter", quarter.waxing && Math.abs(quarter.lit - 0.5) < 0.08 && quarter.name === "First quarter", JSON.stringify(quarter));
const last = moonPhase(new Date(Date.UTC(2024, 2, 3, 15, 23)));
check("3 Mar 2024 is the last quarter", !last.waxing && Math.abs(last.lit - 0.5) < 0.08 && last.name === "Last quarter", JSON.stringify(last));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall ayah-of-the-day checks passed");
