"""
When each word of a timed recitation starts, measured, and only where that
measurement can be shown right: word-by-word follow-along (Dec 2026).

    python scripts/word_times.py <audio> <corpus> <spec.json> <out.json>
    python scripts/word_times.py --batch <jobs.json>      # [{audio, spec, out}], model loaded once

spec.json is {surah, timings:[{ayah, startSeconds, endSeconds}]}: the stored
ayah timeline (passes included), in the audio's own offsets. Each entry is
aligned alone, told exactly the words the app shows for it (ayah 1 without
the Basmala, ayah 0 the Basmala alone), in a window from its start to the
next entry's start. The ayah timeline is already measured or published, so
this only places words inside a few seconds.

Writes {"ayat": [{ayah, at, starts[, order]}], "checked": n, "passed": n}:
one entry per *passing* timing, `at` the ayah start it was measured against
(the server refuses words whose ayah has since moved), `starts` one per word
in the order the app splits the text on whitespace, seconds in the file —
or, where the reciter went back inside the ayah, one per word *said*, with
`order` saying which word of the text each is (below). spec `only`:
[[ayah, startSeconds]] measures those entries alone (`words:measure
--refused`).

**An entry passes only if two readings agree.** A wrong word lit is a wrong
label, and the owner can hear one at once. Measured on four recordings
(Maher's Ar-Rahman, Abdulbasit's Al-Ahzab, Al-Ajmy's Maryam, Abualnaja's
Ash-Shu'ara; Dec 1 2026, 355 ayat), the failure that matters is a reciter
saying part of an ayah twice: the text holds it once, so forced alignment
stretches one copy over both and lights the wrong word for a second (Maher's
55:31, "sanafrughu lakum ayyuha" said twice from 135.3s and 139.9s). So:

  1. Every word's letters must score >= MIN_SCORE (mean frame probability
     over the frames forced alignment gave them). 0.3 let 55:31 through
     (its words scored 0.49-0.62); 0.5 stops it. 0.6 would also refuse the
     refrain, whose "ālā'i" scores a steady 0.56 while placed right.
  2. A free reading of the same frames (greedy, told nothing) is matched to
     the text in order: every text word found (>= 75%), no text word heard
     twice, and every matched start within AGREE_SECONDS of the forced one.
     This is what caught 55:33, where a word is said again 6s on and every
     forced score is high. It is the same model, so agreement is not proof;
     disagreement is a reason to refuse.
  3. A word that would stay lit HELD_SECONDS or more is read again alone;
     if that stretch holds another of the ayah's words, the reciter went
     back (Al-Ajmy's Maryam 69, which 1 and 2 both passed: see
     `held_holds_another`).

On the four recordings 301 of 355 entries pass (85%), and all four repeats
found while building it (55:31, 55:33, 19:67, 19:69) are refused;
refused ones light whole, as before.

**A reciter going back is then lit as said** (Dec 4 2026, the owner: "we
also need to be able to implement that"). An entry refused as written is
tried again in the order the reciter said it (`spoken_order`): the text
walked forward through what was heard, a word heard again behind the cursor
a jump back. The whole window's reading garbles words across a jump, so
first every stretch it heard as blanks, and then a few seconds around each
guessed jump, are read again alone and spliced in; each run of the order is
then force-aligned in its own window, cut where the jump was heard, and
rules 1-3 hold over the whole order. On Maher's Ar-Rahman and Al-Ajmy's
Maryam this lit all four known repeats and three more (19:9, 19:17, 19:49);
every jump was checked by reading each side of it alone (same words, starts
within 0.05s), and no entry that passed before changed. Starts only: a word's *end* is its last letter's first
frame, not a held note's end, and nothing should run on it.

**Aligned in the model's own spelling** (Dec 5 2026). The model writes
plain spelling with vowel marks (فِي, آيَاتٍ, الْكِتَابِ); the corpus is
Uthmani (فِىٓ, ءَايَٰتٍ, ٱلْكِتَٰبِ), and a letter the model never writes
scores near 0 on every frame it is given, so a word placed right could fall
under rule 1 (many refused words sat at exactly 0.4999). Each word is told
to the model as `model_spelling` writes it, one word for one, so the starts
are still one per word the app shows; nothing on screen changes and no rule
moved. On 2,164 words the model read freely in refused ayat, its spelling
matched ours 45% of the time before and 87% after; on 175 refused ayat from
the library 50 then pass (16 before). On the four recordings above, on
their Dec 5 timelines, 292 of 356 pass (269 before): none that passed was
lost, no start moved more than 0.10s (31 of 2,305 words moved 0.05-0.10s,
most the refrain's ءَالَآءِ, later), 20 of the 23 gained were refused only
by rule 1 on a letter the model never writes, and the one new going-back
(Maryam 30) holds the same words read each side alone.
"""
import json, os, re, subprocess, sys
from difflib import SequenceMatcher
import torch, torchaudio
from transformers import AutoModelForCTC, AutoProcessor

MODEL = "rabah2026/wav2vec2-large-xlsr-53-arabic-quran-v_final"
# The Mac's GPU where there is one, as scripts/ctc_words.py runs; forced
# alignment itself is CPU-only in torchaudio, so the frames come back.
# Measured on Maher's Ar-Rahman (Dec 1 2026): 39s against 66s on the CPU,
# the same 70 ayat passing and every start the same to the millisecond.
# WORDS_DEVICE=cpu to compare.
GPU_MAX_SECONDS = 60
DEVICE = os.environ.get("WORDS_DEVICE") or ("mps" if torch.backends.mps.is_available() else "cpu")
SR = 16000
# Same value and reason as forced_align.py: the cost of a frame that is no
# letter of the text (a breath, a held note's tail, an aameen).
STAR_LOGP = -0.3
BASMALA_WORDS = 4
# Slack either side of an ayah's window: a stored start can sit a frame or
# two after the first consonant, and published timings are rounded.
LEAD = 0.4
TAIL = 0.4
MIN_SCORE = 0.5
AGREE_SECONDS = 0.25
MIN_HEARD = 0.75
# A word lit this long or longer is read alone (held_holds_another). Not
# every word: read that tight, a short word is misheard as a near one —
# every word read alone refused 14 more of Abdulbasit's Al-Ahzab, each a
# mishearing ("bima" as "lima", "billahi" as "lillahi"), none a repeat. A
# reciter going back takes a breath and a word or two: past this.
HELD_SECONDS = 1.5
# A word given less than this was squeezed somewhere it doesn't fit. 0.08s
# (4 frames), not 0.1: short words said quickly (لِي, فِي, ذُو, ذِي) came in
# at 0.08s scoring 1.00 and found by the free reading at the same place;
# a squeezed one is far shorter (ص, Sad 1, at 0.02s). Dec 9 2026: +4 ayat
# on probe and controls, 0 lost, 0 starts moved, negative 12/12 refused.
MIN_WORD_SECONDS = 0.08

# Rule 3 hears a token like another word of the ayah. Is that word there, or
# is the held word misheard ("kaydun" as "كَيْدُون", like "fa-kiduni"; "fathan"
# as "فَاتْحًهْ")? The stretch's own frames answer: aligned as the held word
# and that other word beside it, against the held word alone (in nats, the
# star taking what neither claims). Dec 13 2026, 139 refused stretches read
# alone: where the reciter went on to other words the best other word added
# -0.5 to +53 (82 stretches); where one misheard word filled the stretch,
# -10.4 to -49 (52); five between (-5.9 to 0.0) could be either. Only below
# this is the other word not there.
ABSENT_NATS = -10.0

