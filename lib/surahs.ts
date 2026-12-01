/** Surah names by number. Index 0 is surah 1. Static reference data. */
export const SURAH_NAMES: readonly string[] = [
  "Al-Fatihah",
  "Al-Baqarah",
  "Aal-E-Imran",
  "An-Nisa",
  "Al-Ma'idah",
  "Al-An'am",
  "Al-A'raf",
  "Al-Anfal",
  "At-Tawbah",
  "Yunus",
  "Hud",
  "Yusuf",
  "Ar-Ra'd",
  "Ibrahim",
  "Al-Hijr",
  "An-Nahl",
  "Al-Isra",
  "Al-Kahf",
  "Maryam",
  "Ta-Ha",
  "Al-Anbiya",
  "Al-Hajj",
  "Al-Mu'minun",
  "An-Nur",
  "Al-Furqan",
  "Ash-Shu'ara",
  "An-Naml",
  "Al-Qasas",
  "Al-Ankabut",
  "Ar-Rum",
  "Luqman",
  "As-Sajdah",
  "Al-Ahzab",
  "Saba",
  "Fatir",
  "Ya-Sin",
  "As-Saffat",
  "Sad",
  "Az-Zumar",
  "Ghafir",
  "Fussilat",
  "Ash-Shura",
  "Az-Zukhruf",
  "Ad-Dukhan",
  "Al-Jathiyah",
  "Al-Ahqaf",
  "Muhammad",
  "Al-Fath",
  "Al-Hujurat",
  "Qaf",
  "Adh-Dhariyat",
  "At-Tur",
  "An-Najm",
  "Al-Qamar",
  "Ar-Rahman",
  "Al-Waqi'ah",
  "Al-Hadid",
  "Al-Mujadila",
  "Al-Hashr",
  "Al-Mumtahanah",
  "As-Saff",
  "Al-Jumu'ah",
  "Al-Munafiqun",
  "At-Taghabun",
  "At-Talaq",
  "At-Tahrim",
  "Al-Mulk",
  "Al-Qalam",
  "Al-Haqqah",
  "Al-Ma'arij",
  "Nuh",
  "Al-Jinn",
  "Al-Muzzammil",
  "Al-Muddaththir",
  "Al-Qiyamah",
  "Al-Insan",
  "Al-Mursalat",
  "An-Naba",
  "An-Nazi'at",
  "Abasa",
  "At-Takwir",
  "Al-Infitar",
  "Al-Mutaffifin",
  "Al-Inshiqaq",
  "Al-Buruj",
  "At-Tariq",
  "Al-A'la",
  "Al-Ghashiyah",
  "Al-Fajr",
  "Al-Balad",
  "Ash-Shams",
  "Al-Layl",
  "Ad-Duha",
  "Ash-Sharh",
  "At-Tin",
  "Al-Alaq",
  "Al-Qadr",
  "Al-Bayyinah",
  "Az-Zalzalah",
  "Al-Adiyat",
  "Al-Qari'ah",
  "At-Takathur",
  "Al-Asr",
  "Al-Humazah",
  "Al-Fil",
  "Quraysh",
  "Al-Ma'un",
  "Al-Kawthar",
  "Al-Kafirun",
  "An-Nasr",
  "Al-Masad",
  "Al-Ikhlas",
  "Al-Falaq",
  "An-Nas",
];

/**
 * The same 114 names in Arabic, unvowelled, as a phone keyboard types them.
 *
 * Arabic queries ("الملك", "سورة الكهف") found nothing in search, because
 * every stored name is a transliteration, which is what these were added
 * for. Since Nov 2026 they are also shown beside the English name
 * (components/surah-arabic.tsx).
 */
export const SURAH_NAMES_ARABIC: readonly string[] = [
  "الفاتحة", "البقرة", "آل عمران", "النساء", "المائدة", "الأنعام", "الأعراف",
  "الأنفال", "التوبة", "يونس", "هود", "يوسف", "الرعد", "إبراهيم", "الحجر",
  "النحل", "الإسراء", "الكهف", "مريم", "طه", "الأنبياء", "الحج", "المؤمنون",
  "النور", "الفرقان", "الشعراء", "النمل", "القصص", "العنكبوت", "الروم",
  "لقمان", "السجدة", "الأحزاب", "سبأ", "فاطر", "يس", "الصافات", "ص", "الزمر",
  "غافر", "فصلت", "الشورى", "الزخرف", "الدخان", "الجاثية", "الأحقاف", "محمد",
  "الفتح", "الحجرات", "ق", "الذاريات", "الطور", "النجم", "القمر", "الرحمن",
  "الواقعة", "الحديد", "المجادلة", "الحشر", "الممتحنة", "الصف", "الجمعة",
  "المنافقون", "التغابن", "الطلاق", "التحريم", "الملك", "القلم", "الحاقة",
  "المعارج", "نوح", "الجن", "المزمل", "المدثر", "القيامة", "الإنسان",
  "المرسلات", "النبأ", "النازعات", "عبس", "التكوير", "الانفطار", "المطففين",
  "الانشقاق", "البروج", "الطارق", "الأعلى", "الغاشية", "الفجر", "البلد",
  "الشمس", "الليل", "الضحى", "الشرح", "التين", "العلق", "القدر", "البينة",
  "الزلزلة", "العاديات", "القارعة", "التكاثر", "العصر", "الهمزة", "الفيل",
  "قريش", "الماعون", "الكوثر", "الكافرون", "النصر", "المسد", "الإخلاص",
  "الفلق", "الناس",
];

