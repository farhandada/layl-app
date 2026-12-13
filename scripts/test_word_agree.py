"""
Rule 2 of word_times.py (`agree`): the two readings paired by time first, and
what the window holds of another ayah left out of "heard again". Fixtures are
real refusals of Dec 13 2026 as the measurer traced them (forced starts and
the free reading, to the tenth), each "a text word heard twice" before the
change with no word said twice; and two that must stay refused.

    pnpm test:word-agree      (needs FORCED_ALIGN_PYTHON: it imports torch)
"""
import os, sys

sys.path.insert(0, os.path.dirname(__file__))
import word_times as wt  # noqa: E402

CORPUS = os.path.join(os.path.dirname(__file__), "..", "data", "quran-uthmani.txt")
corpus = {}
for line in open(CORPUS, encoding="utf8"):
    p = line.strip().split("|", 2)
    if len(p) == 3:
        corpus[(int(p[0]), int(p[1]))] = [wt.model_spelling(w) for w in p[2].split()]

fails = 0


def check(label, ok, detail=""):
    global fails
    if not ok:
        fails += 1
    print(f"{'ok  ' if ok else 'FAIL'}  {label:<66} {detail}")


def agree(key, forced, free, own):
    wt.LAST_FAULT.clear()
    ok = wt.agree(corpus[key], forced, free, own)
    return ok, dict(wt.LAST_FAULT).get("fault")


# Al-Masad 3 (stored start 13.04): the window opens 0.4s early on the end of
# "kasab", heard "هَبٍ", which is like "lahab".
MASAD = ([13.3, 14.2, 15.2, 15.8],
         [("هَبٍ", 12.7), ("سَيَصْلَىٰ", 13.3), ("نَارًا", 14.2), ("ذَاتَ", 15.2), ("لَهَبٍ", 15.8)])
ok, fault = agree((111, 3), *MASAD, (13.04, 17.0))
check("the ayah before's last sound is not this ayah's word again", ok, str(fault))
ok, fault = agree((111, 3), *MASAD, None)
check("  ...and is, told nothing of where the ayah starts", not ok and "again" in (fault or {}), str(fault))
ok, fault = agree((111, 3), *MASAD, (12.5, 17.0))
check("  ...and is, heard after the ayah's own start", not ok and "again" in (fault or {}), str(fault))

# Al-Anbiya 109: "am" heard "أَنْ" exactly where "am" was placed.
ANBIYA = ([1027.8, 1028.7, 1029.5, 1030.1, 1031.5, 1032.0, 1034.1, 1034.6, 1035.2, 1036.3, 1036.8, 1037.9, 1038.3],
          [("فَإِنْ", 1027.8), ("تَوَلَّوْا", 1028.7), ("فَقُلْ", 1029.5), ("آذَنْتُكُمْ", 1030.1), ("عَلَىٰ", 1031.5),
           ("سَوَاءٍ", 1032.0), ("وَإِنْ", 1034.1), ("أَدْرِي", 1034.6), ("أَقَرِيبٌ", 1035.2), ("أَنْ", 1036.3),
           ("بَعِيدٌ", 1036.8), ("مَا", 1037.9), ("تُوعَدُونَ", 1038.3)])
ok, fault = agree((21, 109), *ANBIYA, (1027.83, 1040.0))
check("a word misheard where it was placed is not another word again", ok, str(fault))
moved = (ANBIYA[0], [(w, t + 1.0) if w == "أَنْ" else (w, t) for w, t in ANBIYA[1]])
ok, fault = agree((21, 109), *moved, (1027.83, 1040.0))
check("  ...heard a second away from any unpaired word, it is", not ok and "again" in (fault or {}), str(fault))

# Ar-Rum 43: "al-qayyimi" heard "الْقَيِّ" + "مِ", and "maradda lahu" glued.
# Paired in order, "min" took "مِ" and the real "min" was a repeat.
RUM = ([757.4, 758.0, 758.7, 759.4, 760.2, 760.8, 761.3, 761.8, 762.3, 762.9, 763.2, 763.8, 764.3, 764.6, 766.6, 768.0],
       [("فَأَقِمْ", 757.4), ("وَجْهَكَ", 758.0), ("لِلدِّينِ", 758.7), ("الْقَيِّ", 759.4), ("مِ", 760.0), ("مِنْ", 760.2),
        ("قَبْلِ", 760.8), ("أَنْ", 761.3), ("يَأْتِيَ", 761.8), ("يَوْمٌ", 762.3), ("لَا", 762.9), ("مَرَدَّلَهُ", 763.2),
        ("مِنَ", 764.3), ("اللَّهِ", 764.6), ("يَوْمَئِذٍ", 766.6), ("يَصَّدَّعُونَ", 768.0)])
ok, fault = agree((30, 43), *RUM, (757.42, 770.0))
check("a stray piece before a word does not take the word's place", ok, str(fault))

# Ghafir 17: "la zulma l-yawm" said, and said again 4s on. A repeat.
GHAFIR = ([298.5, 299.6, 300.7, 301.4, 303.0, 303.9, 305.4, 306.0, 306.8, 313.0, 313.9, 314.8, 315.7],
          [("الْيَوْمَ", 298.5), ("تُجْزَىٰ", 299.6), ("كُلُّ", 300.7), ("نَفْسٍ", 301.4), ("بِمَا", 303.0), ("كَسَبَتْ", 303.9),
           ("لَا", 305.4), ("ظُلْمَ", 306.0), ("الْيَوْمَ", 306.8), ("لَا", 309.3), ("ظُلْم", 309.9), ("الْيَوْْمٌ", 310.7),
           ("إِنَّ", 313.0), ("اللَّهَ", 313.9), ("سَرِيعُ", 314.8), ("الْحِسَابِ", 315.7)])
ok, fault = agree((40, 17), *GHAFIR, (298.0, 318.0))
check("words said again inside the ayah are still a repeat", not ok and "again" in (fault or {}), str(fault))

# Al-Haqqah 17: "yawma'idhin" of the next ayah heard before the next entry
# starts (the stored boundary is late): inside this ayah's time, so refused.
HAQQAH = ([102.8, 103.7, 105.1, 108.1, 108.8, 109.4, 110.1, 110.9, 112.6],
          [("وَالْمَلَكُ", 102.8), ("عَلَىٰ", 103.7), ("أَرْجَائِهَا", 105.1), ("وَيَحْمِلُ", 108.1), ("عَرْشَ", 108.8),
           ("رَبِّكَ", 109.4), ("فَوْقَهُمْ", 110.1), ("يَوْمَئِذٍ", 110.9), ("ثَمَانِيَةٌ", 112.6), ("يَوْمَئِذٍ", 114.1),
           ("تُعْرَى", 116.0)])
ok, fault = agree((69, 17), *HAQQAH, (102.82, 116.5))
check("a word of the ayah heard again before the next entry starts is refused", not ok, str(fault))
ok, fault = agree((69, 17), *HAQQAH, (102.82, 114.0))
check("  ...at or after the next entry's start it is the next ayah's", ok, str(fault))

# A word placed a second from where it was heard is still refused.
late = ([13.3, 14.2, 16.3, 17.0], MASAD[1][1:])
ok, fault = agree((111, 3), *late, (13.04, 18.0))
check("a word placed a second off where it was heard is refused", not ok, str(fault))

print("\nall passed" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)