# A reciter going back (`spoken_order`): how far back, and how many times
# in one ayah. Measured on the repeats known (see spoken_order).
MAX_BACK_WORDS = 12
MAX_GOING_BACK = 3
# A run after a jump back is aligned from this far before the jump word was
# heard. 0.25 cut into Maher's restart at 55:33 ("an" sounds from ~160.3,
# heard at 160.7), and the held word before it then "held" an "an".
JUMP_LEAD = 0.6
# How many words further back a guess may be moved, one at a time, each
# heard by a reading (`a_word_further`).
MAX_BACK_FURTHER = 3
# Around a guessed jump, this much is read again alone (seconds before and
# after where the jump word was heard): the word or two the reciter stopped
# on and the one he went back to.
REREAD_BEFORE = 2.5
REREAD_AFTER = 1.0
DEBUG = bool(os.environ.get("WORDS_DEBUG"))
# The proof of `lit_in_part` (scripts/test_word_part.py has what it showed).
PARTS_ALWAYS = bool(os.environ.get("WORDS_PARTS_ALWAYS"))

MARKS = re.compile(r"[ً-ٰٟۖ-ۭـ]")


# Uthmani -> the plain spelling with vowel marks the alignment model writes
# (header, "Aligned in the model's own spelling"). The dagger alif stays in
# the few words the model writes with it (هَـٰذَا, ذَٰلِكَ, ٱلرَّحْمَٰنِ...),
# read off what it wrote freely; everywhere else it is a written alif.
HARAKAT = "ًٌٍَُِّْ"
LETTERS = "ءآأؤإئابةتثجحخدذرزسشصضطظعغفقكلمنهوىي"
TATWEEL = {"هذا", "هذه", "هذان", "هؤلاء", "لكن", "لكنا", "ولكن", "لهذا", "بهذا", "ولكنه", "ولكنهم", "لكنه"}
KEEP_DAGGER = TATWEEL | {"ذلك", "ذلكم", "ذلكما", "الرحمن", "رحمن", "اله", "الاه", "اولئك", "فذلك", "كذلك", "الرحمان"}


def skeleton(w):
    """A word without marks, for the lists above."""
    w = re.sub(r"[ً-ٰۖ-ۭـ]", "", w)
    for a, b in (("ٱ", "ا"), ("أ", "ا"), ("إ", "ا"), ("آ", "ا")):
        w = w.replace(a, b)
    return w


def model_spelling(w):
    """One Uthmani word as the alignment model writes it (see the header)."""
    keep = skeleton(w) in KEEP_DAGGER or skeleton(w).lstrip("وفب") in KEEP_DAGGER
    w = w.replace("۟", "").replace("ۡ", "ْ")                # silent-alif mark gone; Uthmani sukun -> sukun
    w = re.sub("[ۥۦ]", "", w)                               # small waw / small ya
    w = w.replace("ٱلَّيْ", "اللَّيْ")                          # al-layl: Uthmani writes one lam
    w = w.replace("ٱ", "ا")
    w = w.replace("آ", "ا")
    w = w.replace("\u06e2", "\u0652")                       # small meem (iqlab) -> sukun on the nun
    w = re.sub("ـ[\u064e\u0654]{2}ا", "آ", w)               # ـَٔا -> آ
    w = re.sub("ـ\u064b\u0654", "ئً", w)                    # شَيْـًٔا -> شَيْئًا
    w = re.sub("^(.)\u0651", r"\1", w)                      # shadda from the word before (مِّن)
    w = re.sub("^(.)([\u064e\u064f\u0650])\u0651", r"\1\2", w)
    w = w.replace("ءَا", "آ")                               # hamza + fatha + alif -> alif madda
    w = re.sub("^يَٰٓ", "يَا", w)                             # vocative ya
    w = w.replace("ٰٓ", "ٰ")                                # dagger + madd
    w = w.replace("ٓ", "")                                  # madd sign
    tat = skeleton(w) in TATWEEL or skeleton(w).lstrip("وفب") in TATWEEL
    if keep and tat:
        w = re.sub("(?<!ـ)ٰ", "ـٰ", w)                       # هَـٰذَا as the model writes it
    elif not keep:
        # ىٰ inside a word is alif as the model writes it (أَرَانِي, وَسَقَاهُمْ:
        # all 12 such words in its free readings, Dec 8 2026); at the end it stays.
        w = re.sub("ىٰ(?=[" + LETTERS + "])", "ا", w)
        w = w.replace("ىٰ", "\0").replace("ٰ", "ا").replace("\0", "ىٰ")  # dagger alif -> alif; ىٰ stays
    w = re.sub("ى(?!ٰ)(?=.)", "ي", w)                       # ى inside a word -> ي
    w = re.sub("ِى$", "ِي", w)                                # final ى after kasra -> ي
    w = re.sub("ِى(?=[" + HARAKAT + "])", "ِي", w)
    w = re.sub("ىْ", "يْ", w)
    w = re.sub("ىَّ", "يَّ", w)
    # A consonant Uthmani leaves bare before another letter: sukun, as the
    # model writes it, unless the next letter takes it in (a shadda after).
    out = []
    for i, ch in enumerate(w):
        out.append(ch)
        nxt = w[i + 1] if i + 1 < len(w) else ""
        assimilated = nxt in LETTERS and "\u0651" in w[i + 2:i + 4]
        if ch in "بتثجحخدذرزسشصضطظعغفقكلمنه" and (nxt in LETTERS or nxt == "") and i > 0 and not assimilated:
            if w[i - 1] in HARAKAT or w[i - 1] in "اوي":
                out.append("ْ")
    return "".join(out)


def norm(w):
    w = MARKS.sub("", w)
    for a, b in (("ٱ", "ا"), ("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه")):
        w = w.replace(a, b)
    return w


def sim(a, b):
    return SequenceMatcher(None, norm(a), norm(b)).ratio()


# Each free token's letters and when each was heard, keyed by (token, start):
# where a word's own letters start inside a token that holds more than it.
TOKEN_LETTERS = {}
# Why the last rule 2 or 3 refused, for the refusal ledger: no verdict reads it.
LAST_FAULT = {}
LAST_PAIRS = {}
# What rule 3 heard in the stretch it refused: (from, to, [(word, time)]).
HELD_HEARD = []


def free_tokens(decoded, offset, ratio):
    """The free reading as (token, start), remembering each token's letters.

    A greedy reading glues what it hears across a short gap: the last letter
    of the ayah before (the window starts LEAD early) onto the first word
    ("قَاقْرَأْ", "نوَإِذَا"), or two words into one ("مِنحَوْلِ"). The token
    then starts where the stray letter does, 0.3-0.8s before the word.
    """
    chars = [c for c in decoded.char_offsets if c["char"].strip() and c["char"] != "|"]
    out = []
    for w in decoded.word_offsets:
        t = offset + w["start_offset"] * ratio
        TOKEN_LETTERS[(w["word"], round(t, 3))] = [
            (c["char"], offset + c["start_offset"] * ratio)
            for c in chars if w["start_offset"] <= c["start_offset"] < w["end_offset"]]
        out.append((w["word"], t))
    return out


def own_start(word, token, t):
    """Where `word`'s own letters start inside a free token, or None.

    The same reading, read finer: the stretch of the token's letters most
    like the word, starting on a letter (never a mark). Only a stretch that
    would match on its own (sim >= 0.6, as rule 2 asks of a whole token)
    counts; the time is when the model heard that first letter."""
    letters = TOKEN_LETTERS.get((token, round(t, 3)))
    if not letters:
        return None
    best, at = 0.0, None
    for p in range(len(letters)):
        if MARKS.fullmatch(letters[p][0]):
            continue
        for q in range(p + 1, len(letters) + 1):
            sc = sim(word, "".join(ch for ch, _ in letters[p:q]))
            if sc > best + 1e-9:
                best, at = sc, letters[p][1]
    return at if best >= 0.6 else None


def join_vocative(free):
    """The mushaf prints the vocative fused (يَٰٓأَيُّهَا is one word); a free
    reading hears "ya" and "ayyuha". Joined, keeping where "ya" starts."""
    joined = []
    for w, t in free:
        if joined and norm(joined[-1][0]) == "يا":
            joined[-1] = (joined[-1][0] + w, joined[-1][1])
        else:
            joined.append((w, t))
    return joined


