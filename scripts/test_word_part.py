"""
`groups_in_part` of word_times.py: an ayah lit word by word in part (the
owner, Dec 14 2026: "if an ayah has most of it lit but some not, thats
fine", the words not proven to "light together"). The light changes only on
a proven word's start, and whatever is lit holds only its own words.

    pnpm test:word-part      (needs FORCED_ALIGN_PYTHON: it imports torch)
"""
import os, sys

sys.path.insert(0, os.path.dirname(__file__))
import word_times as wt  # noqa: E402

fails = 0


def check(label, ok, detail=""):
    global fails
    if not ok:
        fails += 1
    print(f"{'ok  ' if ok else 'FAIL'}  {label:<66} {detail}")


# Al-Hujurat 10's close: wattaqu llaha la'allakum turhamun, and a word before.
words = ["أَخَوَيْكُمْ", "وَاتَّقُوا", "اللَّهَ", "لَعَلَّكُمْ", "تُرْحَمُونَ"]
at = [10.0, 11.0, 12.0, 13.0, 14.0]
nothing = lambda lo, hi, a, b: []  # noqa: E731
shape = lambda spans: None if spans is None else [(lo, hi, x) for lo, hi, x in spans]  # noqa: E731

got = wt.groups_in_part(words, at, [True, True, False, True, True], [], 9.8, 15.0, nothing)
check("a word not proven is lit with the proven word before it",
      shape(got) == [(0, 0, 10.0), (1, 2, 11.0), (3, 3, 13.0), (4, 4, 14.0)], str(got))
check("…so the light changes only on proven starts",
      all(x in (10.0, 11.0, 13.0, 14.0) for _, _, x in got))
got = wt.groups_in_part(words, at, [False, False, True, True, True], [], 9.8, 15.0, nothing)
check("the first words not proven: lit from the ayah's own start",
      shape(got) == [(0, 1, 9.8), (2, 2, 12.0), (3, 3, 13.0), (4, 4, 14.0)], str(got))
got = wt.groups_in_part(words, at, [True, True, True, False, False], [], 9.8, 15.0, nothing)
check("the last words not proven: one group to the ayah's end", shape(got) == [(0, 0, 10.0), (1, 1, 11.0), (2, 4, 12.0)], str(got))
check("no word proven: the ayah whole, nothing stored",
      wt.groups_in_part(words, at, [False] * 5, [], 9.8, 15.0, nothing) is None)
check("only the first proven: the ayah whole, nothing stored",
      wt.groups_in_part(words, at, [True, False, False, False, False], [], 9.8, 15.0, nothing) is None)

# He goes back: "wattaqu llaha | wattaqu llaha la'allakum". The free reading
# heard "wattaqu" again at 12.4, while "Allaha" is lit.
got = wt.groups_in_part(words, at, [True] * 5, [("وَاتَّقُوا", 12.4)], 9.8, 15.0, nothing)
check("a word heard again while another is lit: one group over both",
      shape(got) == [(0, 0, 10.0), (1, 2, 11.0), (3, 3, 13.0), (4, 4, 14.0)], str(got))
got = wt.groups_in_part(words, at, [True] * 5, [("اللَّهَ", 12.4)], 9.8, 15.0, nothing)
check("heard again while itself is lit: nothing to widen", len(got) == 5, str(got))
got = wt.groups_in_part(words, at, [True] * 5, [("غَفُورٌ", 12.4)], 9.8, 15.0, nothing)
check("a token that is no word of the ayah: nothing to widen", len(got) == 5)

# Rule 3, for a group and for a word held long: read alone.
asked = []


def later_word(lo, hi, a, b):
    asked.append((lo, hi, a, b))
    return ["لَعَلَّكُمْ"] if (lo, hi) == (1, 2) else []


got = wt.groups_in_part(words, at, [True, True, False, True, True], [], 9.8, 15.0, later_word)
check("a group read alone holds a word after it: widened to take it in",
      shape(got) == [(0, 0, 10.0), (1, 3, 11.0), (4, 4, 14.0)], str(got))
