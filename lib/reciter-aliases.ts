/**
 * Other spellings of a reciter's name, and the name in Arabic, for search and
 * for recognising an existing reciter (lib/extract-reciter.ts). Never shown,
 * and never a source for the name itself: reciter names
 * are what the owner typed (CLAUDE.md, "no reciter name is inferred").
 *
 * The stored spelling is one of several in use, and some of the common ones
 * sit past the one slip search forgives: "muaiqly", the usual English
 * spelling of Maher Al-Muaiqly (then stored as mp3quran's "Maher Al
 * Meaqli"), found nothing, nor did "jibril" for Youssef
 * Gebril or "abdel basset" for Abdulbasit Abdulsamad. Nor did any Arabic,
 * since no Arabic names are stored. Found by putting 57 spellings through
 * the real matcher against production's reciters (Nov 22 2026).
 *
 * Keyed by the stored name, so a renamed reciter quietly loses these: the
 * failure is the old "nothing matched", never a wrong match. Only the
 * spellings and Arabic names in wide use for these men.
 */
export const RECITER_ALSO_KNOWN_AS: Readonly<Record<string, readonly string[]>> = {
  // Renamed Dec 1 2026 to the spelling of his own channel, the Saudi Press
  // Agency and Quran.com; "Meaqli" is mp3quran's alone.
  "Maher Al-Muaiqly": ["Maher Al Meaqli", "Meaqli", "Muaiqli", "ماهر المعيقلي"],
  "Mishary Alafasi": ["Mishary Rashid Alafasy", "مشاري العفاسي", "مشاري راشد العفاسي"],
  "Abdulbasit Abdulsamad": ["Abdel Basset Abdel Samad", "Abd al-Basit Abd as-Samad", "عبد الباسط عبد الصمد", "عبدالباسط عبدالصمد"],
  "Mohammed Siddiq Al-Minshawi": ["محمد صديق المنشاوي"],
  "Saud Al-Shuraim": ["سعود الشريم"],
  "Yasser Al-Dosari": ["ياسر الدوسري"],
  "Abu Bakr Al Shatri": ["أبو بكر الشاطري"],
  "Hani Arrifai": ["Hani Ar-Rifai", "هاني الرفاعي"],
  "Ahmad Al-Ajmy": ["أحمد العجمي"],
  // Seeded from mp3quran Dec 10 2026 under the spellings in wide use; the
  // first alias of each is mp3quran's own.
  "Abdul Rahman Al-Sudais": ["Abdulrahman Alsudaes", "Sudais", "Abdurrahman As-Sudais", "عبدالرحمن السديس", "عبد الرحمن السديس"],
  "Mahmoud Khalil Al-Husary": ["Mahmoud Khalil Al-Hussary", "Husary", "Hussary", "Al-Husari", "محمود خليل الحصري"],
  "Muhammad Ayyub": ["Mohammed Ayyub", "Ayoub", "محمد أيوب"],
  "Ali Jaber": ["Ali Jabir", "علي جابر"],
  "Raad Al-Kurdi": ["Raad Al Kurdi", "Raad Muhammad Al-Kurdi", "رعد الكردي", "رعد محمد الكردي"],
  "Idrees Abkar": ["Idrees Abkr", "Idris Abkar", "إدريس أبكر"],
  "Nasser Al-Qatami": ["Nasser Alqatami", "Qatami", "ناصر القطامي"],
  "Bandar Baleela": ["Bandar Balilah", "Bandar Balila", "بندر بليله", "بندر بليلة"],
  "Khalid Al-Jalil": ["Khalid Al-Jileel", "Khalid Al-Jaleel", "خالد الجليل"],
  "Fares Abbad": ["Faris Abbad", "فارس عباد"],
  "Saad Al-Ghamdi": ["سعد الغامدي"],
  "Youssef Gebril": ["Jibril", "Jibreel"],
  // Seeded Dec 3 2026 from mp3quran, which spells him "Hasan Saleh".
  "Hassan Saleh": ["Hasan Saleh", "حسن صالح"],
};

export function reciterAlsoKnownAs(name: string | null | undefined): readonly string[] {
  return name ? (RECITER_ALSO_KNOWN_AS[name] ?? []) : [];
}