def agree(text_words, forced_starts, free, own=None):
    """Rule 2: does the free reading find the same words, once, at the same times?

    `text_words` is what was said in order: the ayah's words, or with a
    reciter going back, the ayah's words with the stretch said again
    (`spoken_order`), so a word said twice is expected twice there and
    still refused anywhere else.

    `own` is (the ayah's stored start, the next entry's start): what the
    window holds outside them is another ayah's (below).

    Paired by time first (Dec 13 2026). The two readings were paired in
    order, each word with the first token like it: one garbled token and
    every pair after it slipped, and the word left over read as "heard
    again". Ar-Rum 43: "al-qayyimi min" heard "الْقَيِّ" "مِ" "مِنْ", so "min"
    took the stray "مِ" and the real one was a repeat; then "maradda lahu"
    glued, "lahu" took "Allahi" 0.78s on, and "mina" was a repeat too. Of
    85 such refusals re-read with their traces, 21 held no word twice at
    all. So: a word and a token alike and within AGREE_SECONDS are a pair
    whatever lies between; only the words left are paired in order, among
    the tokens between their neighbours' pairs, exactly as before.
    """
    joined = join_vocative(free)
    n = len(text_words)
    pair = [None] * n
    m0 = 0
    for k, word in enumerate(text_words):
        # The likest of the tokens in reach, then the nearest: "مِ" (the end
        # of "al-qayyimi", 0.18s before) is like "min" at 0.67, and the
        # "مِنْ" after it is the word.
        best = None
        for m in range(m0, len(joined)):
            if joined[m][1] > forced_starts[k] + AGREE_SECONDS:
                break
            off = abs(joined[m][1] - forced_starts[k])
            like = sim(word, joined[m][0])
            if off <= AGREE_SECONDS and like >= 0.6 and (best is None or (like, -off) > best[:2]):
                best = (like, -off, m)
        if best is not None:
            pair[k] = best[2]
            m0 = best[2] + 1
    used = {m for m in pair if m is not None}
    matched = [None] * n
    for k in range(n):
        if pair[k] is not None:
            matched[k] = abs(joined[pair[k]][1] - forced_starts[k])
    k = 0
    while k < n:
        if pair[k] is not None:
            k += 1
            continue
        # A stretch of words with no pair, and the tokens between the pairs
        # either side of it.
        e = k
        while e < n and pair[e] is None:
            e += 1
        lo = pair[k - 1] + 1 if k > 0 else 0
        hi = pair[e] if e < n else len(joined)
        j = lo
        for q in range(k, e):
            word = text_words[q]
            for m in range(j, min(hi, j + 4)):
                # A word the text holds twice (فِينَا, مِنْ, مَا): heard where
                # its later copy is placed, it is that copy, and this one went
                # unheard (Abualnaja's 26:18 paired its first "fina" with the
                # second, 3.6s on, and every pair after it slipped).
                if any(sim(word, text_words[r]) >= 0.8
                       and abs(joined[m][1] - forced_starts[r]) <= AGREE_SECONDS
                       for r in range(q + 1, min(n, q + 5))):
                    continue
                if sim(word, joined[m][0]) >= 0.6:
                    used.add(m)
                    off = abs(joined[m][1] - forced_starts[q])
                    own_at = own_start(word, *joined[m])
                    if own_at is not None and abs(own_at - forced_starts[q]) < off:
                        if DEBUG:
                            print(f"    rule 2: {word} own letters at {own_at:.2f} in {joined[m][0]}@{joined[m][1]:.2f}", flush=True)
                        off = abs(own_at - forced_starts[q])
                    matched[q] = off
                    if DEBUG and off > AGREE_SECONDS:
                        print(f"    rule 2: {word} forced {forced_starts[q]:.2f} free {joined[m][1]:.2f}", flush=True)
                    j = m + 1
                    break
            else:
                # Glued onto the word before it ("مَرَدَّلَهُ"): its own letters
                # inside that token, where the model heard them, or unheard.
                if q > 0 and pair[q - 1] is not None:
                    own_at = own_start(word, *joined[pair[q - 1]])
                    if own_at is not None and abs(own_at - forced_starts[q]) <= AGREE_SECONDS:
                        matched[q] = abs(own_at - forced_starts[q])
        k = e
    unheard = [forced_starts[q] for q in range(n) if matched[q] is None]
    again, again_at = [], []
    for m in range(len(joined)):
        x, at = joined[m]
        if m in used or len(norm(x)) < 2 or max(sim(x, t) for t in text_words) < 0.8:
            continue
        # Another ayah's, not this one's said twice: the window opens LEAD
        # before the stored start and runs TAIL past the next entry's, and
        # ayat that rhyme end and begin alike (Al-Masad 2 ends "kasab",
        # heard "هَبٍ" 0.6s before "sayasla... lahab"; Al-Haqqah 18 begins
        # "yawma'idhin" as 17 holds it).
        if own is not None and (at < own[0] or at >= own[1]):
            continue
        # Heard where a word with no pair was placed: that word, misheard
        # ("am" as "أَنْ", Al-Anbiya 109, to the hundredth), not one of the
        # others again. It stays unheard for MIN_HEARD.
        if any(abs(at - u) <= AGREE_SECONDS for u in unheard):
            continue
        again.append(x)
        again_at.append(round(float(at), 2))
    # What this reading found, word by word, for an ayah lit in part
    # (`lit_in_part`): each word's distance from its pair (None unheard),
    # and the tokens heard again with their times.
    LAST_PAIRS["matched"] = list(matched)
    LAST_PAIRS["again"] = list(zip(again, again_at))
    # Every token that is no word's pair, inside the ayah's own window:
    # heard, and not where any word was placed.
    LAST_PAIRS["loose"] = [(joined[m][0], float(joined[m][1])) for m in range(len(joined))
                           if m not in used and (own is None or own[0] <= joined[m][1] < own[1])]
    if again:
        if DEBUG:
            print(f"    rule 2: heard again {again} at {again_at}", flush=True)
        # When, too: a going back guessed a word short is tried again from
        # there (`a_word_further`).
        LAST_FAULT["fault"] = {"again": again, "at": again_at}
        return False  # a text word heard twice: a repeat
    heard = [x for x in matched if x is not None]
    if len(heard) < n * MIN_HEARD:
        if DEBUG:
            print(f"    rule 2: heard {len(heard)}/{n}", flush=True)
        LAST_FAULT["fault"] = {"heard": len(heard), "of": n}
        return False
    if DEBUG and max(heard, default=9.0) > AGREE_SECONDS:
        print(f"    rule 2: off by {max(heard, default=9.0):.2f}s", flush=True)
    LAST_FAULT["fault"] = {"off": [round(float(x), 2) for x in heard]}
    return max(heard, default=9.0) <= AGREE_SECONDS


