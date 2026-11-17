import { SURAH_NAMES_ARABIC } from "@/lib/surahs";

/**
 * A surah's name in Arabic, beside the English one, so the library reads as
 * the Qur'an's own and not only as transliteration (the user's pick, Nov 2026,
 * after Impeccable's critique found no Arabic anywhere on Home).
 *
 * Drawn only from `surahNumber`, the surah the track is filed under — never
 * parsed out of a title — so it can't say something the label doesn't; with
 * no surah there is nothing to show, which is the right answer for an
 * untagged track. Hidden from VoiceOver: the English beside it says the same.
 * Set in Amiri, a naskh face, because the system's Arabic fallback is a
 * plain UI sans that reads like a caption rather than a surah's name.
 */
export default function SurahArabic({
  number,
  className = "",
}: {
  number: number | null | undefined;
  className?: string;
}) {
  const name = number ? SURAH_NAMES_ARABIC[number - 1] : undefined;
  if (!name) return null;
  return (
    <span aria-hidden lang="ar" dir="rtl" className={`font-arabic shrink-0 leading-none ${className}`}>
      {name}
    </span>
  );
}
