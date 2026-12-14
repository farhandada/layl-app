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

# Rule 3's second look (ABSENT_NATS): a token like another word of the ayah
# counts only where the stretch's frames hold that word beside the held one.
# Frames drawn by hand: each letter said clearly for two frames, silence
# between words, and "speech" no letter claims (the star's, at STAR_LOGP).
import torch

LETTERS = sorted(set("".join(["كَيْدٌ", "فَكِيدُونِ", "لَكُمْ", "كَانَ"])))
VOCAB = {ch: i + 1 for i, ch in enumerate(LETTERS)}
BLANK, STAR = 0, len(VOCAB) + 1


def frames(*parts):
    """`parts`: a word (its letters said), None (silence), or "?" (speech
    that is no letter of these words)."""
    rows = []
    for part in parts:
        if part is None:
            ids = [BLANK] * 20
        elif part == "?":
            ids = [None] * 20
        else:
            ids = [x for ch in part for x in (VOCAB[ch], VOCAB[ch], BLANK)]
        for i in ids:
            row = torch.full((STAR + 1,), -20.0)
            if i is not None:
                row[i] = -0.01
            row[STAR] = wt.STAR_LOGP
            rows.append(row)
    return torch.stack(rows).unsqueeze(0)


def nats(lp, said):
    return wt.path_nats(lp, said, VOCAB, None, BLANK, STAR)


AYAH = ["كَانَ", "لَكُمْ", "كَيْدٌ", "فَكِيدُونِ"]
alone = frames("كَيْدٌ", None)
check("a held word alone: no other word in the frames", not wt.frames_hold_another(alone, AYAH, 2, nats))
check("the next word said inside it is in the frames",
      wt.frames_hold_another(frames("كَيْدٌ", None, "فَكِيدُونِ"), AYAH, 2, nats))
check("an earlier word said before it is in the frames",
      wt.frames_hold_another(frames("لَكُمْ", None, "كَيْدٌ"), AYAH, 2, nats))
check("speech that is no word of the ayah is not another word of it",
      not wt.frames_hold_another(frames("كَيْدٌ", "?"), AYAH, 2, nats))
check("frames that do not hold the held word stay refused",
      wt.frames_hold_another(frames("?"), ["كَيْدٌ" * 30, "كَانَ"], 0, nats))
# The check without its bar is the rule as it was: any such token refuses.
bar, wt.ABSENT_NATS = wt.ABSENT_NATS, float("-inf")
check("without the bar, the held word alone is refused", wt.frames_hold_another(alone, AYAH, 2, nats))
wt.ABSENT_NATS = bar

print("\nall passed" if not fails else f"\n{fails} FAILED")
sys.exit(1 if fails else 0)
