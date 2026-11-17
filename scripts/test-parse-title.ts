/**
 * Sweeps parseTitle over the title shapes the bracketed-range rule is meant to
 * catch, and the near misses it must not. Exits non-zero on any disagreement.
 */
import { captionIsATitle, parseTitle } from "@/lib/parse-title";

type Case = {
  title: string;
  /** "surah:start-end", "surah:-" for a named surah with no range, "2 candidates: ..." */
  expect: string;
  why: string;
};

const CASES: Case[] = [
  // --- a list after one "Surah". A real YouTube title, Nov 2026, read as
  // Abasa alone — so the import didn't know it held seven surahs.
  {
    title: 'Mohamed Ahmed Hasan | Surah Abasa, Ghashiyah, Al-Fajr, Al-Balad, Ash-Shams, Al-Lail, and Adh-Dhuha"',
    expect: "candidates: Abasa ---, Al-Ghashiyah ---, Al-Fajr ---, Al-Balad ---, Ash-Shams ---, Al-Layl ---, Ad-Duha ---",
    why: "every name in a comma list after Surah is announced",
  },
  {
    title: "Surah Ar-Rahman by Sheikh Ibrahim",
    expect: "Ar-Rahman:-",
    why: "a name after 'by Sheikh' is a person, not the next item of a list",
  },
  // --- Arabic captions. "سورة السجدة" came in on a real reel in Nov 2026 and
  // was read as nothing; the audio had to name it.
  { title: "سورة السجدة", expect: "As-Sajdah:-", why: "the reel caption that went unread" },
  { title: "سُورَةُ الكَهْفِ", expect: "Al-Kahf:-", why: "written with its vowel marks" },
  { title: "سورة الملك ١-١٠", expect: "Al-Mulk:1-10", why: "a range in Arabic-Indic digits" },
  { title: "سوره ال عمران", expect: "Aal-E-Imran:-", why: "two-word name, keyboard spellings" },
  { title: "تلاوة خاشعة من سورة يس للشيخ ماهر المعيقلي", expect: "Ya-Sin:-", why: "announced inside a sentence" },
  {
    title: "الملك لله وحده، والفتح قريب",
    expect: "no surah",
    why: "الملك and الفتح as everyday words, with no سورة — never a label",
  },
  { title: "سورة", expect: "no surah", why: "the word alone" },
  // --- the shape this change is for
  {
    title: "Abdullah Abualnaja | Surah Al-Ma'idah (20–26) | Surah Al-Isra (9–14)",
    expect: "candidates: Al-Ma'idah 20-26, Al-Isra 9-14",
    why: "the link under test — two surahs, each with its own bracketed range",
  },
  {
    title: "Surah Al-Mulk (1-30) | Beautiful Recitation",
    expect: "Al-Mulk:1-30",
    why: "single surah, bracketed range, hyphen",
  },
  {
    title: "Surah Al-Kahf [1–10]",
    expect: "Al-Kahf:1-10",
    why: "square brackets, en dash",
  },
  {
    title: "Surah Ya-Sin ( 12 - 27 ) tilawah",
    expect: "Ya-Sin:12-27",
    why: "spaces inside the brackets",
  },

  // --- the same range written without brackets
  {
    title: "Surah An-Nas 1-6",
    expect: "An-Nas:1-6",
    why: "bare range straight after the name",
  },
  {
    title: "Surah Al-Mulk — 1 to 30 | Night recitation",
    expect: "Al-Mulk:1-30",
    why: "em-dash separator and a worded range",
  },
  {
    title: "Al-Baqarah 285-286",
    expect: "Al-Baqarah:285-286",
    why: "no 'Surah' prefix, no brackets",
  },
  {
    title: "Surah Qaf 1-45 + Surah Adh-Dhariyat 1-30",
    expect: "candidates: Qaf 1-45, Adh-Dhariyat 1-30",
    why: "bare ranges split per surah, same as the explicit form",
  },

  // --- must keep working exactly as before
  {
    title: "Surah Al-Baqarah Ayah 1-20",
    expect: "Al-Baqarah:1-20",
    why: "explicit ayah word still wins",
  },
  {
    title: "Quran 2:255-256",
    expect: "Al-Baqarah:255-256",
    why: "colon form untouched",
  },
  {
    title: "Surah Qaf, Ayah 1-45 + Surah Adh-Dhariyat, Ayah 1-30",
    expect: "candidates: Qaf 1-45, Adh-Dhariyat 1-30",
    why: "per-surah ranges from the explicit form",
  },

  // --- near misses: the range must stay blank
  {
    title: "Surah Al-Kahf (Part 1-2)",
    expect: "Al-Kahf:-",
    why: "a word before the digits means it isn't a range of ayat",
  },
  {
    title: "Surah Al-Mulk (2024)",
    expect: "Al-Mulk:-",
    why: "a lone number is a year, not an ayah",
  },
  {
    title: "Surah Ar-Rahman (55)",
    expect: "Ar-Rahman:-",
    why: "a lone number is the surah's own number",
  },
  {
    title: "Surah Yusuf | 128 kbps | (2019-2020)",
    expect: "Yusuf:-",
    why: "a digit intervenes before the range, so the anchor breaks",
  },
  {
    title: "Surah Al-Kahf Part 1-2",
    expect: "Al-Kahf:-",
    why: "a word between the name and the digits disqualifies the bare form too",
  },
  {
    title: "Surah Ya-Sin full recitation 1-83",
    expect: "Ya-Sin:-",
    why: "same rule — 'full recitation' is not a separator",
  },
  {
    title: "Surah Al-Fatihah 1080p HD",
    expect: "Al-Fatihah:-",
    why: "a lone number, however large, is not a range",
  },
  // People and prayers named after surahs. All three captions are real, off
  // TikTok, and before Nov 2026 the first filed Aal-E-Imran 75-80 as Surah
  // Ar-Rahman and the second filed an adhan as Surah Al-Fajr.
  {
    title: "Sheikh Abdul Rahman Al-Sudais leading Salatul Taraweeh in Masjid Al-Haram tonight",
    expect: "no surah",
    why: "Abdul Rahman is the reciter, not Ar-Rahman",
  },
  {
    title: "Salatul Fajr Athan In Masjid Nabawi By Sheikh Hassan Khashuqji",
    expect: "no surah",
    why: "Fajr is the prayer the adhan was for",
  },
  {
    title: "Quran recitation by Qari Yusuf Kalo",
    expect: "no surah",
    why: "a title in front of the name makes it a person",
  },
  {
    title: "Surah Ar-Rahman - Sheikh Abdul Rahman Al-Sudais",
    expect: "Ar-Rahman:-",
    why: "the announced surah still stands beside the reciter of the same name",
  },
  {
    title: "Qari Yusuf recites Surah Yusuf 1-20",
    expect: "Yusuf:1-20",
    why: "the same, where the two are the same word",
  },
];

