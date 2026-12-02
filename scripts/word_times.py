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

Writes {"ayat": [{ayah, at, starts}], "checked": n, "passed": n}: one entry
per *passing* timing, `at` the ayah start it was measured against (the
server refuses words whose ayah has since moved), `starts` one per word in
the order the app splits the text on whitespace, seconds in the file.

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
refused ones light whole, as before. Starts only: a word's *end* is its last letter's first
frame, not a held note's end, and nothing should run on it.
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
# A word given less than this was squeezed somewhere it doesn't fit.
MIN_WORD_SECONDS = 0.1

MARKS = re.compile(r"[ً-ٰٟۖ-ۭـ]")


def norm(w):
    w = MARKS.sub("", w)
    for a, b in (("ٱ", "ا"), ("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه")):
        w = w.replace(a, b)
    return w


def sim(a, b):
    return SequenceMatcher(None, norm(a), norm(b)).ratio()


def agree(text_words, forced_starts, free):
    """Rule 2: does the free reading find the same words, once, at the same times?"""
    # The mushaf prints the vocative fused (يَٰٓأَيُّهَا is one word); a free
    # reading hears "ya" and "ayyuha". Joined, keeping where "ya" starts.
    joined = []
    for w, t in free:
        if joined and norm(joined[-1][0]) == "يا":
            joined[-1] = (joined[-1][0] + w, joined[-1][1])
        else:
            joined.append((w, t))
    j, used, matched = 0, set(), []
    for k, word in enumerate(text_words):
        for m in range(j, min(len(joined), j + 4)):
            if sim(word, joined[m][0]) >= 0.6:
                used.add(m)
                matched.append(abs(joined[m][1] - forced_starts[k]))
                j = m + 1
                break
    extra = [joined[m][0] for m in range(len(joined)) if m not in used]
    if any(len(norm(x)) >= 2 and max(sim(x, t) for t in text_words) >= 0.8 for x in extra):
        return False  # a text word heard twice: a repeat
    if len(matched) < len(text_words) * MIN_HEARD:
        return False
    return max(matched, default=9.0) <= AGREE_SECONDS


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


def held_holds_another(proc, model, wave, words, starts, next_start):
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
    bounds = starts + [next_start]
    for i, word in enumerate(words):
        a, b = bounds[i], bounds[i + 1]
        if b - a < HELD_SECONDS:
            continue
        seg = wave[int(a * SR):int(b * SR)]
        with torch.inference_mode():
            logits = run(model, seg)
        heard = proc.decode(logits[0].argmax(-1), output_word_offsets=True).word_offsets
        for h in heard:
            w = h["word"]
            if len(norm(w)) < 2 or sim(w, word) >= 0.8:
                continue
            if any(sim(w, other) >= 0.8 for j, other in enumerate(words) if j != i):
                return True
    return False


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
    out, checked = [], 0
    for k, t in enumerate(timings):
        text = text_of(t["ayah"])
        words = text.split() if text else []
        if not words:
            continue
        checked += 1
        nxt = timings[k + 1]["startSeconds"] if k + 1 < len(timings) else total
        start = max(0.0, t["startSeconds"] - LEAD)
        end = min(total, max(t["endSeconds"], nxt) + TAIL)
        seg = wave[int(start * SR):int(end * SR)]
        if seg.numel() < SR // 2 or end - start > 300:
            continue
        with torch.inference_mode():
            logits = run(model, seg)
        ratio = seg.numel() / logits.shape[1] / SR

        # The free reading: the same frames, greedily, told nothing.
        decoded = proc.decode(logits[0].argmax(-1), output_word_offsets=True)
        free = [(w["word"], start + w["start_offset"] * ratio) for w in decoded.word_offsets]

        logp = torch.log_softmax(logits, dim=-1)
        logp = torch.cat([logp, torch.full((1, logp.shape[1], 1), STAR_LOGP)], dim=-1)
        # star, word, star, word, ... star: a pause may fall between any two
        # words (a waqf mid-ayah, a breath); without the star it would be
        # charged to the letters either side.
        ids, spans_of = [star], []
        for w in words:
            own = [vocab[ch] for ch in w if ch in vocab and vocab[ch] != delim]
            if not own:
                spans_of = None
                break
            spans_of.append((len(ids), len(ids) + len(own) - 1))
            ids.extend(own)
            ids.append(star)
        if spans_of is None:
            continue
        try:
            aligned, scores = torchaudio.functional.forced_align(
                logp, torch.tensor([ids], dtype=torch.int32), blank=blank)
        except Exception:
            continue
        spans = torchaudio.functional.merge_tokens(aligned[0], scores[0].exp())
        if len(spans) != len(ids):
            continue
        starts, ok = [], True
        for a, b in spans_of:
            letters = spans[a:b + 1]
            frames = sum(s.end - s.start for s in letters)
            score = sum(s.score * (s.end - s.start) for s in letters) / max(1, frames)
            s0 = start + spans[a].start * ratio
            s1 = start + spans[b].end * ratio
            if score < MIN_SCORE or s1 - s0 < MIN_WORD_SECONDS:
                ok = False
                break
            starts.append(s0)
        if not ok or not agree(words, starts, free):
            continue
        if held_holds_another(proc, model, wave, words, starts, nxt):
            continue
        out.append({"ayah": t["ayah"], "at": t["startSeconds"],
                    "starts": [round(s, 2) for s in starts]})
    json.dump({"ayat": out, "checked": checked, "passed": len(out)}, open(job["out"], "w"))
    print(f"words {len(out)}/{checked} {job['audio']}", flush=True)


main()