check("…and the wider group is read again", (1, 3, 11.0, 14.0) in asked, str(asked))
check("a word lit under HELD_SECONDS is not read alone", not any(lo == hi == 0 for lo, hi, _, _ in asked))
held = [10.0, 11.0, 12.0, 15.0, 16.0]
asked.clear()
got = wt.groups_in_part(words, held, [True] * 5, [], 9.8, 17.0,
                        lambda lo, hi, a, b: asked.append((lo, hi)) or (["وَاتَّقُوا"] if (lo, hi) == (2, 2) else []))
check("a word held long that holds an earlier word: one group back to it",
      shape(got) == [(0, 0, 10.0), (1, 2, 11.0), (3, 3, 15.0), (4, 4, 16.0)], str(got))
everything = lambda lo, hi, a, b: [w for w in words]  # noqa: E731
check("every group holding the rest: the ayah whole, nothing stored",
      wt.groups_in_part(words, at, [True, True, False, True, True], [], 9.8, 15.0, everything) is None)
# Every reading stands (the proof, Dec 14 2026: 64 of 151 ayat whose order is
# known had a word said while another group was lit). Aal-E-Imran 8: "min"
# held and read alone is "min ladunka rahmatan wahab lana min"; the wider
# stretch read again hears "min ladunka rahmatan" only.
w8 = ["هَدَيْتَنَا", "وَهَبْ", "لَنَا", "مِنْ", "لَدُنْكَ", "رَحْمَةً", "إِنَّكَ"]
t8 = [143.6, 144.8, 145.4, 145.9, 150.8, 152.0, 152.9]


def reads8(lo, hi, a, b):
    if (lo, hi) == (3, 3):
        return ["مِنْ", "لَدُنّاكَ", "رَحْمَةً", "وَهَبْ", "لَنَا", "مِن"]
    return ["مِنْ", "لَدُنَّاكَ", "رَحْمَةً"]


got = wt.groups_in_part(w8, t8, [True] * 7, [], 143.4, 153.9, reads8)
check("what a narrower reading heard stands for the wider group",
      shape(got) == [(0, 0, 143.6), (1, 5, 144.8), (6, 6, 152.9)], str(got))
# Aal-E-Imran 16: back to the ayah's first word, the two glued into one token.
w16 = ["الَّذِينَ", "يَقُولُونَ", "رَبَّنَا", "إِنَّنَا", "آمَنَّا", "فَاغْفِرْ"]
t16 = [335.9, 336.9, 338.1, 341.1, 353.5, 355.7]
got = wt.groups_in_part(w16, t16, [True] * 6, [("آَنَّاالَّذِينَ", 344.1), ("يَقولُونَ", 347.9)], 335.5, 359.7, nothing)
check("two words glued into one token are both heard there",
      shape(got) == [(0, 4, 335.9), (5, 5, 355.7)], str(got))
check("two words in a row heard as one token are both that token",
      wt.words_in_token(["أَنْ", "يَأْتِيَكُمُ", "التَّابُوتُ"], "أَنْييَكُمْ") == [{0}, {1}],
      str(wt.words_in_token(["أَنْ", "يَأْتِيَكُمُ", "التَّابُوتُ"], "أَنْييَكُمْ")))
check("a token of one word is one piece", wt.words_in_token(w16, "رَبَّنَا") == [{2}])
check("a token of no word here is nothing", wt.words_in_token(w16, "غَفُورٌ") == [])

check("a group that cannot be shown to be its words: the ayah whole",
      wt.groups_in_part(words, at, [True, True, False, True, True], [], 9.8, 15.0, lambda lo, hi, a, b: None) is None)
# The last group runs to the next ayah's start, and is read that far.
asked.clear()
wt.groups_in_part(words, at, [True, True, True, True, False], [], 9.8, 15.0,
                  lambda lo, hi, a, b: asked.append((lo, hi, a, b)) or [])
check("the last group is read to the next ayah's start", (3, 4, 13.0, 15.0) in asked, str(asked))

print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