def spoken_order(words, free, drop_faint=False, choose_copy=False):
    """The ayah's words in the order the reciter said them, going back, or None.

    Returns (order, jumps): text indices in the order said, and for each jump
    back (index into order, the time it was heard).

    Read off the free reading: it walks forward through the text, and a word
    heard again behind where it has got to is the reciter going back. Only a
    guess at the order: the forced alignment then has to place every word of
    it, and rules 1-3 hold over it, so a wrong guess is refused, never lit.
    A jump back counts only when the word after it is heard next as well (a
    single word heard again is as often a mishearing of a near one: the
    "bima"/"lima" lesson in HELD_SECONDS).

    The word just before a jump back is often heard faintly: across a jump
    the whole window's reading garbles it (Maher's 55:33 "as-samawati" as
    "التُمْ", 0.6 alike). Said whole or broken off? `drop_faint` is the
    second guess, leaving it to the star; the caller tries both.

    `choose_copy` (Dec 10 2026): where more than one word behind the cursor
    could be the one gone back to, the copy the words heard next carry on
    from furthest, and no guess at all on a tie. Without it the first copy
    wins: Maher's 2:14 "qalu inna ma'akum", said again, went back to the
    "qalu" of "qalu amanna" ("amanna" passes for "inna" at 0.6).
    """
    heard = [(w, t) for w, t in join_vocative(free) if len(norm(w)) >= 2]
    n = len(words)
    order, cur, back, faint = [], -1, 0, False
    # The last step forward: where it came from, and how clearly it was heard.
    step = None
    jumps = []
    for i, (w, at) in enumerate(heard):
        ahead = next((m for m in range(cur + 1, min(n, cur + 4)) if sim(words[m], w) >= 0.6), None)
        after = heard[i + 1][0] if i + 1 < len(heard) else None
        # A word the text holds twice, the reciter going back to the first:
        # Maryam 20 has "wa lam" at 5 and 8, and "wa lam yamsasni" said
        # again stepped ahead to 8. The word heard next says which:
        # "yamsasni" follows 5, not 8. Only on a clear hearing of it (0.8,
        # a jump word's own bar): at 0.6 Al-Ahzab 37's "'alayka" passed for
        # "'alayhi" and turned "wattaqi llaha" back to "Allahu 'alayhi".
        if (ahead is not None and after is not None
                and not (ahead + 1 < n and sim(words[ahead + 1], after) >= 0.6)
                and any(sim(words[m], w) >= 0.8 and m + 1 < n and sim(words[m + 1], after) >= 0.8
                        for m in range(max(0, cur - MAX_BACK_WORDS), cur + 1))):
            ahead = None
        if ahead is not None:
            step = (cur, len(order), sim(words[ahead], w))
            order.extend(range(cur + 1, ahead + 1))
            cur = ahead
            continue
        cands = [m for m in range(max(0, cur - MAX_BACK_WORDS), cur + 1)
                 if sim(words[m], w) >= 0.8 and after is not None and m + 1 < n
                 and sim(words[m + 1], after) >= 0.6]
        if choose_copy and len(cands) > 1:
            def carries(m):
                run = 0
                for q, (hw, _) in enumerate(heard[i:i + 8]):
                    if m + q >= n or sim(words[m + q], hw) < 0.6:
                        break
                    run += 1
                return run
            cands.sort(key=carries, reverse=True)
            if carries(cands[0]) == carries(cands[1]):
                return None  # two copies fit what was heard next alike
        if cands:
            m = cands[0]
            if step is not None and step[2] < 0.8 and step[0] >= m:
                faint = True
                if drop_faint:
                    cur = step[0]
                    del order[step[1]:]
            jumps.append((len(order), at))
            order.append(m)
            cur = m
            back += 1
            step = None
    order.extend(range(cur + 1, n))
    if back == 0 or back > MAX_GOING_BACK or (drop_faint and not faint):
        return None
    return order, jumps


def a_word_further(words, start, order, jumps, fault):
    """A going back guessed one word short, tried one word further.

    The guess is read off the whole window's reading, and across a
    jump that reading often loses the first word said again: 49:10
    "wattaqu llaha | wattaqu llaha la'allakum" is heard "wattaqu
    llaha llaha", guessed back to "Allaha". Each run then read in its
    own window hears the second "wattaqu", and rule 2 refuses a word
    heard twice; or rule 2 misses it and rule 5 finds it in the
    frames. Either way a reading heard the word, at a time: where
    that word is the one before the word gone back to, and heard
    just before it, the jump is moved back to it and cut there.
    Still only a guess. Every rule then judges the longer order
    afresh, rule 4 with them; a word only the frames hold, never
    heard by a reading, is no ground for a guess at all.
    """
    if fault.get("rule") == 2 and isinstance(fault.get("fault"), dict) and fault["fault"].get("at"):
        heard = list(zip(fault["fault"]["again"], fault["fault"]["at"]))
    elif fault.get("rule") == 5 and "heard" in fault:
        heard = [(fault["word"], fault["heard"])]
    else:
        return None
    for q, (i, at) in enumerate(jumps):
        m = order[i]
        since = jumps[q - 1][1] if q else start
        if m == 0:
            continue
        for w, x in heard:
            if sim(w, words[m - 1]) >= 0.8 and max(since, at - REREAD_BEFORE) < x < at:
                if DEBUG:
                    print(f"    a word further: back to {words[m - 1]} at {x:.2f}, not {words[m]} at {at:.2f}",
                          flush=True)
                return (order[:i] + [m - 1] + order[i:],
                        jumps[:q] + [(i, x)] + [(k + 1, y) for k, y in jumps[q + 1:]])
    return None


def words_in_token(words, token):
    """Which words of the ayah a heard token is: one set of indices per
    piece of it. Usually one piece, the words it is like (0.8). A greedy
    reading also glues two words into one token, and across a jump back
    they are the word he stopped on and the word he went back to:
    "آَنَّاالَّذِينَ" is "amanna" and "alladhina" (Aal-E-Imran 16, where he
    goes back to the ayah's first word). A token holding a whole word of
    the ayah (three letters or more) is that word, and what is left of it,
    if it is like another, is that one too."""
    t = norm(token)
    if len(t) < 2:
        return []
    whole = {j for j, w in enumerate(words) if sim(token, w) >= 0.8}
    if whole:
        return [whole]
    out = []
    for j, w in enumerate(words):
        n = norm(w)
        if len(n) >= 3 and n in t:
            out.append({k for k, x in enumerate(words) if norm(x) == n})
            rest = t.replace(n, "", 1)
            if len(rest) >= 2:
                left = {k for k, x in enumerate(words) if sim(rest, x) >= 0.8}
                if left:
                    out.append(left)
            break
    if not out:
        # Two words in a row as one token, neither whole in it: "أَنْييَكُمْ"
        # is "an ya'tiyakumu" said again (Al-Baqarah 248).
        for j in range(len(words) - 1):
            if sim(token, words[j] + words[j + 1]) >= 0.8:
                out = [{j}, {j + 1}]
                break
    return out


def groups_in_part(words, at, proven, loose, ayah_start, nxt, holds):
    """The spans an ayah is lit in, in part: [[first word, last word, when
    lit]], or None where that is the whole ayah. The rules are
    `lit_in_part`'s (in `measure`), which gives this each word's start
    (`at`), whether it is proven, the tokens of the free reading that are
    no word's pair, with their times (`loose`), and `holds(lo, hi, a, b)`:
    what the stretch a-b, read alone, holds that could be another word, or
    None where it cannot be shown to be these words at all.

    Every reading is kept and none overrules another (Dec 14 2026, the
    proof on 151 ayat whose order is known: 64 had a word said while
    another group was lit). The model reads a stretch differently in each
    window: Aal-E-Imran 8's "min", held 145.9-150.8s, read alone is "min
    ladunka rahmatan wahab lana min"; widened to "min ladunka rahmatan"
    (to 152.9s) and read again it is "min ladunka rahmatan" alone, and the
    "wahab lana" he went back to was gone. So a group takes in every word
    any reading inside its stretch heard, not the first, and what a
    narrower reading heard still stands for the wider group.
    """
    n = len(words)
    spans = []
    for q in range(n):
        if proven[q] and (not spans or at[q] > spans[-1][2] + MIN_WORD_SECONDS):
            spans.append([q, q, at[q]])
        elif spans:
            spans[-1][1] = q
        else:
            spans.append([0, q, ayah_start])
    # The first word not proven and the first proven one no later than the
    # ayah's own start: nothing to tell them apart by.
    if len(spans) > 1 and spans[1][2] <= spans[0][2] + MIN_WORD_SECONDS:
        spans[1][0] = 0
        del spans[0]
    # (from, to, tokens): what was heard, and in which stretch.
    heard = [(x, x, [token]) for token, x in loose]
    read = set()

    while len(spans) > 1:
        ends = [sp[2] for sp in spans[1:]] + [nxt]
        found = None
        for i, sp in enumerate(spans):
            a, b = sp[2], ends[i]
            key = (sp[0], sp[1], round(a, 2), round(b, 2))
            if key not in read and not ((sp[0] == sp[1] and b - a < HELD_SECONDS) or b - a < 0.3):
                read.add(key)
                tokens = holds(sp[0], sp[1], a, b)
                if tokens is None:
                    return None  # not shown to be these words: the ayah whole
                heard.append((a, b, tokens))
            need = set()
            for x, y, tokens in heard:
                if x < a - 0.01 or y > b + 0.01 or (x == y and not a <= x < b):
                    continue
                for token in tokens:
                    for piece in words_in_token(words, token):
                        # A piece like two different words ("انا" of the
                        # glued token is "innana" as much as "amanna") is
                        # taken for each: wider is the safe side. Of one
                        # word's copies, the nearest: the smallest group.
                        for spelt in {norm(words[j]) for j in piece}:
                            copies = [j for j in piece if norm(words[j]) == spelt]
                            if not any(sp[0] <= j <= sp[1] for j in copies):
                                need.add(min(copies, key=lambda j: min(abs(j - sp[0]), abs(j - sp[1]))))
            if need:
                found = (i, need)
                break
        if found is None:
            break
        # The span takes in those words and everything between.
        i, need = found
        ks = [next(x for x, sp in enumerate(spans) if sp[0] <= j <= sp[1]) for j in need] + [i]
        a, b = min(ks), max(ks)
        spans[a:b + 1] = [[spans[a][0], spans[b][1], spans[a][2]]]
    return spans if len(spans) > 1 else None