function describe(title: string): string {
  const p = parseTitle(title);
  if (p.candidates.length > 1) {
    return `candidates: ${p.candidates
      .map((c) => `${c.name} ${c.ayahStart ?? "-"}-${c.ayahEnd ?? "-"}`)
      .join(", ")}`;
  }
  if (p.candidates.length === 0) return "no surah";
  return `${p.surahName}:${
    p.ayahStart === null ? "-" : `${p.ayahStart}-${p.ayahEnd}`
  }`;
}

let failed = 0;

// Which captions can stand as a title. All but the last two are real.
for (const [caption, expected, why] of [
  ["#تلاوة_مؤثرة #المدينة_المنورة #أحمد_الحذيفي #قرآن #خشوع", false, "hashtags and nothing else"],
  ["#حجازي #تراويح #المدينة_المنورة #قرآن #خشوع", false, "the same"],
  ["🤍 #quran #fyp", false, "an emoji is not a word"],
  ["Video by echoesofharamain", false, "the placeholder a site writes when there is no caption"],
  ["Quran #recitation", false, "one stray word"],
  ["", false, "nothing"],
  ["A humble recitation of Sheikh Dr. Abdullah Al-Juhani", true, "somebody wrote this"],
  ["Surah Al-Mulk (1-30) | Beautiful Recitation", true, "a title that names the surah is still a title"],
  ["سورة الكهف #قرآن", true, "two Arabic words beside a hashtag"],
] as const) {
  const got = captionIsATitle(caption);
  const ok = got === expected;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  title? ${JSON.stringify(caption).slice(0, 60)} -> ${got}  (${why})`);
}

for (const c of CASES) {
  const got = describe(c.title);
  const ok = got === c.expect;
  if (!ok) failed++;
  console.log(
    `${ok ? "ok  " : "FAIL"}  ${c.title}\n        got ${got}\n        want ${c.expect}  (${c.why})`,
  );
}

console.log(`\n${CASES.length - failed}/${CASES.length} passed`);
process.exit(failed === 0 ? 0 : 1);
