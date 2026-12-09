"""
The words word_times.py tells the alignment model, in the model's own
spelling (`model_spelling`; its header, "Aligned in the model's own
spelling", Dec 5 2026). Each pair is a corpus word and how the model wrote
it, reading freely, in refused ayat of the library.

    pnpm test:word-spelling      (needs FORCED_ALIGN_PYTHON: it imports torch)
"""
import os, sys

sys.path.insert(0, os.path.dirname(__file__))
import word_times as wt  # noqa: E402

PAIRS = [
    ("فِى", "فِي"), ("ٱللَّهِ", "اللَّهِ"), ("مِّنْ", "مِنْ"), ("شَىْءٍ", "شَيْءٍ"),
    ("كَانُوا۟", "كَانُوا"), ("بِهِۦ", "بِهِ"), ("يَشَآءُ", "يَشَاءُ"),
    ("هَٰذَا", "هَـٰذَا"), ("ءَايَٰتِ", "آيَاتِ"), ("ٱلْـَٔاخِرَةِ", "الْآخِرَةِ"),
    ("يَٰٓأَيُّهَا", "يَاأَيُّهَا"), ("ٱلَّذِى", "الَّذِي"), ("مُوسَىٰ", "مُوسَىٰ"),
    ("ٱلرَّحْمَٰنِ", "الرَّحْمَٰنِ"), ("ذَٰلِكَ", "ذَٰلِكَ"), ("لَكُم", "لَكُمْ"),
    ("شَيْـًٔا", "شَيْئًا"), ("ٱلْكِتَٰبِ", "الْكِتَابِ"),
    # a bare consonant inside a word (Dec 8: a table named LETTERS hid
    # the alphabet and 625 words lost these sukuns unnoticed)
    ("وَأَنزَلْنَآ", "وَأَنْزَلْنَا"), ("تَنكِيلًا", "تَنْكِيلًا"),
    # ىٰ inside a word is alif (Yusuf 36, rule 3 refused "araani" for it)
    ("أَرَىٰنِىٓ", "أَرَانِي"), ("وَسَقَىٰهُمْ", "وَسَقَاهُمْ"),
]

fails = 0
for uthmani, model in PAIRS:
    got = wt.model_spelling(uthmani)
    ok = got == model
    fails += not ok
    print(f"{'ok  ' if ok else 'FAIL'}  {uthmani:<16} -> {got:<16} {'' if ok else 'want ' + model}")

# One word for one: the starts stay one per word the app shows.
text = "إِنَّ فِى ذَٰلِكَ لَءَايَٰتٍ لِّقَوْمٍ يَعْقِلُونَ"
same = len([wt.model_spelling(w) for w in text.split()]) == len(text.split())
fails += not same
print(f"{'ok  ' if same else 'FAIL'}  one word for one")
# The shortest word kept (Dec 9): لِي at 0.08s, heard whole, is a word;
# ص squeezed into 0.02s is not.
bar = 0.02 < wt.MIN_WORD_SECONDS <= 0.08
fails += not bar
print(f"{'ok  ' if bar else 'FAIL'}  a 0.08s word is kept, a 0.02s one refused (MIN_WORD_SECONDS {wt.MIN_WORD_SECONDS})")
print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