def run(model, seg):
    """The model's frames over `seg`, back on the CPU for alignment.

    A long window can outgrow the GPU's memory (the first library round,
    Dec 2 2026: "Insufficient Memory" on the M4, which killed the whole
    batch of six). That window alone goes to the CPU, which gives the same
    frames; the model is moved back after.
    """
    # Metal can also abort the process outright rather than raise, so a
    # window this long never goes to the GPU at all.
    if DEVICE == "cpu" or seg.numel() > GPU_MAX_SECONDS * SR:
        on_cpu = DEVICE == "cpu"
        if not on_cpu:
            model.to("cpu")
        try:
            return model(seg.unsqueeze(0)).logits.float()
        finally:
            if not on_cpu:
                model.to(DEVICE)
    try:
        return model(seg.unsqueeze(0).to(DEVICE)).logits.float().cpu()
    except RuntimeError as e:
        if "memory" not in str(e).lower() and "MPS" not in str(e):
            raise
        torch.mps.empty_cache()
        model.to("cpu")
        try:
            return model(seg.unsqueeze(0)).logits.float()
        finally:
            model.to(DEVICE)


def held_holds_another(proc, model, wave, words, starts, next_start, order=None):
    """Rule 3: where one word would stay lit a long time, is it only that word?

    The free reading of a whole ayah's window can hear nothing at all over
    plain speech: on Al-Ajmy's Maryam 69 it went from "ayyuhum" at 822.8s to
    "ashaddu" at 827.8s with blanks between, where the reciter says
    "ashaddu 'ala r-rahm..." at 823.7s, stops, and goes back to "ashaddu" —
    so "ayyuhum" would have stayed lit through four seconds of other words,
    and rules 1 and 2 both passed it. Read alone, the stretch says what it
    holds. A word held long on purpose (Ar-Rahman's "ala'i", 2.3s) holds
    only itself.
    """
    tok = proc.tokenizer
    vocab = tok.get_vocab()
    delim = vocab.get(tok.word_delimiter_token)
    bounds = starts + [next_start]
    # With a reciter going back the same word is said twice: "another" is
    # another word of the text, never this one again.
    order = order or list(range(len(words)))
    for i, k in enumerate(order):
        word = words[k]
        a, b = bounds[i], bounds[i + 1]
        if b - a < HELD_SECONDS:
            continue
        seg = wave[int(a * SR):int(b * SR)]
        with torch.inference_mode():
            logits = run(model, seg)
        heard = proc.decode(logits[0].argmax(-1), output_word_offsets=True).word_offsets
        ratio = seg.numel() / logits.shape[1] / SR
        w = another_word_in(words, k, [h["word"] for h in heard])
        if w is not None:
            lp = torch.log_softmax(logits, dim=-1).cpu()
            lp = torch.cat([lp, torch.full((1, lp.shape[1], 1), STAR_LOGP)], dim=-1)
            if not frames_hold_another(lp, words, k, lambda f, said: path_nats(f, said, vocab, delim, tok.pad_token_id, len(vocab))):
                if DEBUG:
                    print(f"    rule 3: {word} {a:.1f}-{b:.1f}s heard as {w}, no other word in the frames", flush=True)
                w = None
        if w is not None:
            if DEBUG:
                print(f"    rule 3: {word} {a:.1f}-{b:.1f}s holds {w}", flush=True)
            LAST_FAULT["fault"] = {"word": word, "from": round(float(a), 2), "to": round(float(b), 2), "holds": w}
            HELD_HEARD.append((a, b, [(x["word"], a + x["start_offset"] * ratio) for x in heard]))
            return True
    return False


def path_nats(lp, said, vocab, delim, blank, star):
    """How well frames `lp` (with the star column) hold `said`, star between
    the words: the aligned path's log-probability, or None where it cannot
    be aligned at all."""
    ids = [star]
    for w in said:
        own = [vocab[ch] for ch in w if ch in vocab and vocab[ch] != delim]
        if not own:
            return None
        ids.extend(own)
        ids.append(star)
    try:
        _, scores = torchaudio.functional.forced_align(
            lp, torch.tensor([ids], dtype=torch.int32), blank=blank)
    except Exception:
        return None
    return float(scores[0].sum())


def frames_hold_another(lp, words, k, score):
    """Rule 3's second look (ABSENT_NATS): do the stretch's frames hold any
    other word of the ayah beside words[k]? `score(lp, said)` is path_nats.
    True unless every other word, before or after the held one, costs the
    path ABSENT_NATS or more: unsure stays refused."""
    base = score(lp, [words[k]])
    if base is None:
        return True
    seen = {norm(words[k])}
    for other in words:
        if norm(other) in seen:
            continue
        seen.add(norm(other))
        for said in ([words[k], other], [other, words[k]]):
            got = score(lp, said)
            if got is not None and got - base > ABSENT_NATS:
                return True
    return False


def only_itself(word, heard):
    """A held word heard in pieces: do the pieces spell it and nothing more?

    Read alone, a long word often comes back in parts: "يَا" + "أَيُّهَا" for
    يَاأَيُّهَا, "مِنْ" + "هُمْ" for مِنْهُمْ, only "عل" for a عَلِيمٌ held 3s. A
    part can pass for another word of the ayah ("مِنْ", "لَكُمْ" in
    وَأَرْجُلَكُمْ, "عل" for عَلَىٰ) and rule 3 refused the ayah for it: 531
    ayat in the library's ledger (Dec 13 2026).

    Every piece must be found in the word's own letters, in order, each after
    the one before, with nothing left over; and together at least half the
    word. So "بِالرَّحْمَٰنِ" + "مِن" is not itself (the word is spent before
    "مِن": that is the next word, مِنكَ, Maryam 18), nor a lone "مِن" in it
    (2 letters of 7), nor Al-Ajmy's Maryam 69. Exact letters, no likeness:
    a piece misheard ("كَا" for "يَا") leaves the ayah refused as before.

    Re-read with the model (Dec 13 2026, 16 reciters): 24 of 41 such
    refusals are itself by this; of 70 refused for holding a different
    word, 1 (مِمَّا heard as "مَّا": itself).
    """
    w = norm(word)
    at = got = 0
    pieces = [p for p in (norm(h) for h in heard) if p]
    if not pieces:
        return False
    for p in pieces:
        i = w.find(p, at)
        if i < 0:
            return False
        at = i + len(p)
        got += len(p)
    return got * 2 >= len(w)