export function surahName(number: number | null | undefined): string | null {
  if (!number || number < 1 || number > SURAH_NAMES.length) return null;
  return SURAH_NAMES[number - 1];
}

/**
 * How many ayat each surah has. Index 0 is surah 1. Counted from the vendored
 * corpus (data/quran-uthmani.txt, 6,236 ayat) and kept here as numbers because
 * the corpus can't be imported in the browser, and the forms need it there.
 */
export const SURAH_AYAH_COUNTS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111,
  110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83,
  182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96,
  29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31,
  50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5,
  8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

/**
 * A recitation of the whole surah, not a clip of some of its ayat. A blank
 * range is the whole surah (see Track.ayahStart); so is one typed out in
 * full. No surah, no claim: an untagged recitation is never called whole.
 */
export function isWholeSurah(
  surahNumber: number | null | undefined,
  ayahStart: number | null,
  ayahEnd: number | null,
): boolean {
  if (!surahNumber || surahNumber < 1 || surahNumber > SURAH_AYAH_COUNTS.length) return false;
  const total = SURAH_AYAH_COUNTS[surahNumber - 1];
  return (ayahStart ?? 1) <= 1 && (ayahEnd == null || ayahEnd >= total);
}

/**
 * A recitation the app may call a full surah: whole, and its surah settled —
 * never a draft or a guess still waiting for review ("a wrong label is worse
 * than no label"). The one test for the Full surah mark and the reciter
 * page's Full surahs filter, which used isWholeSurah alone and listed a guess
 * under it (bug dive, Dec 1 2026).
 */
export function shownAsWholeSurah(track: {
  surahNumber: number | null | undefined;
  ayahStart: number | null;
  ayahEnd: number | null;
  needsReview?: boolean | null;
  isDraft?: boolean | null;
}): boolean {
  return !track.needsReview && !track.isDraft && isWholeSurah(track.surahNumber, track.ayahStart, track.ayahEnd);
}

export function ayahCount(surah: number | null | undefined): number | null {
  if (!surah || surah < 1 || surah > SURAH_AYAH_COUNTS.length) return null;
  return SURAH_AYAH_COUNTS[surah - 1];
}

/**
 * What is wrong with an ayah range for this surah, or null when nothing is.
 *
 * Until Nov 2026 a range was only bounded by Al-Baqarah's 286, so "Al-Ikhlas
 * 1-7" saved and was shown — a label claiming ayat that don't exist. A range
 * with no surah has nothing to be checked against and passes.
 */
export function ayahRangeProblem(
  surah: number | null | undefined,
  start: number | null | undefined,
  end: number | null | undefined,
): string | null {
  const count = ayahCount(surah);
  if (count === null) return null;
  const highest = Math.max(start ?? 0, end ?? 0);
  if (highest <= count) return null;
  return `${surahName(surah)} has ${count} ayat.`;
}

/**
 * A range a pipeline arrived at, dropped if the surah can't hold it. Blank
 * rather than clamped: "1-7" on a four-ayah surah says the caption meant
 * something else, and a wrong label is worse than none.
 */
export function rangeThatFits(
  surah: number | null | undefined,
  start: number | null | undefined,
  end: number | null | undefined,
): { ayahStart: number | null; ayahEnd: number | null } {
  if (ayahRangeProblem(surah, start, end)) return { ayahStart: null, ayahEnd: null };
  return { ayahStart: start ?? null, ayahEnd: end ?? null };
}

/**
 * Al-Fatihah, which opens a Taraweeh recording (once per rakah) without being
 * its subject. Shared so detection, splitting and the Add form all agree on
 * which surah gets this treatment.
 */
export const FATIHAH_SURAH_NUMBER = 1;

/**
 * Longest a recitation of Al-Fatihah credibly runs.
 *
 * A bound on the *boundary*, not on the surah: a section the matcher labelled
 * Al-Fatihah but which lasts longer than this is not a long Fatihah, it's a
 * Fatihah with something else on the end of it, and cutting the whole span
 * would take real recitation with it. Measured across the four rakahs of the
 * 27-minute Taraweeh recording this was built against: 51s, 54s, 62s and 70s
 * — against one mislabelled section of 155s that ran 93 seconds into
 * Al-Baqarah 2:25-27 and would have deleted it. 100 clears the longest real
 * one by 43% and the bad one misses it by half.
 *
 * Lives here rather than beside the matcher because both sides need it and
 * only one of them can import the corpus: `tightenFatihahEnd` in
 * lib/detect-boundaries.ts uses it to re-derive an implausible end from the
 * transcript, and lib/track-cleanup.ts — which runs in the browser — uses it
 * to refuse to tick a piece that is *still* too long afterwards.
 */
export const MAX_FATIHAH_SECONDS = 100;

// Title parsing lives in lib/surah-match.ts and lib/parse-title.ts. The old
// substring-based guessSurah was replaced: it matched "sad" inside unrelated
// words and couldn't handle transliteration variants like Yaseen or Noor.
