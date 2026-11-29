"""
CTC forced alignment of known Qur'an text against a recitation.

The opposite question to the one whisper answers. Whisper is asked "what was
said, and roughly when"; this is told exactly what was said and asked only
"where is each character". The text is fixed, so there is nothing to mishear,
and CTC gives alignment at frame level natively rather than inferring it —
which is why it lands on the word where a transcript-matching aligner lands a
word or two early. Measured against the same probe: Ash-Shu'ara 3/8 exact
became 7/8, and every ayah it places is either exact or unreadable by the
probe, never slightly off.

Called by lib/forced-align.ts with a JSON of {surah, ayat:[{ayah}], basmala}
saying which lines the recording contains — whisper's job, and one it does
well. Their *times* are deliberately not used.

**Chunk boundaries come from text proportion and the previous pass, never from
whisper.** Whisper's times are reliable on distinctive ayat and collapse
entirely on repeated ones: on Ar-Rahman, whose refrain recurs 31 times, it
stamped nineteen consecutive ayat at 348.46s when ayah 50 is really near 230s.
Three separate attempts to rescue those anchors all failed the drift test —
spreading tied runs, trusting only untied anchors, trusting only well-separated
ones — because the collapse produces individually wrong but unique times too,
so nothing about an anchor's shape says whether to believe it.

What does work is not consulting them. Recitation rate is roughly steady within
one recording, so laying the lines out in proportion to how much text each
holds is a decent first guess that cannot collapse; each pass then re-chunks on
what the last one measured. Measured on Ar-Rahman, worst drift by pass count:
1 pass 4 ayat, 3 passes 4, 5 passes 3 — and ayah 50 went from 4 ayat out to
exact. Anchor-based chunking on the same recording drifted 16.
"""
import json, os, subprocess, sys
import torch, torchaudio
from transformers import AutoProcessor, AutoModelForCTC

MODEL = "rabah2026/wav2vec2-large-xlsr-53-arabic-quran-v_final"
SR = 16000
CHUNK_SECONDS = 30.0
# Widest audio one chunk may cover before it is split. Past this a window is
# almost certainly spanning something that isn't in the text.
MAX_CHUNK_SECONDS = 60.0
# Longest window the model is run over in one go. A chunk is bounded by the
# next chunk's first line, so a chunk just before a long stretch that isn't
# the surah — a talk between two sets of rakahs, cut from the recording but
# still in the original the timeline's offsets are kept in — reaches across
# all of it, and the model's memory grows with the square of the window:
# Gebril's Al-Anbiya (a two-hour Taraweeh night) gave it one 760s window over
# an eleven-minute talk, and macOS killed the aligner three times, the last
# with nothing else running. A window past this is run in LOGIT_PIECE_SECONDS
# pieces (each with LOGIT_CONTEXT_SECONDS either side, trimmed off) and the
# frames joined, so the alignment still sees the whole window. Real windows
# measured up to 286s (Al-Anbiya) and 215s (Al-Hajj), and those ran whole and
# right before, so the bar sits above them and they are untouched.
WHOLE_WINDOW_MAX_SECONDS = 300.0
LOGIT_PIECE_SECONDS = 60.0
LOGIT_CONTEXT_SECONDS = 3.0
# The last chunk runs to the end of the file, and the file can go on far past
# the surah: Gebril's Al-Anbiya is followed in its original by nineteen minutes
# of Witr and du'a, and its last ayah was placed there, at 4248s against a
# real 3405s. Past the bar above, the last chunk ends this long after its own
# last line's seed. A normal recording's last window is nowhere near the bar.
LAST_CHUNK_TAIL_SECONDS = 120.0
# wav2vec2's frame is 320 samples (20 ms at 16 kHz).
FRAME_SAMPLES = 320
PAD = 2.5
# Log-probability, per 20ms frame, of an extra "anything" token placed before,
# between and after the lines of a chunk.
#
# Forced alignment has to lay the text it is given across *all* the audio it
# is given, and a recording is not only the surah. Ash-Shu'ara here turned out
# to hold a whole Al-Fatihah between ayat 48 and 49 — a second rakah — and
# with nowhere else to put those forty seconds the path spread the ayat either
# side across them: ayah 49 landed 12.3s early, inside the Fatihah. CTC is
# peaky, so most frames of *any* speech score well as blank, and stretching a
# line over foreign audio is cheap; nothing in the scores objects.
#
# This token is the somewhere else. It costs a flat amount per frame — more
# than text that fits (a correct path runs near 0) and less than text that
# doesn't — so audio no line accounts for is absorbed rather than spread.
# Scored by cutting the audio at every ayah start and asking whether the ayah
# opens exactly there (exact / a word or more early / not heard):
#
#                              Ash-Shu'ara, 104    Al-Baqarah six-rakah, 52
#   whisper + pause snap       53 / 27 / 24        28 /  5 / 19   (as stored)
#   no such token              87 /  4 / 13             —
#   -1.2                       88 /  3 / 13        36 /  1 / 15
#   -0.3                       91 /  1 / 12        39 /  0 / 13
#   -0.15                      91 /  1 / 12        39 /  0 / 13
#
# -0.3 because that is where it stops improving, and the cheaper it is the
# more readily it would take frames from a line that merely scores badly.
STAR_LOGP = -0.3
# The most of the next chunk's lines a chunk also aligns, without reporting
# them — see where it's used. FA_LOOKAHEAD=0 is the chunking before Nov 2026,
# kept so the two can be compared on the same spec.
#
# Measured Nov 21 2026 over 38 forced timelines (1,322 starts), hearing four
# seconds from every start that moved more than half a second, old -> new:
#   one line                     27 fixed, 3 broken
#   two lines, always            28 fixed, 3 broken — but Gebril's Al-Alaq 1
#                                lost both its starts and 4 its fix
#   two lines after a refrain    29 fixed, 3 broken (as shipped)
# Of the three broken, two are reciters saying the ayah twice (Ibrahim Idris's
# An-Nisa 158, Gebril's Al-Qasas 5), where the new start is the second saying;
# Maher's Al-Hadid 6 is the one real loss, 2.6s late.
LOOKAHEAD_LINES = int(os.environ.get("FA_LOOKAHEAD", "2"))
# A second line rides along when the first one's words come back, word for
# word, within this many lines.
REFRAIN_SPAN = 3
# Five, because that is where Ar-Rahman stopped improving. Each pass is one
# more sweep of the recording, so this is the whole cost knob.
DEFAULT_PASSES = 5


