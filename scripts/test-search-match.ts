/**
 * What search finds, and — more to the point — what it must not.
 *
 *   pnpm test:search
 *
 * Every positive here is something that was typed into the search box on a
 * phone and came back "Nothing matched". Every negative is the price of
 * forgiving them: a matcher loose enough to read "yaseen" as Ya-Sin is one
 * careless rule away from reading "nas" as An-Nur.
 */
import { SURAH_NAMES, SURAH_NAMES_ARABIC } from "../lib/surahs";
import { surahAlsoKnownAs } from "../lib/surah-aliases";
import { reciterAlsoKnownAs } from "../lib/reciter-aliases";
import { parseVerse } from "../lib/verse-query";
import { juzSurahs, nameOf, queryTokens, scoreName, scoreTrack, worthShowing } from "../lib/search-match";

let failures = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`);
}

const RECITERS = [
  "Maher Al-Muaiqly", "Mishary Alafasi", "Yasser Al-Dosari", "Abdulbasit Abdulsamad",
  "Abu Bakr Al Shatri", "Ahmed Ali", "Mohammed Siddiq Al-Minshawi", "Saad Al-Ghamdi",
];

/** Surah names a query finds, by name alone. */
function surahs(query: string): string[] {
  const tokens = queryTokens(query);
  return SURAH_NAMES.filter(
    (name, i) =>
      scoreTrack(tokens, {
        surah: nameOf(name),
        title: nameOf(name),
        reciter: nameOf(""),
        surahNumber: i + 1,
      }) > 0,
  );
}
const reciters = (query: string) =>
  RECITERS.filter((r) => scoreName(queryTokens(query), nameOf(r), reciterAlsoKnownAs(r).map(nameOf)) > 0);

// The report that started this: the name without its hyphen.
check('"al kahf"', surahs("al kahf"), ["Al-Kahf"]);
check('"Al-Kahf"', surahs("Al-Kahf"), ["Al-Kahf"]);
check('"kahf"', surahs("kahf"), ["Al-Kahf"]);
check('"alkahf", run together', surahs("alkahf"), ["Al-Kahf"]);
check('"el kahf", the other article', surahs("el kahf"), ["Al-Kahf"]);
check('"surah kahf"', surahs("surah kahf"), ["Al-Kahf"]);
check('"kahaf", one letter out', surahs("kahaf"), ["Al-Kahf"]);
check('"kah", still typing', surahs("kah"), ["Al-Kahf"]);

// Spellings transliteration can't agree on.
check('"yaseen"', surahs("yaseen"), ["Ya-Sin"]);
check('"yasin"', surahs("yasin"), ["Ya-Sin"]);
check('"ya sin"', surahs("ya sin"), ["Ya-Sin"]);
check('"baqara"', surahs("baqara"), ["Al-Baqarah"]);
check('"imran"', surahs("imran"), ["Aal-E-Imran"]);
check('"maidah", no apostrophe', surahs("maidah"), ["Al-Ma'idah"]);
check('"noor"', surahs("noor"), ["An-Nur"]);
check('"mulk"', surahs("mulk"), ["Al-Mulk"]);
check('"36" is a surah number', surahs("36"), ["Ya-Sin"]);
check('"55" is Ar-Rahman, not 5', surahs("55"), ["Ar-Rahman"]);
check('"114" is An-Nas, not 14', surahs("114"), ["An-Nas"]);
check('"100" is Al-Adiyat, not 10', surahs("100"), [SURAH_NAMES[99]]);

// What forgiveness must not buy.
check('"kahf" is not Qaf', surahs("kahf").includes("Qaf"), false);
// Two neighbouring letters swapped is one slip, not two.
check('"khaf", two letters swapped, is Al-Kahf', surahs("khaf"), ["Al-Kahf"]);
check('"bqaarah" is Al-Baqarah', surahs("bqaarah").includes("Al-Baqarah"), true);
check('"khaf" is still not Qaf', surahs("khaf").includes("Qaf"), false);
check('"qaf" is not Al-Kahf', surahs("qaf").includes("Al-Kahf"), false);
check('"nas" is not An-Nur', surahs("nas").includes("An-Nur"), false);
check('"nas" finds An-Nas', surahs("nas").includes("An-Nas"), true);
check('"rahman" is one surah', surahs("rahman"), ["Ar-Rahman"]);
check('a word that is no surah finds none', surahs("xyzzy"), []);

// Reciters.
check('"maher"', reciters("maher"), ["Maher Al-Muaiqly"]);
check('"mishari"', reciters("mishari"), ["Mishary Alafasi"]);
check('"afasy"', reciters("afasy"), ["Mishary Alafasi"]);
check('"abdul basit"', reciters("abdul basit"), ["Abdulbasit Abdulsamad"]);
check('"minshawi"', reciters("minshawi"), ["Mohammed Siddiq Al-Minshawi"]);
check('"muhammad" finds Mohammed', reciters("muhammad"), ["Mohammed Siddiq Al-Minshawi"]);
check('"ali" is one reciter, not every Al-', reciters("ali"), ["Ahmed Ali"]);
// Spellings and Arabic names from lib/reciter-aliases.ts; each found
// nothing before it (Nov 22 2026). Production's names, as stored.
check('"muaiqly" is Maher', reciters("muaiqly"), ["Maher Al-Muaiqly"]);
check('"meaqli", the old spelling, is Maher', reciters("meaqli"), ["Maher Al-Muaiqly"]);
check('"maher al muaiqly"', reciters("maher al muaiqly"), ["Maher Al-Muaiqly"]);
check('"ماهر" is Maher', reciters("ماهر"), ["Maher Al-Muaiqly"]);
check('"العفاسي" is Mishary', reciters("العفاسي"), ["Mishary Alafasi"]);
check('"عبد الباسط" is Abdulbasit', reciters("عبد الباسط"), ["Abdulbasit Abdulsamad"]);
check('"abdel basset" is Abdulbasit', reciters("abdel basset"), ["Abdulbasit Abdulsamad"]);
// A slip in the first letter makes another name.
check('"husary", not in the library, is not Al-Dosari', reciters("husary"), []);
check('"dossari" is still Al-Dosari', reciters("dossari"), ["Yasser Al-Dosari"]);

// One ayah, however it's typed (lib/verse-query.ts).
{
  const v = (q: string) => {
    const r = parseVerse(q);
    return r && [`${r.surah}:${r.ayah}`, ...r.reciter].join(" ");
  };
  for (const [typed, want] of [
    ["2:255", "2:255"], ["2.255", "2:255"], ["2 255", "2:255"], ["2 : 255", "2:255"], ["٢:٢٥٥", "2:255"],
    ["kahf 10", "18:10"], ["al-kahf 10", "18:10"], ["surah kahf ayah 10", "18:10"], ["kahf verse 10", "18:10"],
    ["surah 18 ayah 10", "18:10"], ["kahf 1-10", "18:1"], ["2:285-286", "2:285"], ["baqarah 2:255", "2:255"],
    ["الكهف ١٠", "18:10"], ["mulk 1", "67:1"], ["yaseen 9", "36:9"], ["ya sin 9", "36:9"], ["nas 3", "114:3"],
    ["ayat al kursi", "2:255"], ["ayatul kursi", "2:255"], ["ayatulkursi", "2:255"], ["kursi", "2:255"], ["آية الكرسي", "2:255"],
    ["maher 2:255", "2:255 mahar"], ["maher kahf 10", "18:10 mahar"], ["kahf 10 maher", "18:10 mahar"], ["ayatul kursi maher", "2:255 mahar"],
    // Not a verse: past the surah's end, no surah named, or a number alone.
    ["2:300", null], ["2:0", null], ["115:1", null], ["0:1", null], ["255", null], ["36", null], ["maher 18", null],
    ["juz 30", null], ["juz 1 5", null], ["kahf", null], ["kahf 111", null], ["maher", null], ["1 2 3", null], ["al 5", null],
  ] as const) check(`"${typed}" ${want ? `is ${want}` : "is no verse"}`, v(typed), want);
  // Words that change the meaning are left over, and no reciter has them.
  check('"last 2 ayat of baqarah" is not Al-Baqarah 2', v("last 2 ayat of baqarah"), "2:2 last");
  check("since nobody is called that", reciters("last"), []);
}

// Words from two fields make one recitation.
{
  const track = (reciter: string, surah: string, n: number) => ({
    surah: nameOf(surah), title: nameOf(surah), reciter: nameOf(reciter), surahNumber: n,
  });
  const q = queryTokens("maher kahf");
  check('"maher kahf" is Maher\'s Al-Kahf', scoreTrack(q, track("Maher Al-Muaiqly", "Al-Kahf", 18)) > 0, true);
  check("and not his Al-Baqarah", scoreTrack(q, track("Maher Al-Muaiqly", "Al-Baqarah", 2)), 0);
  check("nor anyone else's Al-Kahf", scoreTrack(q, track("Yasser Al-Dosari", "Al-Kahf", 18)), 0);
  check(
    "an exact name outranks a prefix of another",
    scoreTrack(queryTokens("nas"), track("x", "An-Nas", 114)) >
      scoreTrack(queryTokens("nas"), track("x", "An-Nasr", 110)),
    true,
  );
}

// What the screen shows: everything that matched, narrowed the way
// searchTracks narrows it once something matched exactly. Each of the near
// misses below was really returned beside the right answer in Nov 2026.
function shown(query: string): string[] {
  const tokens = queryTokens(query);
  const scored = SURAH_NAMES.map((name, i) => ({
    name,
    score: scoreTrack(tokens, {
      surah: nameOf(name),
      surahArabic: nameOf(SURAH_NAMES_ARABIC[i]),
      surahAlso: surahAlsoKnownAs(i + 1).map(nameOf),
      title: nameOf(name),
      reciter: nameOf(""),
      surahNumber: i + 1,
    }),
  }));
  const best = Math.max(0, ...scored.map((x) => x.score));
  return scored.filter((x) => worthShowing(x.score, best, tokens.length)).map((x) => x.name);
}
check('"falaq" is Al-Falaq, not At-Talaq or Al-Alaq', shown("falaq"), ["Al-Falaq"]);
check('"naba" is An-Naba, not Saba', shown("naba"), ["An-Naba"]);
check('"nas" still offers An-Nasr while typing', shown("nas"), ["An-Nasr", "An-Nas"]);
check('"kah" still finds Al-Kahf', shown("kah"), ["Al-Kahf"]);
check('"baqra", nothing exact, keeps the near miss', shown("baqra"), ["Al-Baqarah"]);

// The other names surahs go by, and spellings past one slip. Each found
// nothing before lib/surah-aliases.ts (Nov 22 2026).
check('"tabarak" is Al-Mulk', shown("tabarak"), ["Al-Mulk"]);
check('"تبارك" is Al-Mulk', shown("تبارك"), ["Al-Mulk"]);
check('"alam nashrah" is Ash-Sharh', shown("alam nashrah"), ["Ash-Sharh"]);
check('"inshirah" is Ash-Sharh', shown("inshirah"), ["Ash-Sharh"]);
check('"lahab" is Al-Masad', shown("lahab"), ["Al-Masad"]);
check('"bani israil" is Al-Isra', shown("bani israil"), ["Al-Isra"]);
check('"dahr" is Al-Insan', shown("dahr"), ["Al-Insan"]);
check('"amma" is An-Naba', shown("amma"), ["An-Naba"]);
check('"kausar" is Al-Kawthar', shown("kausar"), ["Al-Kawthar"]);
check('"fateha" is Al-Fatihah', shown("fateha"), ["Al-Fatihah"]);
check('"zilzal" is Az-Zalzalah', shown("zilzal"), ["Az-Zalzalah"]);
check('"zariyat" is Adh-Dhariyat', shown("zariyat"), ["Adh-Dhariyat"]);
check('"mudassir" is Al-Muddaththir', shown("mudassir"), ["Al-Muddaththir"]);
check('"qadar" is Al-Qadr, not Al-Qamar', shown("qadar"), ["Al-Qadr"]);
check('"zuha" is Ad-Duha', shown("zuha"), ["Ad-Duha"]);
// And what the other names must not take.
check('"nas" does not reach Ash-Sharh through Nashrah', shown("nas").includes("Ash-Sharh"), false);
check('"mumin" is Al-Mu\'minun alone', shown("mumin"), ["Al-Mu'minun"]);
check('"sajdah" is As-Sajdah alone', shown("sajdah"), ["As-Sajdah"]);

// Arabic, as a phone keyboard types it.
check('"الملك"', shown("الملك"), ["Al-Mulk"]);
check('"سورة الكهف"', shown("سورة الكهف"), ["Al-Kahf"]);
check('"الكهف" with vowel marks', shown("الْكَهْف"), ["Al-Kahf"]);
check('"يس"', shown("يس"), ["Ya-Sin"]);
check('"ال عمران", hamza dropped', shown("ال عمران"), ["Aal-E-Imran"]);
check('"الاخلاص", no hamza on the alif', shown("الاخلاص"), ["Al-Ikhlas"]);
check('"الرحمن" is one surah', shown("الرحمن"), ["Ar-Rahman"]);
check('"البقره", haa for taa marbuta', shown("البقره"), ["Al-Baqarah"]);

// Typed on a phone and found nothing, or the wrong man's (Dec 22 2026).
check('"ali imran" is the surah', shown("ali imran"), ["Aal-E-Imran"]);
check('"surah ali imran"', shown("surah ali imran"), ["Aal-E-Imran"]);
check('"ali" alone is still a name, not surah 3', shown("ali").includes("Aal-E-Imran"), false);
check('"ali" still finds Ahmed Ali', reciters("ali").includes("Ahmed Ali"), true);
check('"tauba"', shown("tauba"), ["At-Tawbah"]);
check('"wakia"', shown("wakia"), ["Al-Waqi'ah"]);
check('"bakara"', shown("bakara"), ["Al-Baqarah"]);
check('"jasiya"', shown("jasiya"), ["Al-Jathiyah"]);
check('"قاف"', shown("قاف"), ["Qaf"]);
check('"عبدالباسط", joined', reciters("عبدالباسط"), ["Abdulbasit Abdulsamad"]);
check('"١٨" is 18', shown("١٨"), ["Al-Kahf"]);
check('"سورة ١٨"', shown("سورة ١٨"), ["Al-Kahf"]);
check('"جزء ٣٠"', juzSurahs("جزء ٣٠"), [78, 114]);
for (const q of ["ayat ul kursi", "ayat-ul-kursi", "aayatul kursi", "ayatul kursi", "ayat al kursi"])
  check(`"${q}" is 2:255 by anyone`, parseVerse(q), { surah: 2, ayah: 255, reciter: [] });
check('"ali imran 10" is an ayah', parseVerse("ali imran 10"), { surah: 3, ayah: 10, reciter: [] });

// Juz by name, only where the juz is whole surahs.
check('"juz amma"', juzSurahs("juz amma"), [78, 114]);
check('"juz 30"', juzSurahs("juz 30"), [78, 114]);
check('"para 30"', juzSurahs("para 30"), [78, 114]);
check('"juz tabarak"', juzSurahs("juz tabarak"), [67, 77]);
check('"جزء عم"', juzSurahs("جزء عم"), [78, 114]);
check('"juz 15" is not answered as whole surahs', juzSurahs("juz 15"), null);
check('"amma" alone is not a juz query', juzSurahs("amma"), null);

console.log(failures === 0 ? "\nall good" : `\n${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