def another_word_in(words, k, heard):
    """Rule 3's verdict on one held stretch: the token that is another word
    of the ayah, or None. `heard` is the stretch read alone, in order."""
    word = words[k]
    if only_itself(word, heard):
        return None
    for w in heard:
        if len(norm(w)) < 2 or sim(w, word) >= 0.8:
            continue
        if any(sim(w, other) >= 0.8 for j, other in enumerate(words) if j != k):
            return w
    return None


def main():
    if sys.argv[1] == "--batch":
        jobs = json.load(open(sys.argv[2]))
    else:
        jobs = [{"audio": sys.argv[1], "corpus": sys.argv[2], "spec": sys.argv[3], "out": sys.argv[4]}]
    if not jobs:
        return
    proc = AutoProcessor.from_pretrained(MODEL)
    model = AutoModelForCTC.from_pretrained(MODEL).eval().to(DEVICE)
    corpus = {}
    for line in open(jobs[0]["corpus"], encoding="utf8"):
        p = line.strip().split("|", 2)
        if len(p) == 3:
            corpus[(int(p[0]), int(p[1]))] = p[2]
    for job in jobs:
        try:
            measure(proc, model, corpus, job)
        except Exception as e:  # one recording's failure is that recording's
            print(f"failed {job['audio']}: {str(e)[:120]}", flush=True)