def load_corpus(path):
    out = {}
    with open(path, encoding="utf8") as f:
        for line in f:
            p = line.strip().split("|", 2)
            if len(p) == 3:
                out[(int(p[0]), int(p[1]))] = p[2]
    return out


def window_logits(model, seg):
    """The model's frames over `seg`, in pieces when it is too long to run whole."""
    n = seg.numel()
    if n <= WHOLE_WINDOW_MAX_SECONDS * SR:
        return model(seg.unsqueeze(0)).logits
    step, ctx = int(LOGIT_PIECE_SECONDS * SR), int(LOGIT_CONTEXT_SECONDS * SR)
    parts = []
    for s0 in range(0, n, step):
        s1 = min(n, s0 + step)
        a, b = max(0, s0 - ctx), min(n, s1 + ctx)
        lg = model(seg[a:b].unsqueeze(0)).logits
        k0, k1 = (s0 - a) // FRAME_SAMPLES, (s1 - a) // FRAME_SAMPLES
        parts.append(lg[:, k0:min(k1, lg.shape[1])])
    return torch.cat(parts, dim=1)


def main():
    audio_path, corpus_path, spec_path, out_path = sys.argv[1:5]
    passes = int(sys.argv[5]) if len(sys.argv) > 5 else DEFAULT_PASSES

    proc = AutoProcessor.from_pretrained(MODEL)
    model = AutoModelForCTC.from_pretrained(MODEL).eval()
    tok = proc.tokenizer
    vocab = tok.get_vocab()
    delim, blank = tok.word_delimiter_token, tok.pad_token_id

    def to_ids(text):
        ids = []
        for wi, word in enumerate(text.split()):
            if wi:
                ids.append(vocab[delim])
            ids.extend(vocab[ch] for ch in word if ch in vocab)
        return ids

    corpus = load_corpus(corpus_path)
    spec = json.load(open(spec_path))
    surah = spec["surah"]

    raw = subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", audio_path, "-ar", str(SR), "-ac", "1",
         "-f", "f32le", "-"], capture_output=True, check=True).stdout
    wave = torch.frombuffer(bytearray(raw), dtype=torch.float32)
    total = wave.numel() / SR

    # The lines to place. `ayah: 0` is the Basmala, recited before every surah
    # but At-Tawbah and not one of its numbered ayat — the app shows it as its
    # own line, so it is timed as its own line.
    lines = []
    # The corpus prints the Basmala inside ayah 1 of every surah but
    # Al-Fatihah (where it *is* ayah 1) and At-Tawbah (which has none). Aligned
    # as it stands, ayah 1 asked CTC for the Basmala a second time — after the
    # Basmala's own line, when the formula was heard — so ayah 1 was laid over
    # the formula: on Youssef Gebril's Al-Alaq it lit at 0:03.1, mid-Basmala,
    # against "iqra" at 0:14.1. And a reciter going back to ayah 1 does not say
    # the formula again, so the repeat lit in the pause before it. Ayah 1 is
    # aligned on its own words; a formula with no line of its own goes to the
    # star token in front, like any other sound that isn't the text.
    basmala_prefix = corpus.get((1, 1), "")
    for k, item in enumerate(spec["ayat"]):
        n = item["ayah"]
        text = spec.get("basmala") if n == 0 else corpus.get((surah, n))
        if n == 1 and surah != 1 and text and basmala_prefix and text.startswith(basmala_prefix):
            text = text[len(basmala_prefix):].strip()
        if text:
            lines.append({"ayah": n, "text": text, "anchor": item.get("startSeconds"),
                          "spec_index": k})
    if not lines:
        json.dump({}, open(out_path, "w"))
        return

    def weight(ln):
        return max(1, len(ln["text"]))

    # Seed from whisper where its times are healthy, from text proportion where
    # they have collapsed. Neither wins everywhere and the difference is large
    # in both directions, which is why this is a decision rather than a
    # preference: seeded from proportion, Ash-Shu'ara — whose anchors are
    # perfectly ordered — drifted six ayat where the anchors had it exact;
    # seeded from anchors, Ar-Rahman drifted sixteen where proportion had it
    # exact. What separates them is measurable before either is tried.
    counts = {}
    for ln in lines:
        if ln["anchor"] is not None:
            counts[ln["anchor"]] = counts.get(ln["anchor"], 0) + 1
    degenerate = sum(1 for ln in lines
                     if ln["anchor"] is None or counts.get(ln["anchor"], 0) > 1)
    for a, b in zip(lines, lines[1:]):
        if (a["anchor"] is not None and b["anchor"] is not None
                and b["anchor"] < a["anchor"]):
            degenerate += 1

    # Laying lines out by text proportion is only meaningful if the recording
    # holds nothing *but* those lines, and text density says whether it does.
    # Measured over the three recordings this was tuned against:
    #
    #   Ash-Shu'ara, one sitting     7.3 chars/s    2% degenerate
    #   Ar-Rahman, one sitting       9.4 chars/s   36% degenerate
    #   Al-Baqarah, six-rakah        4.2 chars/s   17% degenerate
    #
    # The Taraweeh recording is half Al-Fatihah and the dhikr of rukuh and
    # sujood, none of which is in Al-Baqarah's text, so proportion spreads 52
    # ayat over audio that only half contains them — and every probe drifted
    # two or three ayat. Its anchors are imperfect but they are *anchored to
    # the audio*, which is what a padded recording needs.
    #
    # So proportion is used only when the anchors are badly gone AND the
    # recording is dense enough to be nothing but recitation.
    dense = (sum(weight(l) for l in lines) / total) >= 6.0 if total > 0 else False
    collapsed = degenerate > len(lines) * 0.25 and dense

    if collapsed:
        tot_w = sum(weight(l) for l in lines)
        acc = 0.0
        for ln in lines:
            ln["t"] = total * acc / tot_w
            acc += weight(ln)
    else:
        # Anchors, with tied runs repaired between the anchors either side.
        #
        # Every member of a tie is distrusted, the first one included. When
        # whisper loses a passage it does not merely stamp several ayat alike,
        # it stamps them all at the moment it regained the thread: on the
        # six-rakah recording, ayat 40 to 48 all at 1517.6s, when ayah 39 is at
        # 1279.6 and ayah 50 at 1561.3 — ten ayat spanning 282 seconds, filed
        # as if they spanned none. Believing the first of that run started the
        # chunk 240 seconds late and everything in it landed seven ayat out.
        #
        # Their neighbours are still good, so the run is spread between them in
        # proportion to how much text each line holds. Wrong by a second or
        # two, where the anchor was wrong by four minutes.
        trusted = [
            i for i, ln in enumerate(lines)
            if ln["anchor"] is not None and counts.get(ln["anchor"], 0) == 1
        ]
        # Keep only a strictly increasing run; a lone out-of-order survivor is
        # not evidence of anything.
        kept, last_t = [], None
        for i in trusted:
            t = lines[i]["anchor"]
            if last_t is None or t > last_t:
                kept.append(i)
                last_t = t
        trusted = kept

        if not trusted:
            tot_w = sum(weight(l) for l in lines)
            acc = 0.0
            for ln in lines:
                ln["t"] = total * acc / tot_w
                acc += weight(ln)
        else:
            for i in trusted:
                lines[i]["t"] = lines[i]["anchor"]
            for k in range(trusted[0]):
                lines[k]["t"] = lines[trusted[0]]["t"] * k / max(1, trusted[0])
            for a, b in zip(trusted, trusted[1:]):
                if b == a + 1:
                    continue
                lo, hi = lines[a]["t"], lines[b]["t"]
                ws = [weight(lines[k]) for k in range(a, b)]
                tot, acc = sum(ws), 0.0
                for k in range(a + 1, b):
                    acc += ws[k - a - 1]
                    lines[k]["t"] = lo + (hi - lo) * acc / tot
            tail = trusted[-1]
            if tail < len(lines) - 1:
                lo = lines[tail]["t"]
                ws = [weight(lines[k]) for k in range(tail, len(lines))]
                tot, acc = sum(ws), 0.0
                for k in range(tail + 1, len(lines)):
                    acc += ws[k - tail - 1]
                    lines[k]["t"] = lo + (total - lo) * acc / tot
            repaired = len(lines) - len(trusted)
            if repaired:
                print(f"repaired {repaired} anchors between {len(trusted)} trusted", flush=True)

    # Iterate only to recover from a bad seed. Re-chunking on what the last
    # pass measured is how Ar-Rahman's collapsed anchors get rescued — worst
    # drift 4 ayat after one pass, 0 after five. It is also how a Taraweeh
    # recording gets ruined: that audio contains Al-Fatihah and the dhikr of
    # rukuh and sujood, none of which is in the surah's text, so every pass
    # slides the alignment a little further across the padding. Measured on
    # the six-rakah recording, five passes drifted every single probe by two
    # or three ayat where one pass had them exact.
    #
    # So: passes are a rescue, not a refinement. A healthy seed gets one.
    if not collapsed:
        passes = 1

    # A padded recording gets shorter chunks. Every chunk that spans a rakah
    # break contains a whole Al-Fatihah and the dhikr of rukuh and sujood,
    # none of which is in this surah's text, and CTC must still lay its text
    # across all of it — so the fewer ayat riding on one such window, the less
    # there is to slide. Measured on the six-rakah recording: at 30s chunks
    # eight of nine probes were exact and ayah 42 was seven ayat out.
    chunk_seconds = CHUNK_SECONDS if dense else CHUNK_SECONDS / 2

    print(f"{len(lines)} lines, {total/60:.1f} min, {passes} pass(es), "
          f"seed={'text proportion' if collapsed else 'whisper anchors'} "
          f"({degenerate} degenerate)", flush=True)

    results, ends = {}, {}
    line_placed, line_ended = {}, {}
    for p in range(passes):
        chunks, cur = [], []
        for i, ln in enumerate(lines):
            if cur and ln["t"] - lines[cur[0]]["t"] > chunk_seconds:
                chunks.append(cur)
                cur = []
            cur.append(i)
        if cur:
            chunks.append(cur)

        # A chunk is bounded by the *next* chunk's first line, so the last one
        # runs to the end of the file — and where the anchors have collapsed
        # near the tail, several lines land in one chunk whose window is then
        # enormous. On the six-rakah recording that put ayah 42 seven ayat
        # late, spread across a couple of hundred seconds that end in another
        # Al-Fatihah. Splitting any group whose own span is too wide keeps a
        # window honest even when the anchors inside it are not.
        capped = []
        for group in chunks:
            span = lines[group[-1]]["t"] - lines[group[0]]["t"]
            if len(group) > 2 and span > MAX_CHUNK_SECONDS:
                parts = max(2, int(span / chunk_seconds) + 1)
                size = max(1, len(group) // parts)
                for k in range(0, len(group), size):
                    capped.append(group[k:k + size])
            else:
                capped.append(group)
        chunks = [g for g in capped if g]

        placed, ended, foreseen = {}, {}, {}
        for ci, group in enumerate(chunks):
            start = max(0.0, lines[group[0]]["t"] - PAD)
            # Not too late, though. A late seed less the padding left the audio
            # between the last line's end and there to no chunk at all, so
            # whatever was recited in it could only be squeezed in after:
            # Maher Al Meaqli's Ar-Rahman 22 was seeded 98.5s against a real
            # start near 89, and with 21 placed right, 22 and 23 were still
            # laid over a second and a half each. The previous chunk has
            # already placed this line, as its lookahead (below) — with the
            # line before it in the path, so that placement is anchored where
            # the seed is a guess. Opening from the previous line's *end*
            # instead was tried and was worse: that end is the last character
            # emitted, a held note runs on past it, and the first characters
            # of the next line latched on there (Ibrahim Idris's An-Nisa 158,
            # six seconds early; Youssef Gebril's repeated Al-Alaq 1, eleven).
            if group[0] in foreseen:
                start = max(0.0, min(start, foreseen[group[0]] - PAD))
            # Never back into audio the previous chunk has already given to
            # its own last line. The padding exists to forgive a late seed,
            # but it also hands this chunk the tail of the ayah before it, and
            # Arabic repeats itself at the scale of two or three characters:
            # on Mishary Alafasy's Al-Fatihah the chunk for ayah 4 opened on
            # the end of ayah 3, and the "مَٰ" of "مَٰلِكِ" was matched to the
            # "مَٰ" inside "ٱلرَّحْمَٰنِ" four seconds before ayah 4 begins —
            # so tapping ayah 4 played ayah 3. Only the first characters
            # moved; the rest of the line was placed correctly, which is why
            # nothing else noticed.
            prev = chunks[ci - 1][-1] if ci else None
            if prev is not None and prev in ended and ended[prev] > start:
                start = ended[prev]
            # The next chunk's first lines ride along, aligned and not reported.
            #
            # Without it a chunk's last line had nothing after it but the star,
            # so where its words recur a few seconds on, both copies cost the
            # same and the path could take the later one. Ar-Rahman's refrain
            # does exactly that: on Maher Al Meaqli's recording ayah 21 was laid
            # over ayah 23 — the same words, two ayat on — the star took 21 and
            # 22, and the next chunk, which may not reach behind the last one's
            # end, crushed 22 and 23 into a second each, so a tap on 22 played
            # 24. With the next lines in the path, the line has to end before
            # something that is really there, and only its own copy does.
            #
            # A second line when the first is itself a refrain: on the same
            # recording the chunk ending at 66 carried only 67, "فبأي آلاء ربكما
            # تكذبان", which is said again at 69, so the lookahead slid to the
            # later copy, the chunk from 67 opened there, and 67 and 68 were
            # squeezed into a second each. Carrying 68 as well pins 67 to its
            # own copy (363.0s, 368.0s, both on the word). Always carrying two
            # did that too but moved Gebril's Al-Alaq 1, after the Basmala and
            # again where he goes back to it, four and fourteen seconds early.
            look = []
            if ci + 1 < len(chunks):
                first = chunks[ci + 1][0]
                j = first
                while j < len(lines) and len(look) < LOOKAHEAD_LINES and (
                        not look or any(lines[k]["text"] == lines[look[-1]]["text"]
                                        for k in range(look[-1] + 1, min(len(lines), look[-1] + 1 + REFRAIN_SPAN)))):
                    look.append(j)
                    j += 1
            if look:
                after = look[-1] + 1
                nxt = lines[after]["t"] if after < len(lines) else total
            else:
                nxt = lines[chunks[ci + 1][0]]["t"] if ci + 1 < len(chunks) else total
            end = min(total, nxt + PAD)
            if ci + 1 >= len(chunks) and end - start > WHOLE_WINDOW_MAX_SECONDS:
                end = min(end, max(start + 1.0, lines[group[-1]]["t"] + LAST_CHUNK_TAIL_SECONDS))
            seg = wave[int(start * SR):int(end * SR)]
            if seg.numel() < SR // 2:
                continue

            with torch.inference_mode():
                logits = window_logits(model, seg)
            logp = torch.log_softmax(logits, dim=-1)
            # One more column, the same value at every frame: see STAR_LOGP.
            star = logp.shape[-1]
            logp = torch.cat(
                [logp, torch.full((1, logp.shape[1], 1), STAR_LOGP)], dim=-1)

            # star, line, star, line, ... star. It replaces the word delimiter
            # that used to join two lines, which it can stand in for, and it
            # takes the padding at both ends of the window, which nothing did.
            ids, line_at, line_end = [star], [], {}
            for i in group:
                own = to_ids(lines[i]["text"])
                if not own:
                    continue
                line_at.append((i, len(ids)))
                ids.extend(own)
                line_end[i] = len(ids) - 1
                ids.append(star)
            if not line_at:
                continue
            look_ti = None
            for k, j in enumerate(look):
                own = to_ids(lines[j]["text"])
                if not own:
                    continue
                if k == 0:
                    look_ti = len(ids)
                ids.extend(own)
                ids.append(star)
            try:
                aligned, _ = torchaudio.functional.forced_align(
                    logp, torch.tensor([ids], dtype=torch.int32), blank=blank)
            except Exception as e:
                print(f"  pass {p+1} chunk {ci}: {str(e)[:80]}", flush=True)
                continue

            spans = torchaudio.functional.merge_tokens(
                aligned[0], torch.zeros(aligned.shape[1]))
            if len(spans) != len(ids):
                continue

            # CTC's path spells the target exactly, so spans index 1:1 with it.
            # Searching for a span whose token *value* matched was the first
            # version and drifted badly: Arabic characters recur constantly, so
            # it locked on to whichever occurrence came first rather than this
            # one. That alone took Ash-Shu'ara from 2/8 exact to 7/8.
            ratio = seg.numel() / aligned.shape[1] / SR
            if look_ti is not None:
                foreseen[look[0]] = start + spans[look_ti].start * ratio
            for i, ti in line_at:
                placed[i] = start + spans[ti].start * ratio
                # Where the line's last character stops being emitted.
                #
                # This is the last *character*, not the last *sound*: CTC is
                # peaky, and a note held for three seconds is a character
                # emitted once and then blanks. lib/ayah-align.ts carries it on
                # to the pause that follows, which is where the note ends.
                ended[i] = start + spans[line_end[i]].end * ratio

        if not placed:
            break
        for i, t in placed.items():
            lines[i]["t"] = t
        results = {str(lines[i]["ayah"]): round(t, 3) for i, t in placed.items()}
        ends = {str(lines[i]["ayah"]): round(t, 3) for i, t in ended.items()}
        line_placed = {i: round(t, 3) for i, t in placed.items()}
        line_ended = {i: round(t, 3) for i, t in ended.items()}

    # Monotonic by ayah order. A view that scrolls with the recitation cannot
    # follow a timeline that goes backwards.
    order = sorted(results, key=lambda k: int(k))
    for a, b in zip(order, order[1:]):
        if results[b] < results[a]:
            results[b] = results[a]

    # An end is only worth reporting where it sits inside its own line: after
    # the start it belongs to and not past the start of the line after. The
    # monotonic repair above can move a start past an end measured before it.
    for a, b in zip(order, order[1:] + [None]):
        e = ends.get(a)
        if e is None:
            continue
        if e < results[a]:
            del ends[a]
        elif b is not None and e > results[b]:
            # Two chunks measure the boundary between them from different
            # windows, so the last line of one can end a fraction past where
            # the next one starts. That much is two windows disagreeing about
            # one boundary; more is not.
            if e - results[b] <= 1.0:
                ends[a] = results[b]
            else:
                del ends[a]

    # The same, by line, in the order the lines were given. Keyed by ayah, two
    # recitations of one ayah (a reciter going back over ayat 1-5) are one key
    # and the later overwrites the earlier, so lib/ayah-align.ts's passes need
    # this. `lines` here are the spec's own lines minus any whose ayah the
    # corpus lacks, so index through `spec_index` to report against the spec.
    n_spec = len(spec.get("ayat", []))
    line_starts = [None] * n_spec
    line_ends = [None] * n_spec
    prev = None
    for i in sorted(line_placed):
        t = line_placed[i]
        # Monotonic by line, for the same reason as by ayah above.
        if prev is not None and t < prev:
            t = prev
        prev = t
        line_starts[lines[i]["spec_index"]] = t
        e = line_ended.get(i)
        if e is not None and e >= t:
            line_ends[lines[i]["spec_index"]] = e
    for k in range(n_spec):
        # An end past the next line's start, by more than two windows can
        # disagree about one boundary, is not this line's (see above).
        if line_ends[k] is None:
            continue
        nxt = next((line_starts[j] for j in range(k + 1, n_spec) if line_starts[j] is not None), None)
        if nxt is not None and line_ends[k] > nxt:
            line_ends[k] = nxt if line_ends[k] - nxt <= 1.0 else None

    json.dump({"starts": results, "ends": ends,
               "lineStarts": line_starts, "lineEnds": line_ends},
              open(out_path, "w"))
    print(f"aligned {len(results)} of {len(lines)}", flush=True)


main()
