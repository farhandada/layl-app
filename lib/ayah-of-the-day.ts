import { kahfIsDue } from "@/lib/home-shelves";
import { surahName } from "@/lib/surahs";

/**
 * The ayah the welcome and sign-in sky shows today, decided on the phone's
 * own calendar. Pure and importing nothing heavy (no corpus), so the browser
 * can run it and `pnpm test:ayah-of-the-day` can walk a year of days.
 *
 * The owner, Nov 23 2026: an ayah that changes every day, "and make sure the
 * ayah is actually relevant". So it is chosen by what the day is before it is
 * chosen by the date: Jumu'ah (maghrib Thursday to maghrib Friday, the same
 * clock as the Al-Kahf card) gets Al-Kahf; Ramadan the ayat of fasting and of
 * the night the Qur'an came down, its last ten nights Al-Qadr; the first ten
 * of Dhul Hijjah "by the ten nights"; any other day one from a set about the
 * night, reciting and remembrance — the app is called the night, and is for
 * listening to the Qur'an. Inside a set the day number picks, so everyone
 * sees the same ayah on the same date and it moves on at midnight.
 *
 * The Hijri day turns at maghrib, so after sunset the Islamic calendar is
 * read a day on: the first of the last ten nights begins the evening before
 * the 21st, which is when anyone reaching for this would be looking.
 *
 * Words and meanings are copied from data/quran-uthmani.txt (ayah 1's
 * Basmala left off, as follow-along does) and data/translation-en-sahih.txt,
 * and the test checks every one against those files, so a typo here fails.
 * Short ayat on purpose: this is read in a glance over the sky.
 */
export type DailyAyah = {
  surah: number;
  from: number;
  to: number;
  words: string[];
  /** Sahih International, one string per ayah, as in the data file. */
  sahih: string[];
};

