/**
 * The other names a surah goes by, and the spellings of its name the
 * matcher's folding can't reach, for search only. Never shown.
 *
 * Search matched the one name each surah is stored under, so the names
 * people actually say came back "Nothing matched": Tabarak for Al-Mulk,
 * Alam Nashrah for Ash-Sharh, Tabbat or Lahab for Al-Masad, Bani Isra'il for
 * Al-Isra, Ad-Dahr for Al-Insan, 'Amma for An-Naba. And a few spellings sit
 * more than the one slip `matchWord` forgives from the stored name: "kausar"
 * (Al-Kawthar), "fateha", "zilzal", "zariyat", "mudassir", "mumtahina".
 * Found by putting 170 spellings through the real matcher (Nov 22 2026);
 * every one here found nothing before. `pnpm test:search` carries them.
 *
 * Left out on purpose: Al-Mu'min for Ghafir and Ha Mim Sajdah for Fussilat,
 * which put those above Al-Mu'minun and As-Sajdah, the surahs "mumin" and
 * "sajdah" are typed for.
 *
 * Kept to names in wide use, since each is a way for a query to land:
 * alternate names from the tradition and the commonest English-keyboard
 * spellings, not every variant there is. Free of imports, for the test.
 */
export const SURAH_ALSO_KNOWN_AS: Readonly<Record<number, readonly string[]>> = {
  1: ["Fateha", "Faatiha", "Umm al-Kitab"],
  2: ["Bakara", "Bakarah"],
  9: ["Tauba", "Bara'ah", "براءة"],
  17: ["Bani Isra'il", "Bani Israel", "بني إسرائيل"],
  45: ["Jasiya", "Jasiyah"],
  47: ["Al-Qital"],
  50: ["Qaaf", "قاف"],
  51: ["Az-Zariyat", "Zariyat"],
  56: ["Wakia", "Wakiah", "Waqiya"],
  60: ["Mumtahina", "Mumtahinah"],
  67: ["Tabarak", "Tabaraka", "تبارك"],
  74: ["Muddathir", "Mudassir", "Mudathir"],
  76: ["Ad-Dahr", "الدهر"],
  78: ["Amma", "عم"],
  83: ["At-Tatfif"],
  93: ["Zuha", "Az-Zuha"],
  94: ["Al-Inshirah", "Inshirah", "Alam Nashrah", "ألم نشرح"],
  97: ["Al-Qadar"],
  99: ["Zilzal", "Zilzaal", "Az-Zilzal"],
  108: ["Kausar", "Kauser", "Kowsar"],
  111: ["Al-Lahab", "Tabbat", "تبت"],
};

export function surahAlsoKnownAs(surah: number | null | undefined): readonly string[] {
  return surah ? (SURAH_ALSO_KNOWN_AS[surah] ?? []) : [];
}
