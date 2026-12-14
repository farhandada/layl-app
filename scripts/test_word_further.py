"""
`a_word_further` of word_times.py: a going back guessed one word short is
moved back only to the word before the one gone back to, only where a
reading heard that word just before it (Dec 14 2026).

    pnpm test:word-further   (needs FORCED_ALIGN_PYTHON: it imports torch)
"""
import os, sys

sys.path.insert(0, os.path.dirname(__file__))
import word_times as wt  # noqa: E402

fails = 0


def check(label, ok, detail=""):
    global fails
    if not ok:
        fails += 1
    print(f"{'ok  ' if ok else 'FAIL'}  {label:<64} {detail}")


# Al-Hujurat 10, from "wattaqu": "wattaqu llaha | wattaqu llaha la'allakum
# turhamun", guessed back to "Allaha" at 176.37; the runs' own reading
# heard the second "wattaqu" at 175.77.
words = ["وَاتَّقُوا", "اللَّهَ", "لَعَلَّكُمْ", "تُرْحَمُونَ"]
order, jumps = [0, 1, 1, 2, 3], [(2, 176.37)]
again = lambda w, at: {"rule": 2, "said": "", "fault": {"again": [w], "at": [at]}}  # noqa: E731

got = wt.a_word_further(words, 167.0, order, jumps, again("وَاتَّقُوا", 175.77))
check("the word before, heard just before: the jump moves back to it",
      got == ([0, 1, 0, 1, 2, 3], [(2, 175.77)]), str(got))
check("the guess it was made from is left as it was", order == [0, 1, 1, 2, 3] and jumps == [(2, 176.37)])
check("another word heard again: no new guess",
      wt.a_word_further(words, 167.0, order, jumps, again("تُرْحَمُونَ", 175.77)) is None)
check("heard after the jump word: no new guess",
      wt.a_word_further(words, 167.0, order, jumps, again("وَاتَّقُوا", 176.9)) is None)
check("heard long before the jump: no new guess",
      wt.a_word_further(words, 167.0, order, jumps, again("وَاتَّقُوا", 173.6)) is None)
check("no time kept with the fault (an old ledger entry): no new guess",
      wt.a_word_further(words, 167.0, order, jumps, {"rule": 2, "fault": {"again": ["وَاتَّقُوا"]}}) is None)
check("refused by rule 1 or 3: no new guess",
      wt.a_word_further(words, 167.0, order, jumps, {"rule": 3, "fault": {"word": "وَاتَّقُوا"}}) is None)
check("back to the ayah's first word: nothing further",
      wt.a_word_further(words, 167.0, [0, 1, 0, 1, 2, 3], [(2, 175.77)], again("تُرْحَمُونَ", 175.0)) is None)
# Rule 5 found the word in the frames: a guess only if a reading heard it.
check("rule 5, the stretch's reading heard the word: moved back",
      wt.a_word_further(words, 167.0, order, jumps, {"rule": 5, "word": "وَاتَّقُوا", "at": 176.37, "heard": 175.8})
      == ([0, 1, 0, 1, 2, 3], [(2, 175.8)]))
check("rule 5, in the frames only, never heard: no new guess",
      wt.a_word_further(words, 167.0, order, jumps, {"rule": 5, "word": "وَاتَّقُوا", "at": 176.37}) is None)
# Two jumps: the later ones keep their word, one place on.
got = wt.a_word_further(words, 167.0, [0, 1, 1, 2, 3, 2, 3], [(2, 176.37), (5, 180.0)], again("وَاتَّقُوا", 175.77))
check("a later jump keeps its word", got == ([0, 1, 0, 1, 2, 3, 2, 3], [(2, 175.77), (6, 180.0)]), str(got))

print("all passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