export const POOLS: Record<"night" | "jumuah" | "ramadan" | "lastTen" | "dhulHijjah", DailyAyah[]> = {
  night: [
    { surah: 73, from: 2, to: 2, words: ["قُمِ", "ٱلَّيْلَ", "إِلَّا", "قَلِيلًا"], sahih: ["Arise [to pray] the night, except for a little -"] },
    { surah: 93, from: 2, to: 2, words: ["وَٱلَّيْلِ", "إِذَا", "سَجَىٰ"], sahih: ["And [by] the night when it covers with darkness,"] },
    { surah: 51, from: 17, to: 17, words: ["كَانُوا۟", "قَلِيلًا", "مِّنَ", "ٱلَّيْلِ", "مَا", "يَهْجَعُونَ"], sahih: ["They used to sleep but little of the night,"] },
    { surah: 51, from: 18, to: 18, words: ["وَبِٱلْأَسْحَارِ", "هُمْ", "يَسْتَغْفِرُونَ"], sahih: ["And in the hours before dawn they would ask forgiveness,"] },
    { surah: 25, from: 64, to: 64, words: ["وَٱلَّذِينَ", "يَبِيتُونَ", "لِرَبِّهِمْ", "سُجَّدًا", "وَقِيَٰمًا"], sahih: ["And those who spend [part of] the night to their Lord prostrating and standing [in prayer]"] },
    { surah: 76, from: 26, to: 26, words: ["وَمِنَ", "ٱلَّيْلِ", "فَٱسْجُدْ", "لَهُۥ", "وَسَبِّحْهُ", "لَيْلًا", "طَوِيلًا"], sahih: ["And during the night prostrate to Him and exalt Him a long [part of the] night."] },
    { surah: 73, from: 4, to: 4, words: ["أَوْ", "زِدْ", "عَلَيْهِ", "وَرَتِّلِ", "ٱلْقُرْءَانَ", "تَرْتِيلًا"], sahih: ["Or add to it, and recite the Qur'an with measured recitation."] },
    { surah: 54, from: 17, to: 17, words: ["وَلَقَدْ", "يَسَّرْنَا", "ٱلْقُرْءَانَ", "لِلذِّكْرِ", "فَهَلْ", "مِن", "مُّدَّكِرٍ"], sahih: ["And We have certainly made the Qur'an easy for remembrance, so is there any who will remember?"] },
    { surah: 94, from: 5, to: 6, words: ["فَإِنَّ", "مَعَ", "ٱلْعُسْرِ", "يُسْرًا", "إِنَّ", "مَعَ", "ٱلْعُسْرِ", "يُسْرًا"], sahih: ["For indeed, with hardship [will be] ease.", "Indeed, with hardship [will be] ease."] },
    { surah: 2, from: 152, to: 152, words: ["فَٱذْكُرُونِىٓ", "أَذْكُرْكُمْ", "وَٱشْكُرُوا۟", "لِى", "وَلَا", "تَكْفُرُونِ"], sahih: ["So remember Me; I will remember you. And be grateful to Me and do not deny Me."] },
    { surah: 97, from: 5, to: 5, words: ["سَلَٰمٌ", "هِىَ", "حَتَّىٰ", "مَطْلَعِ", "ٱلْفَجْرِ"], sahih: ["Peace it is until the emergence of dawn."] },
    { surah: 32, from: 16, to: 16, words: ["تَتَجَافَىٰ", "جُنُوبُهُمْ", "عَنِ", "ٱلْمَضَاجِعِ", "يَدْعُونَ", "رَبَّهُمْ", "خَوْفًا", "وَطَمَعًا", "وَمِمَّا", "رَزَقْنَٰهُمْ", "يُنفِقُونَ"], sahih: ["They arise from [their] beds; they supplicate their Lord in fear and aspiration, and from what We have provided them, they spend."] },
    { surah: 3, from: 190, to: 190, words: ["إِنَّ", "فِى", "خَلْقِ", "ٱلسَّمَٰوَٰتِ", "وَٱلْأَرْضِ", "وَٱخْتِلَٰفِ", "ٱلَّيْلِ", "وَٱلنَّهَارِ", "لَـَٔايَٰتٍ", "لِّأُو۟لِى", "ٱلْأَلْبَٰبِ"], sahih: ["Indeed, in the creation of the heavens and the earth and the alternation of the night and the day are signs for those of understanding."] },
  ],
  jumuah: [
    { surah: 18, from: 1, to: 1, words: ["ٱلْحَمْدُ", "لِلَّهِ", "ٱلَّذِىٓ", "أَنزَلَ", "عَلَىٰ", "عَبْدِهِ", "ٱلْكِتَٰبَ", "وَلَمْ", "يَجْعَل", "لَّهُۥ", "عِوَجَا"], sahih: ["[All] praise is [due] to Allah, who has sent down upon His Servant the Book and has not made therein any deviance."] },
    { surah: 18, from: 10, to: 10, words: ["إِذْ", "أَوَى", "ٱلْفِتْيَةُ", "إِلَى", "ٱلْكَهْفِ", "فَقَالُوا۟", "رَبَّنَآ", "ءَاتِنَا", "مِن", "لَّدُنكَ", "رَحْمَةً", "وَهَيِّئْ", "لَنَا", "مِنْ", "أَمْرِنَا", "رَشَدًا"], sahih: ["[Mention] when the youths retreated to the cave and said, \"Our Lord, grant us from Yourself mercy and prepare for us from our affair right guidance.\""] },
    { surah: 18, from: 46, to: 46, words: ["ٱلْمَالُ", "وَٱلْبَنُونَ", "زِينَةُ", "ٱلْحَيَوٰةِ", "ٱلدُّنْيَا", "وَٱلْبَٰقِيَٰتُ", "ٱلصَّٰلِحَٰتُ", "خَيْرٌ", "عِندَ", "رَبِّكَ", "ثَوَابًا", "وَخَيْرٌ", "أَمَلًا"], sahih: ["Wealth and children are [but] adornment of the worldly life. But the enduring good deeds are better to your Lord for reward and better for [one's] hope."] },
  ],
  ramadan: [
    { surah: 2, from: 183, to: 183, words: ["يَٰٓأَيُّهَا", "ٱلَّذِينَ", "ءَامَنُوا۟", "كُتِبَ", "عَلَيْكُمُ", "ٱلصِّيَامُ", "كَمَا", "كُتِبَ", "عَلَى", "ٱلَّذِينَ", "مِن", "قَبْلِكُمْ", "لَعَلَّكُمْ", "تَتَّقُونَ"], sahih: ["O you who have believed, decreed upon you is fasting as it was decreed upon those before you that you may become righteous -"] },
    { surah: 44, from: 3, to: 3, words: ["إِنَّآ", "أَنزَلْنَٰهُ", "فِى", "لَيْلَةٍ", "مُّبَٰرَكَةٍ", "إِنَّا", "كُنَّا", "مُنذِرِينَ"], sahih: ["Indeed, We sent it down during a blessed night. Indeed, We were to warn [mankind]."] },
    { surah: 97, from: 1, to: 1, words: ["إِنَّآ", "أَنزَلْنَٰهُ", "فِى", "لَيْلَةِ", "ٱلْقَدْرِ"], sahih: ["Indeed, We sent the Qur'an down during the Night of Decree."] },
  ],
  lastTen: [
    { surah: 97, from: 1, to: 1, words: ["إِنَّآ", "أَنزَلْنَٰهُ", "فِى", "لَيْلَةِ", "ٱلْقَدْرِ"], sahih: ["Indeed, We sent the Qur'an down during the Night of Decree."] },
    { surah: 97, from: 3, to: 3, words: ["لَيْلَةُ", "ٱلْقَدْرِ", "خَيْرٌ", "مِّنْ", "أَلْفِ", "شَهْرٍ"], sahih: ["The Night of Decree is better than a thousand months."] },
    { surah: 44, from: 3, to: 3, words: ["إِنَّآ", "أَنزَلْنَٰهُ", "فِى", "لَيْلَةٍ", "مُّبَٰرَكَةٍ", "إِنَّا", "كُنَّا", "مُنذِرِينَ"], sahih: ["Indeed, We sent it down during a blessed night. Indeed, We were to warn [mankind]."] },
    { surah: 97, from: 5, to: 5, words: ["سَلَٰمٌ", "هِىَ", "حَتَّىٰ", "مَطْلَعِ", "ٱلْفَجْرِ"], sahih: ["Peace it is until the emergence of dawn."] },
  ],
  dhulHijjah: [
    { surah: 89, from: 1, to: 2, words: ["وَٱلْفَجْرِ", "وَلَيَالٍ", "عَشْرٍ"], sahih: ["By the dawn", "And [by] ten nights"] },
  ],
};

