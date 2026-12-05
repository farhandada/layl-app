"""
A reciter going back inside an ayah, as word_times.py reads it: the order
guessed from what the model heard (`spoken_order`), and rule 2 over that
order (`agree`). Fixtures are the readings the model really gave (Dec 4 2026,
WORDS_DEBUG=1), each checked against the stretches read alone and timed:

  Maher's Ar-Rahman 33: "...aqtari s-samawati wal-ard" (158.5s), a breath,
  back to "in istata'tum" (159.5s), then on to the end.
  Al-Ajmy's Maryam 69: "...ayyuhum ashaddu 'ala r-rahmani" (824.8s), back to
  "ayyuhum" (826.8s), then on to "'itiyya".

    pnpm test:word-order      (needs FORCED_ALIGN_PYTHON: it imports torch)
"""
import os, sys

sys.path.insert(0, os.path.dirname(__file__))
import word_times as wt  # noqa: E402

CORPUS = os.path.join(os.path.dirname(__file__), "..", "data", "quran-uthmani.txt")
corpus = {}
for line in open(CORPUS, encoding="utf8"):
    p = line.strip().split("|", 2)
    if len(p) == 3:
        corpus[(int(p[0]), int(p[1]))] = p[2].split()

fails = 0


def check(label, ok, detail=""):
    global fails
    if not ok:
        fails += 1
    print(f"{'ok  ' if ok else 'FAIL'}  {label:<60} {detail}")


RAHMAN_33 = [("يَا", 149.58), ("مَعْشَرَ", 149.88), ("الْجِنِّ", 150.52), ("وَالْإِنْسِ", 151.78),
             ("إِنِ", 153.10), ("اسْتَطَعْتُمْ", 153.36), ("أنْ", 154.40), ("تَنْفُذُوا", 155.04),
             ("مِن", 156.16), ("أَقْطَاِ", 156.46), ("التُمْ", 157.28), ("وَالْأَرْضِ", 158.47),
             ("إِنِ", 159.50), ("اسْتَطْعَتْ", 159.70), ("أَنْ", 160.72), ("تنْفُذُوا", 161.42),
             ("مِنْ", 162.70), ("َقْطَارِ", 163.06), ("السَّمَاوَاتِ", 163.82), ("وَالْأَرْضِ", 165.02),
             ("فَنْفُذُوا", 165.84), ("لَا", 167.44), ("تَنْفُذُونَ", 167.76), ("إِلَّا", 169.28),
             ("بِسُلْطَانٍ", 169.88)]
MARYAM_69 = [("ثُمَّ", 816.80), ("لَنَنْزِعَنَّ", 817.80), ("مِنْ", 820.24), ("كُلِّ", 821.24),
             ("شِيعَةٍ", 821.84), ("أَيُّهُمْ", 822.83), ("أَشَدُّ", 823.71), ("عَلَى", 824.53),
             ("الرَّحْمَـٰنِ", 824.82), ("أَيُّهُمْ", 826.85), ("أَشَدُّ", 827.78), ("عَلَى", 828.55),
             ("الرَّحْمَـٰنِ", 828.89), ("عِتِيًّا", 830.07)]

print("=== the order said ===")
words = corpus[(55, 33)]
got = wt.spoken_order(words, RAHMAN_33)
want = list(range(11)) + list(range(3, 16))
check("55:33 goes back from wal-ard to in istata'tum", got is not None and got[0] == want,
      str(got[0] if got else None))
check("55:33 the jump is where 'in' was heard", got is not None and [round(t, 1) for _, t in got[1]] == [159.5],
      str(got[1] if got else None))

words69 = corpus[(19, 69)]
got = wt.spoken_order(words69, MARYAM_69)
check("19:69 goes back from ar-rahmani to ayyuhum",
      got is not None and got[0] == list(range(9)) + list(range(5, 10)), str(got[0] if got else None))

print("\n=== no order guessed ===")
straight = MARYAM_69[:9] + MARYAM_69[13:]
check("said straight through: not going back", wt.spoken_order(words69, straight) is None)
# One word heard again with nothing after it to confirm (a mishearing as
# often as a repeat: "bima" heard as "lima").
lone = MARYAM_69[:9] + [("أَشَدُّ", 826.0)] + MARYAM_69[13:]
check("one word heard again, the next not heard after it", wt.spoken_order(words69, lone) is None)
many = list(MARYAM_69[:9])
for k in range(wt.MAX_GOING_BACK + 1):
    many += [("أَيُّهُمْ", 826 + 3 * k), ("أَشَدُّ", 827 + 3 * k), ("عَلَى", 828 + 3 * k),
             ("الرَّحْمَـٰنِ", 828.5 + 3 * k)]
many += [("عِتِيًّا", 860.0)]
check(f"going back more than {wt.MAX_GOING_BACK} times", wt.spoken_order(words69, many) is None)

print("\n=== rule 2 over the order ===")
order = list(range(9)) + list(range(5, 10))
said = [words69[i] for i in order]
starts = [t for _, t in MARYAM_69]
check("the repeat said twice agrees with an order saying it twice", wt.agree(said, starts, MARYAM_69))
check("the same reading refused against the text said once", not wt.agree(words69, starts[:9] + starts[13:], MARYAM_69))
third = MARYAM_69[:13] + [("أَشَدُّ", 829.4), ("عَلَى", 829.7)] + MARYAM_69[13:]
check("a third saying the order doesn't hold is refused", not wt.agree(said, starts, third))

print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
