/**
 * Covers detection end to end on recitation whose answer is known.
 *
 *   python3 scripts/build-detect-clips.py <dir>     # once
 *   pnpm test:detect-clips <dir>                    # the clean clips
 *   pnpm test:detect-clips <dir> phone              # the phone-quality copies
 *
 * `pnpm test:detect-passages` asks whether the matcher can place text that is
 * right; this asks the question that ships — audio in, label out, through the
 * real `transcribeArabic` and the model `WHISPER_MODEL` points at. It is the
 * thing to run before changing the model, the matcher, or the auto-apply bar,
 * and it is how the choice between them was made in the first place: over the
 * same 81 clips, three other models from 19MB to eight times this one's size
 * labelled no better, while changing the matcher took this model from 63
 * ranges right to 80.
 *
 * The three numbers that matter are printed apart because they fail apart.
 * "Right" is the range within an ayah at each end. "Applied and wrong" is the
 * one a person never gets to catch — a label over the bar that isn't true —
 * and is the number a wrong-label-is-worse-than-none app is run on. "Held" is
 * the cost of the bar: correct or not, somebody has to look.
 *
 * Transcripts are kept beside the clips, keyed by the model file's name, so a
 * change to the matcher re-scores in seconds and only a change of model pays
 * for whisper again. Measured, clean / phone: 80 / 79 right of 81 (75 / 68 to
 * the ayah), 1 / 1 applied and wrong, 1 / 3 held.
 */
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { detectAyahRange } from "@/lib/detect-ayah";
import { transcribeArabic } from "@/lib/detect-audio";
import { AUTO_APPLY_CONFIDENCE } from "@/lib/detect-chain";

type Clip = { id: string; surah: number; ayahStart: number; ayahEnd: number; seconds: number };

async function main() {
  const [dir, variant] = process.argv.slice(2);
  if (!dir || !existsSync(path.join(dir, "clips.json"))) {
    console.error("usage: pnpm test:detect-clips <dir> [phone]   (build <dir> with scripts/build-detect-clips.py)");
    process.exit(2);
  }
  const suffix = variant === "phone" ? ".phone" : "";
  const clips: Clip[] = JSON.parse(readFileSync(path.join(dir, "clips.json"), "utf8"));

  const model = path.basename(process.env.WHISPER_MODEL ?? "ggml-base.bin", ".bin");
  const cachePath = path.join(dir, `transcripts.${model}${suffix}.json`);
  const cache: Record<string, string> = existsSync(cachePath)
    ? JSON.parse(readFileSync(cachePath, "utf8"))
    : {};

  let right = 0;
  let exact = 0;
  let appliedWrong = 0;
  let held = 0;
  let wrongSurah = 0;

  for (const clip of clips) {
    if (!(clip.id in cache)) {
      cache[clip.id] = await transcribeArabic(path.join(dir, "clips", `${clip.id}${suffix}.wav`));
      writeFileSync(cachePath, JSON.stringify(cache));
    }
    const d = detectAyahRange(cache[clip.id]);
    const surahOk = d?.surahNumber === clip.surah;
    const near =
      surahOk &&
      Math.abs(d!.ayahStart - clip.ayahStart) <= 1 &&
      Math.abs(d!.ayahEnd - clip.ayahEnd) <= 1;
    const applied = !!d && d.confidence >= AUTO_APPLY_CONFIDENCE;

    if (near) right++;
    if (surahOk && d!.ayahStart === clip.ayahStart && d!.ayahEnd === clip.ayahEnd) exact++;
    if (d && !surahOk) wrongSurah++;
    if (!applied) held++;
    if (applied && !near) appliedWrong++;

    if (!near || !applied) {
      console.log(
        `${near ? "held " : applied ? "WRONG" : "miss "} ${clip.id.padEnd(22)} ${String(clip.seconds).padStart(5)}s  ` +
          `is ${clip.surah}:${clip.ayahStart}-${clip.ayahEnd}, read as ` +
          (d ? `${d.surahNumber}:${d.ayahStart}-${d.ayahEnd} at ${d.confidence}` : "nothing"),
      );
    }
  }

  console.log(
    `\n${model}${suffix}: ${right} of ${clips.length} right (${exact} to the ayah), ` +
      `${wrongSurah} wrong surah, ${appliedWrong} applied and wrong, ${held} held`,
  );

  // Where it stood when written, with a clip's slack either way.
  const ok = right >= clips.length - 4 && appliedWrong <= 2 && wrongSurah === 0;
  console.log(ok ? "OK" : "WORSE THAN MEASURED — see the header for the figures to beat");
  process.exit(ok ? 0 : 1);
}

main();
