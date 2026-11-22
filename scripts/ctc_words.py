"""
Every word of a recitation with the time it was said, measured.

    python scripts/ctc_words.py <audio> <out.json>

Whisper says what was recited and is asked nothing else here. Its times are a
by-product of decoding and sit anywhere up to a window from the truth: on the
six-rakah Al-Baqarah recording it put the start of one Al-Fatihah 5.7s inside
the surah before it, and the ends of four others 10 to 22s early. A cut made
on those takes the last words of an ayah in one place and leaves most of a
Fatihah in at another.

This is the other kind of model. A CTC network scores every 20ms frame against
the characters, so decoding it greedily gives each word the frames it actually
occupied — a start and an end, not an estimate. The same network
lib/forced-align.ts uses, for the same reason; the difference is that forced
alignment is told the text and this is not, because what the recording holds
between its ayat (a Fatihah, an aameen, a word of dhikr) is exactly what the
caller is trying to find out.

Thirty-second windows, decoded independently: wav2vec2 has no memory across
them, and a word cut by a window edge comes back as two fragments, which the
matcher treats as the noise they are.

Writes [{"text", "start", "end"}], seconds from the start of the file.

    python scripts/ctc_words.py --batch <jobs.json>

does the same for many files with the model loaded once: jobs.json is
[{"audio", "out"}]. Loading is most of a short clip's cost, and checking a
recording's breaks (lib/break-check.ts) measures a clip per break.
"""
import json, subprocess, sys
import numpy as np
import torch
from transformers import AutoModelForCTC, AutoProcessor

MODEL = "rabah2026/wav2vec2-large-xlsr-53-arabic-quran-v_final"
SR = 16000
WINDOW_SECONDS = 30


def load(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ar", str(SR), "-ac", "1", "-f", "s16le", "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def main():
    if sys.argv[1] == "--batch":
        jobs = json.load(open(sys.argv[2]))
    else:
        jobs = [{"audio": sys.argv[1], "out": sys.argv[2]}]
    processor = AutoProcessor.from_pretrained(MODEL)
    model = AutoModelForCTC.from_pretrained(MODEL).eval()
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    model.to(device)
    for job in jobs:
        measure(processor, model, device, job["audio"], job["out"])


def measure(processor, model, device, audio_path, out_path):
    audio = load(audio_path)
    step = WINDOW_SECONDS * SR
    words = []
    for offset in range(0, len(audio), step):
        window = audio[offset:offset + step]
        if len(window) < SR // 2:
            continue
        inputs = processor(window, sampling_rate=SR, return_tensors="pt").input_values.to(device)
        with torch.no_grad():
            logits = model(inputs).logits[0]
        decoded = processor.decode(logits.argmax(-1).cpu(), output_word_offsets=True)
        per_frame = (len(window) / SR) / logits.shape[0]
        for w in decoded.word_offsets:
            words.append({
                "text": w["word"],
                "start": round(offset / SR + w["start_offset"] * per_frame, 2),
                "end": round(offset / SR + w["end_offset"] * per_frame, 2),
            })

    json.dump(words, open(out_path, "w"), ensure_ascii=False)


if __name__ == "__main__":
    main()
