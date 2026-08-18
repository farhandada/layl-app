/**
 * Covers `detectFromTranscript` — reading the ayah range off a transcript that
 * was produced for something else, instead of transcribing the audio again.
 *
 * The case that matters is a *complete* recording with a damaged middle, since
 * that is what a real one is. `detectAyahRange` answers with the longest
 * unbroken run and so stops at the damage; `ayahSpan` reads through it. Both
 * are asserted here, because the point of the function is choosing between
 * them and a change that quietly swapped them back would otherwise pass.
 *
 * Built from the vendored corpus rather than from fixtures, so it exercises the
 * real matcher against real text without needing audio or whisper.
 */
import { detectAyahRange } from "@/lib/detect-ayah";
import { detectFromTranscript } from "@/lib/detect-audio";
import { loadBySurah } from "@/lib/quran-corpus";
import type { TranscriptSegment } from "@/lib/detect-audio";

/** A transcript of `surah` ayat `from`..`to`, one line each, with `damaged`
 *  ayah numbers replaced by plausible non-Qur'anic noise. */
function transcriptOf(
  surah: number,
  from: number,
  to: number,
  damaged: number[] = [],
): TranscriptSegment[] {
  const ayat = loadBySurah().get(surah)!;
  const out: TranscriptSegment[] = [];
  let t = 0;
  for (const ayah of ayat) {
    if (ayah.ayah < from || ayah.ayah > to) continue;
    const text = damaged.includes(ayah.ayah)
      ? "وهو يقول كلاما غير مفهوم هنا"
      : ayah.words.join(" ");
    out.push({ startSeconds: t, endSeconds: t + 5, text });
    t += 5;
  }
  return out;
}

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `\n        ${detail}` : ""}`);
};

// Al-Baqarah 1-53 with four stretches whisper lost — the shape of every real
// mujawwad transcript in this library.
const damaged = [9, 10, 25, 26, 27, 38, 39];
const segments = transcriptOf(2, 1, 53, damaged);
const detected = detectFromTranscript(segments);

check("names the surah", detected?.surahNumber === 2, `got ${detected?.surahNumber}`);
check(
  "reads through the damage to the real end",
  detected !== null && detected.ayahStart === 1 && detected.ayahEnd !== null && detected.ayahEnd >= 50,
  `got ${detected?.ayahStart}-${detected?.ayahEnd}`,
);
check("never reports truncated", detected?.truncated === false);

// The whole point: the matcher this replaced stops at the first damage.
const naive = detectAyahRange(segments.map((s) => s.text).join(" "));
// Wider, and containing it: the unbroken run is a real part of the recitation,
// it is just not all of it. Here the damage costs detectAyahRange the whole
// opening — it reports the recording as starting 27 ayat in.
check(
  "covers more of the recitation than detectAyahRange, and contains it",
  naive !== null &&
    detected !== null &&
    detected.ayahStart! <= naive.ayahStart &&
    detected.ayahEnd! >= naive.ayahEnd &&
    detected.ayahEnd! - detected.ayahStart! > naive.ayahEnd - naive.ayahStart,
  `ayahSpan ${detected?.ayahStart}-${detected?.ayahEnd} vs detectAyahRange ${naive?.ayahStart}-${naive?.ayahEnd}`,
);

// A complete surah is described by a blank range everywhere else in the app.
const whole = detectFromTranscript(transcriptOf(109, 1, 6));
check(
  "a surah recited entire comes back blank, not 1-to-last",
  whole !== null && whole.ayahStart === null && whole.ayahEnd === null,
  `got ${whole?.ayahStart}-${whole?.ayahEnd}`,
);

check("empty transcript is null", detectFromTranscript([]) === null);
check(
  "noise matching nothing is null",
  detectFromTranscript([{ startSeconds: 0, endSeconds: 5, text: "hello there everyone" }]) === null,
);

console.log(failures === 0 ? "\nOK" : `\n${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