export type Today = {
  /** The phone's calendar day, YYYY-MM-DD. */
  dateKey: string;
  weekday: number;
  minutes: number;
  sunset: number;
  /** The Islamic calendar for the civil day, before any maghrib shift. */
  hijri: { month: number; day: number } | null;
};

export type Occasion = keyof typeof POOLS;

export function occasionOf(t: Today): Occasion {
  if (kahfIsDue(t)) return "jumuah";
  if (t.hijri) {
    // After maghrib it is already the next Hijri day. Day 30 rolling to 31 is
    // still the month it was, which is all these rules ask.
    const day = t.hijri.day + (t.minutes >= t.sunset ? 1 : 0);
    if (t.hijri.month === 9) return day >= 21 ? "lastTen" : "ramadan";
    if (t.hijri.month === 12 && day <= 10) return "dhulHijjah";
    // The evening before the first of Ramadan or Dhul Hijjah.
    if (day > 29 && t.hijri.month === 8) return "ramadan";
    if (day > 29 && t.hijri.month === 11) return "dhulHijjah";
  }
  return "night";
}

/** Days since 1 Jan 1970 for a calendar date, ignoring time zones. */
function dayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function ayahOfTheDay(t: Today): DailyAyah & { occasion: Occasion } {
  const occasion = occasionOf(t);
  const pool = POOLS[occasion];
  return { ...pool[dayNumber(t.dateKey) % pool.length], occasion };
}

/** "Al-Muzzammil 2", "Ash-Sharh 5–6". */
export function reference(a: DailyAyah): string {
  return `${surahName(a.surah)} ${a.from === a.to ? a.from : `${a.from}–${a.to}`}`;
}

/** The translation as one line: each ayah's trailing comma or dash dropped. */
export function meaning(a: DailyAyah): string {
  return a.sahih
    .map((s) => s.replace(/\s*[,;\-–—]\s*$/, "").trim())
    .join(" ")
    .replace(/\s+/g, " ");
}

/** The Islamic calendar's month and day for a moment, where the phone has it. */
export function hijriOf(date: Date, timeZone?: string): { month: number; day: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", {
      month: "numeric",
      day: "numeric",
      timeZone,
    }).formatToParts(date);
    const month = Number(parts.find((p) => p.type === "month")?.value);
    const day = Number(parts.find((p) => p.type === "day")?.value);
    return Number.isFinite(month) && Number.isFinite(day) ? { month, day } : null;
  } catch {
    return null;
  }
}
