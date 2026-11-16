/**
 * Covers who has the last word on a label in `runDetectionChain`: the
 * caption, the audio, or the person.
 *
 * Every case here is a real import that went wrong, or the mirror of one. A
 * caption is a guess and the audio is a measurement, so the audio overrules a
 * *parsed* title — its surah (a reciter called Abdul Rahman filed as
 * Ar-Rahman) and its range (a caption quoting Ad-Duha 3 over a recitation of
 * all eleven ayat). What somebody typed is never overruled by anything.
 *
 * Transcripts are built from the corpus, so this tests the rules and not
 * whisper; `pnpm test:detect-clips` is where the audio is.
 */
import { runDetectionChain } from "@/lib/detect-chain";
import type { TranscriptSegment } from "@/lib/detect-audio";
import { loadBySurah } from "@/lib/quran-corpus";

const said = (surah: number, from: number, to: number): TranscriptSegment[] => [
  {
    startSeconds: 0,
    endSeconds: 60,
    text: loadBySurah()
      .get(surah)!
      .filter((a) => a.ayah >= from && a.ayah <= to)
      .map((a) => a.words.join(" "))
      .join(" "),
  },
];

let failures = 0;
async function check(
  name: string,
  input: Parameters<typeof runDetectionChain>[0],
  want: { surah: number | null; start: number | null; end: number | null; review: boolean },
) {
  const got = await runDetectionChain({ allowOcr: false, ...input });
  const ok =
    got.surahNumber === want.surah &&
    got.ayahStart === want.start &&
    got.ayahEnd === want.end &&
    got.needsReview === want.review;
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"}  ${name}` +
      (ok
        ? ""
        : `\n        got ${got.surahNumber} ${got.ayahStart}-${got.ayahEnd} review=${got.needsReview} (${got.note})` +
          `\n        want ${want.surah} ${want.start}-${want.end} review=${want.review}`),
  );
}

async function main() {
  // The caption quotes one ayah; the recitation is the whole surah.
  await check(
    "a caption's quoted ayah gives way to the whole surah heard",
    { providedSurahNumber: 93, providedAyahStart: 3, providedAyahEnd: 3, providedMethod: "title", transcript: said(93, 1, 11) },
    { surah: 93, start: null, end: null, review: false },
  );
  await check(
    "a caption's range gives way to the range heard",
    { providedSurahNumber: 2, providedAyahStart: 255, providedAyahEnd: 255, providedMethod: "title", transcript: said(2, 255, 257) },
    { surah: 2, start: 255, end: 257, review: false },
  );
  await check(
    "a caption that has it right is left alone",
    { providedSurahNumber: 78, providedAyahStart: 1, providedAyahEnd: 20, providedMethod: "title", transcript: said(78, 1, 20) },
    { surah: 78, start: 1, end: 20, review: false },
  );

  // "Sheikh Abdul Rahman Al-Sudais" over Aal-E-Imran 75-80.
  await check(
    "a caption's surah gives way to a different surah heard",
    { providedSurahNumber: 55, providedMethod: "title", transcript: said(3, 75, 80) },
    { surah: 3, start: 75, end: 80, review: false },
  );

  // The same disagreements, where a person chose.
  await check(
    "a surah somebody picked is not overruled by the audio",
    { providedSurahNumber: 55, providedMethod: "manual", transcript: said(3, 75, 80) },
    { surah: 55, start: null, end: null, review: false },
  );
  await check(
    "a range somebody typed is not overruled by the audio",
    { providedSurahNumber: 93, providedAyahStart: 3, providedAyahEnd: 3, providedMethod: "manual", transcript: said(93, 1, 11) },
    { surah: 93, start: 3, end: 3, review: false },
  );

  // Nothing to listen to: the caption is all there is.
  await check(
    "with no audio a caption's label stands",
    { providedSurahNumber: 93, providedAyahStart: 3, providedAyahEnd: 3, providedMethod: "title" },
    { surah: 93, start: 3, end: 3, review: false },
  );

  // "Salatul Fajr Athan": a surah from the caption, and nothing in the audio
  // that is Qur'an at all.
  await check(
    "a caption's surah the audio cannot support is held",
    {
      providedSurahNumber: 89,
      providedMethod: "title",
      transcript: [{ startSeconds: 0, endSeconds: 60, text: "الله اكبر الله اكبر اشهد ان لا اله الا الله حي على الصلاة حي على الفلاح" }],
    },
    { surah: 89, start: null, end: null, review: true },
  );

  // Nothing provided at all: the audio names it.
  await check(
    "with no caption the audio names it",
    { transcript: said(50, 32, 35) },
    { surah: 50, start: 32, end: 35, review: false },
  );

  console.log(failures === 0 ? "\nAll pass." : `\n${failures} failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
