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

print("\n=== words the text holds twice ===")
# Maryam 20 has "wa lam" at 5 and 8; the reciter goes back to say "wa lam
# yamsasni basharun" again (Al-Ajmy, Dec 6 2026, WORDS_DEBUG reading).
# Stepping ahead to the second "wa lam" read it as 0-8, back to 6.
words20 = [wt.model_spelling(w) for w in corpus[(19, 20)]]
MARYAM_20 = [("قَالَتْ", 200.66), ("أَنَّىٰ", 201.52), ("يَكُونُ", 203.27), ("لِي", 204.03),
             ("غُلَامٌ", 204.43), ("وَلَمْ", 206.13), ("يَمْسَسْنِي", 206.71), ("سْنِي", 207.35),
             ("بَشَرٍ", 207.85), ("وَلَمْ", 208.94), ("يَمْسَسْنِي", 209.56), ("بَشَرٌ", 210.72),
             ("وَلَمْ", 212.02), ("أَكُ", 212.60), ("بَغِيًّا", 213.04)]
got = wt.spoken_order(words20, MARYAM_20)
check("19:20 goes back to the first 'wa lam', not on to the second",
      got is not None and got[0] == list(range(8)) + list(range(5, 11)), str(got[0] if got else None))
straight20 = MARYAM_20[:9] + MARYAM_20[12:]
check("19:20 said straight through: not going back", wt.spoken_order(words20, straight20) is None)

# Ash-Shu'ara 18 has "fina" at 3 and 6 (Abualnaja). The first was heard as
# "fila"; rule 2 paired the first with the second, heard 3.6s on, and
# refused an ayah whose every heard word sits on its forced start.
words18 = [wt.model_spelling(w) for w in corpus[(26, 18)]]
starts18 = [140.95, 141.41, 141.87, 142.85, 143.54, 145.62, 146.54, 147.34, 147.70, 148.65]
SHUARA_18 = [("قَالَ", 141.0), ("أَلَمْنُرَبِّكَ", 141.4), ("فِلَا", 142.9), ("وَلِيدًا", 143.5),
             ("وَلَبِثَ", 145.6), ("فِيلَا", 146.5), ("مِنْ", 147.3), ("عُمُنِكَ", 147.7), ("سِنِينَ", 148.6)]
check("26:18 a twice-written word heard once pairs with its own copy", wt.agree(words18, starts18, SHUARA_18))
late = list(starts18)
late[6] = 147.2  # the second "fina" placed 0.66s off what was heard
check("26:18 still refused when that copy is placed off", not wt.agree(words18, late, SHUARA_18))
# Al-Ahzab 37 says "wattaqi llaha" and goes back to "'alayka zawjaka"; the
# back path "Allahu 'alayhi" is confirmed only by "'alayka" sounding like
# "'alayhi" (0.75), not enough to turn a step forward back.
words37 = [wt.model_spelling(w) for w in corpus[(33, 37)]]
AHZAB_37 = __import__("json").load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "ahzab-37-heard.json")))
got = wt.spoken_order(words37, [tuple(x) for x in AHZAB_37])
check("33:37 a near-sound does not turn a step forward back",
      got is not None and got[0][:17] == list(range(13)) + list(range(9, 13)), str(got[0][:17] if got else None))

print(f"\n{fails} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
