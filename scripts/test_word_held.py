"""
Rule 3 of word_times.py on one held stretch (`another_word_in`): a long word
heard in pieces of itself is itself (`only_itself`), anything more is still
another word. Every fixture is what the model gave for that stretch read
alone (Dec 13 2026, the ledger's refusals re-read), in order.

    pnpm test:word-held      (needs FORCED_ALIGN_PYTHON: it imports torch)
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
    print(f"{'ok  ' if ok else 'FAIL'}  {label:<64} {detail}")


def verdict(surah, ayah, held, heard):
    words = corpus[(surah, ayah)]
    k = next(i for i, w in enumerate(words) if wt.norm(w) == wt.norm(held))
    return wt.another_word_in(words, k, heard)


def refused_before(surah, ayah, held, heard):
    """The same stretch with `only_itself` off: the fixture is a real refusal."""
    keep = wt.only_itself
    wt.only_itself = lambda word, heard: False
    try:
        return verdict(surah, ayah, held, heard) is not None
    finally:
        wt.only_itself = keep


# Itself, in pieces: each was refused (a piece passes for another word of
# its ayah) and is now only the held word.
ITSELF = [
    (20, 71, "وَأَرْجُلَكُمْ", ["وَأَرْجُ", "لَكُمْ"]),   # "lakum" is in the ayah
    (8, 71, "مِنْهُمْ", ["مِنْ", "هُمْ"]),
    (2, 181, "عَلِيمٌ", ["عَل"]),                       # held 3.0s; "ala" is in the ayah
    (46, 17, "يَسْتَغِيثَانِ", ["يَسْتَغِي", "ثَانِ"]),
]
for surah, ayah, held, heard in ITSELF:
    check(f"{surah}:{ayah} {held} heard as its own pieces is itself",
          verdict(surah, ayah, held, heard) is None, " + ".join(heard))
    check(f"{surah}:{ayah} was refused without the rule",
          refused_before(surah, ayah, held, heard))

# Still another word.
STILL = [
    # Maryam 18: the word whole, then the next word (مِنكَ) inside its light.
    (19, 18, "بِالرَّحْمَٰنِ", ["بِالرَّحْمَـٰنِ", "مِن"]),
    # A lone "min" late in it: 2 letters of 7, not the word.
    (19, 18, "بِالرَّحْمَٰنِ", ["مِن"]),
    # Al-Ajmy's Maryam 69, the stretch rule 3 was written for: "ayyuhum"
    # lit through "ashaddu 'ala r-rahm...", then back.
    (19, 69, "أَيُّهُمْ", ["أَشَدُّ", "عَلَى", "الرَّحْمَ"]),
    # The next word said inside the held one (Al-Isra 28, Al-Baqarah 35).
    (17, 28, "فَقُلْ", ["فَقُلْ", "لَهُمْ"]),
    (2, 35, "وَكُلَا", ["وَكُلَا", "مِنْهَا"]),
]
for surah, ayah, held, heard in STILL:
    check(f"{surah}:{ayah} {held} holding more is still refused",
          verdict(surah, ayah, held, heard) is not None, " + ".join(heard))

# A piece misheard is not a piece: exact letters only (Maryam 42).
check("a misheard piece is not the word", not wt.only_itself("يَاأَبَتِ", ["كَا", "أَبَتِ"]))
check("pieces out of order are not the word", not wt.only_itself("مِنْهُمْ", ["هُمْ", "مِنْ"]))
check("the same piece twice is not the word", not wt.only_itself("مِنْهُمْ", ["مِنْ", "مِنْ"]))
check("nothing heard is not the word", not wt.only_itself("عَلِيمٌ", []))
check("under half the word is not the word", not wt.only_itself("يَاأَيُّهَا", ["يَا"]))

print("\nall passed" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)