def measure(proc, model, corpus, job):
    tok = proc.tokenizer
    vocab = tok.get_vocab()
    blank = tok.pad_token_id
    delim = vocab.get(tok.word_delimiter_token)
    star = len(vocab)
    spec = json.load(open(job["spec"]))
    surah = spec["surah"]
    first = corpus.get((surah, 1), "").split()
    prepended = surah not in (1, 9)

    def text_of(ayah):
        if ayah == 0:
            return " ".join(first[:BASMALA_WORDS]) if prepended else None
        t = corpus.get((surah, ayah))
        if t and ayah == 1 and prepended:
            t = " ".join(t.split()[BASMALA_WORDS:])
        return t

    raw = subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", job["audio"], "-ar", str(SR), "-ac", "1",
         "-f", "f32le", "-"], capture_output=True, check=True).stdout
    wave = torch.frombuffer(bytearray(raw), dtype=torch.float32)
    total = wave.numel() / SR

    timings = sorted(spec["timings"], key=lambda t: t["startSeconds"])
    # Some entries only (`only`: [[ayah, startSeconds]]), every entry still
    # there to bound its neighbours' windows as in a full run.
    only = {(a, round(at, 2)) for a, at in spec["only"]} if spec.get("only") is not None else None
    out, checked, refused, parts, shadow = [], 0, [], [], []
    for k, t in enumerate(timings):
        if only is not None and (t["ayah"], round(t["startSeconds"], 2)) not in only:
            continue
        text = text_of(t["ayah"])
        words = text.split() if text else []
        # Told to the model in its own spelling, one word for one (header).
        words = [model_spelling(w) for w in words]
        if not words:
            continue
        checked += 1
        nxt = timings[k + 1]["startSeconds"] if k + 1 < len(timings) else total
        start = max(0.0, t["startSeconds"] - LEAD)
        end = min(total, max(t["endSeconds"], nxt) + TAIL)
        seg = wave[int(start * SR):int(end * SR)]
        if seg.numel() < SR // 2 or end - start > 300:
            refused.append({"ayah": t["ayah"], "at": t["startSeconds"],
                            "why": [{"rule": "window", "seconds": round(end - start, 2)}]})
            continue
        with torch.inference_mode():
            logits = run(model, seg)
        ratio = seg.numel() / logits.shape[1] / SR

        # The free reading: the same frames, greedily, told nothing.
        decoded = proc.decode(logits[0].argmax(-1), output_word_offsets=True, output_char_offsets=True)
        free = free_tokens(decoded, start, ratio)

        logp = torch.log_softmax(logits, dim=-1)
        logp = torch.cat([logp, torch.full((1, logp.shape[1], 1), STAR_LOGP)], dim=-1)

        why = []
        outer_why = why

        def aligned_starts(said, lp, offset, r, marks=None):
            """Rule 1: where each of `said` starts in frames `lp`, or None.

            With `marks` (a list), no word refuses the rest: every start is
            returned and `marks` says which words passed (`lit_in_part`);
            nothing is added to `why`."""
            why = outer_why if marks is None else []
            # star, word, star, word, ... star: a pause may fall between any
            # two words (a waqf mid-ayah, a breath); without the star it would
            # be charged to the letters either side.
            ids, spans_of = [star], []
            for w in said:
                own = [vocab[ch] for ch in w if ch in vocab and vocab[ch] != delim]
                if not own:
                    why.append({"rule": 1, "fault": "no letters", "word": w})
                    return None
                spans_of.append((len(ids), len(ids) + len(own) - 1))
                ids.extend(own)
                ids.append(star)
            try:
                aligned, scores = torchaudio.functional.forced_align(
                    lp, torch.tensor([ids], dtype=torch.int32), blank=blank)
            except Exception:
                why.append({"rule": 1, "fault": "align failed"})
                return None
            spans = torchaudio.functional.merge_tokens(aligned[0], scores[0].exp())
            if len(spans) != len(ids):
                why.append({"rule": 1, "fault": "spans"})
                return None
            starts = []
            for a, b in spans_of:
                letters = spans[a:b + 1]
                frames = sum(s.end - s.start for s in letters)
                score = sum(s.score * (s.end - s.start) for s in letters) / max(1, frames)
                s0 = offset + spans[a].start * r
                s1 = offset + spans[b].end * r
                low = score < MIN_SCORE or s1 - s0 < MIN_WORD_SECONDS
                if marks is not None:
                    marks.append(not low)
                elif low:
                    why.append({"rule": 1, "word": said[len(starts)], "score": round(float(score), 3),
                                "seconds": round(float(s1 - s0), 3)})
                    return None
                starts.append(s0)
            return starts

        def holds_up(order, starts, heard):
            """Rules 2 and 3 over the words said in `order`."""
            said = [words[i] for i in order]
            LAST_FAULT.clear()
            if not agree(said, starts, heard, (t["startSeconds"], nxt)):
                why.append({"rule": 2, "said": " ".join(f"{w}@{x:.1f}" for w, x in zip(said, starts)),
                            **LAST_FAULT})
                return None
            LAST_FAULT.clear()
            if held_holds_another(proc, model, wave, words, starts, nxt, order):
                why.append({"rule": 3, **LAST_FAULT})
                return None
            return starts

        def frames(a, b):
            piece = wave[int(a * SR):int(b * SR)]
            with torch.inference_mode():
                lg = run(model, piece)
            r = piece.numel() / lg.shape[1] / SR
            lp = torch.log_softmax(lg, dim=-1)
            lp = torch.cat([lp, torch.full((1, lp.shape[1], 1), STAR_LOGP)], dim=-1)
            heard = free_tokens(proc.decode(lg[0].argmax(-1), output_word_offsets=True, output_char_offsets=True), a, r)
            return lp, r, heard

        def jumps_hold(order, starts):
            """Rule 4, for the second guess only: each side of every jump back,
            read alone, holds the words said again, each within AGREE_SECONDS
            of where it was lit; and those words are nowhere else in the ayah
            (a copy elsewhere could be the one said). On the Dec 10 sample 39
            of 44 second-guess passes held to 0.04s; the 5 others were heard
            0.26-0.30s off, or not at all, on one side."""
            for i in range(1, len(order)):
                if order[i] > order[i - 1]:
                    continue
                lo, hi = order[i], order[i - 1]
                said = [words[k] for k in range(lo, hi + 1)]
                if any(words[k:k + len(said)] == said for k in range(len(words)) if k != lo):
                    why.append({"rule": 4, "fault": "copy elsewhere", "at": round(starts[i], 2)})
                    return False
                first = [p for p in range(i) if lo <= order[p] <= hi][-len(said):]
                second = list(range(i, min(i + len(said), len(order))))
                nxt_at = starts[second[-1] + 1] if second[-1] + 1 < len(starts) else min(end, starts[second[-1]] + 2.0)
                for side, a, b in ((first, starts[first[0]] - 0.3, starts[i] - 0.05),
                                   (second, starts[i] - 0.3, nxt_at - 0.05)):
                    a = max(start, a)
                    if b - a < 0.3:
                        why.append({"rule": 4, "fault": "side too short", "at": round(starts[i], 2)})
                        return False
                    heard = frames(a, b)[2]
                    j = 0
                    for w, p in zip(said, side):
                        m = next((k for k in range(j, len(heard)) if sim(w, heard[k][0]) >= 0.6), None)
                        if m is None or abs(heard[m][1] - starts[p]) > AGREE_SECONDS:
                            why.append({"rule": 4, "word": w, "at": round(starts[p], 2),
                                        "heard": None if m is None else round(heard[m][1], 2)})
                            return False
                        j = m + 1
            return True

        def went_back_further(order, starts):
            """Rule 5, for any order that goes back: the reciter did not go
            back further than the guess. From the last word before a jump to
            the word gone back to, the frames must not hold the word before
            that one (ABSENT_NATS, as rule 3's second look), or the word
            before the jump stays lit while he says it. Dec 13 2026, the 121
            jumps on probe and controls: 119 at -51 or lower, two at +8.3 and
            +10.7, each a jump one word short and lit so until then (33:37
            back to "amsik 'alayka", guessed "'alayka"; 19:67 back to "anna
            khalaqnahu", guessed "khalaqnahu")."""
            for i in range(1, len(order)):
                m, last = order[i], order[i - 1]
                if m > last or m == 0 or norm(words[m - 1]) == norm(words[last]):
                    continue
                if starts[i] - starts[i - 1] < 0.3:
                    continue
                lp, _, read = frames(starts[i - 1], starts[i])
                lp = lp.cpu()
                base = path_nats(lp, [words[last]], vocab, delim, blank, star)
                more = path_nats(lp, [words[last], words[m - 1]], vocab, delim, blank, star)
                if base is None or (more is not None and more - base > ABSENT_NATS):
                    if DEBUG:
                        print(f"    rule 5: back to {words[m]}, and {words[m - 1]} before it is in the frames", flush=True)
                    # Where the stretch's own reading heard it, if it did:
                    # the guess is tried again from there (`a_word_further`).
                    at = next((x for w, x in read if sim(w, words[m - 1]) >= 0.8), None)
                    why.append({"rule": 5, "word": words[m - 1], "at": round(float(starts[i]), 2),
                                **({} if at is None else {"heard": round(float(at), 2)})})
                    return True
            return False

        def placed_in_runs(order, jumps):
            """A reciter going back: each run of the order aligned in its own
            window, cut where the jump back was heard.

            Not the whole ayah's window: the model reads a window in context,
            and across a jump it garbles the words either side of it. Maher's
            55:33 says "aqtari s-samawati" and goes back; in the whole window
            the free reading hears "التُمْ" and "as-samawati" scores 0.14, read
            up to the jump it is heard whole."""
            # Each run from a little before its jump word was heard (a free
            # reading's start can be late, and a window that cuts into a word
            # garbles it), to where the next jump word was heard; the stars
            # take whatever of a neighbour a window holds.
            cuts = [(0, start, None)] + [(i, at - JUMP_LEAD, at) for i, at in jumps] + [(len(order), None, end)]
            starts, heard, said = [], [], []
            for (i, a, _), (j, _, b) in zip(cuts, cuts[1:]):
                a = max(start, a)
                if b - a < 0.3:
                    why.append({"rule": "run", "fault": "too short"})
                    return None
                lp, r, h = frames(a, b)
                run_words = order[i:j]
                if j < len(order):
                    # Where this run got to before going back, as its own
                    # window hears it: 55:33's first run reaches "wal-ard",
                    # which the whole window's reading never heard at all.
                    reach, at = run_words[-1], run_words[0] - 1
                    for w, _ in join_vocative(h):
                        nxt_word = next((m for m in range(at + 1, min(len(words), at + 4))
                                         if sim(words[m], w) >= 0.6), None)
                        if nxt_word is not None:
                            at = nxt_word
                    run_words = list(range(run_words[0], max(reach, at) + 1))
                got = aligned_starts([words[x] for x in run_words], lp, a, r)
                if got is None:
                    return None
                starts += got
                heard += h
                said += run_words
            order[:] = said
            return holds_up(said, starts, heard)

        def lit_in_part():
            """A refused ayah lit in part: (starts, first) or None.

            The owner, Dec 14 2026: "if an ayah has most of it lit but some
            not, thats fine", the words not proven to "light together" (not
            at a best guess). In the text's order, as first aligned:

            - a word is proven by itself: rule 1, and its own pair in the
              free reading within AGREE_SECONDS (rule 2 for one word);
            - the light changes only when a proven word starts. A word not
              proven is lit together with the proven word before it (before
              the first, from the ayah's own start), until the next proven
              word starts;
            - whatever is lit, a word or a group, holds only its own words:
              a token rule 2 heard again there, or one the stretch read
              alone holds (rule 3, for every group and every word held
              HELD_SECONDS), that is a word of the ayah outside it widens
              the group to take that word in. A reciter going back becomes
              one group over what he said twice. Widened to the whole ayah,
              nothing is stored: it lights whole, as before;
            - and the ayah is heard as this text by rule 2's own bar
              (MIN_HEARD of its words heard at all), or a few common words
              pairing by chance would light another text's stretch.
            """
            n = len(words)
            marks = []
            at = aligned_starts(words, logp, start, ratio, marks)
            if at is None or n < 2:
                return None
            LAST_PAIRS.clear()
            agree(words, at, free, (t["startSeconds"], nxt))
            matched = LAST_PAIRS.get("matched") or [None] * n
            again = LAST_PAIRS.get("loose") or []
            if sum(m is not None for m in matched) < n * MIN_HEARD:
                return None
            proven = [marks[q] and matched[q] is not None and matched[q] <= AGREE_SECONDS for q in range(n)]
            if DEBUG:
                print("    in part: proven " + " ".join(f"{'+' if p else '-'}{w}@{x:.1f}" for p, w, x in zip(proven, words, at))
                      + f" | again {again}", flush=True)

            def holds(lo, hi, a, b):
                """The stretch a-b read alone: the tokens that could be another word."""
                lp, _, heard = frames(a, min(b, end))
                tokens = [w for w, _ in heard]
                if DEBUG:
                    print(f"    in part: {' '.join(words[lo:hi + 1])} {a:.1f}-{b:.1f}s read alone: {' '.join(tokens)}", flush=True)
                if lo != hi:
                    # Mostly something that is no word of this ayah: not
                    # shown to be these words at all. A Basmala stored from
                    # 0.1s with its last word at 54.5s (Dec 14 2026, the
                    # sample) made a group of three words 54 seconds long,
                    # over the isti'adha and whatever else came before it.
                    strange = [w for w in tokens if len(norm(w)) >= 2 and max(sim(w, x) for x in words) < 0.6]
                    if len(strange) > max(2, hi - lo + 1):
                        if DEBUG:
                            print(f"    in part: {a:.1f}-{b:.1f}s holds {len(strange)} tokens of no word here", flush=True)
                        return None
                    return tokens
                # One word: rule 3 as it stands, pieces of itself and its
                # second look included.
                w = another_word_in(words, lo, tokens)
                if w is not None and not frames_hold_another(
                        lp.cpu(), words, lo, lambda f, said: path_nats(f, said, vocab, delim, blank, star)):
                    w = None
                # Another word there: everything heard counts, not that one alone.
                return [] if w is None else tokens

            spans = groups_in_part(words, [float(x) for x in at], proven, again, float(t["startSeconds"]), float(nxt), holds)
            if spans is None:
                return None
            lit = [round(sp[2], 2) for sp in spans]
            if any(y <= x for x, y in zip(lit, lit[1:])):
                return None
            if DEBUG:
                print("    in part: " + " | ".join(
                    f"{' '.join(words[sp[0]:sp[1] + 1])}@{sp[2]:.1f}" for sp in spans), flush=True)
            return lit, [sp[0] for sp in spans]

        order = list(range(len(words)))
        HELD_HEARD.clear()
        starts = aligned_starts(words, logp, start, ratio)
        if starts is not None:
            starts = holds_up(order, starts, free)
        if starts is None:
            # A reciter going back inside the ayah: said in the order the free
            # reading heard, then held to the same three rules over that order.
            # Where it went back is read again alone and spliced in, until the
            # guess holds still: the whole window heard Maher's restart at
            # 55:33, "in istata'tum" (159.5s), as "التُمْ", so the first guess
            # jumped to the "an" after it; read alone, it is heard whole.
            heard_as = free
            # A long stretch the whole window heard as blanks is read alone
            # first: Al-Ajmy's 19:69 goes back over "ashaddu 'ala r-rahm" in
            # 822.8-827.8s, which the whole window hears as nothing at all
            # (the stretch rule 3 reads, used here to find the order).
            edges = [start] + [x for _, x in free] + [end]
            for a, b in zip(edges, edges[1:]):
                if b - a >= HELD_SECONDS:
                    _, _, again = frames(max(start, a - 0.2), min(end, b + 0.2))
                    inside = [(w, x) for w, x in again if a + 0.15 < x < b - 0.15]
                    heard_as = sorted([*heard_as, *inside], key=lambda wx: wx[1])
            blank_heard = heard_as
            # First as before, unchanged; then, only where that lit nothing, a
            # second guess (Dec 10 2026, docs/decisions.md "Repeats in long
            # surahs"): the copy gone back to chosen by what was heard next
            # (`choose_copy`), over the stretch rule 3 refused as rule 3 itself
            # read it, and every jump then read alone each side (rule 4).
            # Second, not instead: spliced in where the first guess already
            # held, it moved a jump in Al-Ajmy's 19:67 and lost it.
            for copy in (False, True):
                heard_as = blank_heard
                if copy:
                    # Rule 3's stretch is read on exactly its bounds; the blank
                    # stretch above is read 0.2s wider, between free starts, and
                    # a window that little different can hear nothing: Maher's
                    # 2:45 "wa innaha la-kabira... wa innaha" (702.2-706.4s),
                    # read wider, is "wa innaha l".
                    for a, b, held in HELD_HEARD[:1]:
                        inside = [(w, x) for w, x in held if a + 0.15 < x < b - 0.15]
                        if inside:
                            heard_as = sorted([(w, x) for w, x in heard_as if not a + 0.15 < x < b - 0.15]
                                              + inside, key=lambda wx: wx[1])
                    if heard_as == blank_heard and all(
                            spoken_order(words, heard_as, d, True) == spoken_order(words, heard_as, d)
                            for d in (False, True)):
                        break  # the same guess over the same reading: nothing new
                for _ in range(MAX_GOING_BACK):
                    guess = spoken_order(words, heard_as, choose_copy=copy)
                    if guess is None:
                        break
                    spliced = heard_as
                    for _, at in guess[1]:
                        a, b = max(start, at - REREAD_BEFORE), min(end, at + REREAD_AFTER)
                        _, _, again = frames(a, b)
                        inside = [(w, x) for w, x in again if a + 0.3 <= x <= b - 0.3]
                        spliced = ([(w, x) for w, x in spliced if x < a + 0.3]
                                   + inside + [(w, x) for w, x in spliced if x > b - 0.3])
                    if spliced == heard_as:
                        break
                    # Read again alone, the going back can vanish: Abkar's
                    # 50:38 says "wa ma massana", stops, "massana min
                    # lughub"; the stretch alone holds the first "massana"
                    # (432.6s), the whole window the second (434.5s), and
                    # the window around the jump hears only one. The guess
                    # it was made from then stands, for the rules to judge.
                    if spoken_order(words, spliced, choose_copy=copy) is None:
                        if DEBUG:
                            print("    kept the guess: read again, the going back was not heard", flush=True)
                        break
                    heard_as = spliced
                if DEBUG:
                    print("    heard as: " + json.dumps(heard_as, ensure_ascii=False), flush=True)
                for drop in (False, True):
                    spoken = spoken_order(words, heard_as, drop, copy)
                    if spoken is not None:
                        guess, further = (list(spoken[0]), list(spoken[1])), False
                        for _ in range(1 + MAX_BACK_FURTHER):
                            order = list(guess[0])
                            starts = placed_in_runs(order, guess[1])
                            if starts is not None and (copy or further) and not jumps_hold(order, starts):
                                starts = None
                            if starts is not None and went_back_further(order, starts):
                                starts = None
                            if starts is not None or not why:
                                break
                            guess = a_word_further(words, start, *guess, why[-1])
                            if guess is None:
                                break
                            further = True
                        if starts is not None:
                            break
                if starts is not None:
                    break
        if DEBUG:
            print(f"  {t['ayah']}: {'pass' if starts else 'refused ' + '; '.join(json.dumps(w, ensure_ascii=False) for w in why)}"
                  f"{' order ' + str(order) if starts and order != list(range(len(words))) else ''}"
                  f" | free: {' '.join(f'{w}@{x:.1f}' for w, x in free)}", flush=True)
        if starts is None:
            # Why, kept for the next run (scripts/word-times.ts, the refusal
            # ledger): a change that loosens one check need only read again
            # the ayat that check refused. Empty = not known: read again.
            refused.append({"ayah": t["ayah"], "at": t["startSeconds"], "why": why})
            part = lit_in_part()
            if part is not None:
                parts.append({"ayah": t["ayah"], "at": t["startSeconds"], "starts": part[0], "first": part[1]})
            else:
                # Nothing of it proven: lit at the alignment's own starts,
                # a guess and marked one. The owner's call, Dec 14 2026,
                # asked which corner to cut to have every ayah move: "The
                # last 0.4%" (best guess there, some words early or late).
                # Only here: wherever anything can be proven, it is.
                # As near right as a guess can be (the owner, the same
                # day: "make sure these are as accurate as possible dont
                # cut corners for that but if its 100% not possible then
                # yeah do what we can"): the light still changes only on a
                # word the alignment itself is sure of (rule 1); a word it
                # scored low is lit with the one before it, not on its own.
                sure = []
                at = aligned_starts(words, logp, start, ratio, sure) if len(words) > 1 else None
                spans = []
                for q, x in enumerate(at or []):
                    x = round(float(x), 2)
                    if not spans or (sure[q] and x > spans[-1][1]):
                        spans.append((q if spans else 0, x))
                if len(spans) > 1:
                    parts.append({"ayah": t["ayah"], "at": t["startSeconds"], "starts": [x for _, x in spans],
                                  "first": [q for q, _ in spans], "guess": True})
            continue
        if PARTS_ALWAYS and order != list(range(len(words))):
            # For the proof only: what the ayah would be lit as in part,
            # beside the order that passed, to hold one against the other.
            part = lit_in_part()
            shadow.append({"ayah": t["ayah"], "at": t["startSeconds"],
                           **({} if part is None else {"starts": part[0], "first": part[1]})})
        entry = {"ayah": t["ayah"], "at": t["startSeconds"], "starts": [round(s, 2) for s in starts]}
        if order != list(range(len(words))):
            entry["order"] = order
        out.append(entry)
    json.dump({"ayat": out, "checked": checked, "passed": len(out), "refused": refused, "parts": parts,
               **({"shadow": shadow} if PARTS_ALWAYS else {})}, open(job["out"], "w"))
    print(f"words {len(out)}/{checked} {job['audio']}", flush=True)


if __name__ == "__main__":
    main()
