/**
 * Measures whether a forced alignment has drifted, by asking the audio.
 *
 * The onset probe in test:ayah-align answers "does this ayah begin exactly
 * here", which is the right question when the alignment is roughly right and
 * the argument is about a second either way. It is the wrong question when an
 * alignment has slipped a few ayat, because a window that opens on entirely
 * the wrong ayah simply reports "not found" — indistinguishable from a clip
 * whisper couldn't read.
 *
 * So this asks a coarser and more robust question: cut audio at each reported
 * time and identify *which* ayah is being recited there. A drift of two ayat
 * is then two, not a mystery.
 *
 * Refrain ayat are excluded from scoring, not because they don't matter but
 * because they cannot answer: Ar-Rahman's refrain is verbatim at 31 ayat, so a
 * clip of one is a clip of all of them. They are what makes the surah hard and
 * they are also unable to testify about it — the 47 ayat that *are* distinctive
 * are what catches the drift the refrains cause.
 *
 *   pnpm test:forced-align <audio> <surah> <timings.json> [samples]
 */
import "dotenv/config";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { arabicWords, wordsMatch } from "@/lib/arabic";
import { loadBySurah } from "@/lib/quran-corpus";

const exec = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const BIN = process.env.WHISPER_BIN || "whisper-cli";
const MODEL = process.env.WHISPER_MODEL!;

/** Long enough to carry a whole short ayah plus context. */
const CLIP_SECONDS = 8;
/** A run shorter than this is coincidence between any two Qur'anic passages. */
const MIN_RUN = 3;
/**
 * Ayat of drift tolerated. One, because a clip that opens a beat early carries
 * the tail of the ayah before it and can legitimately read as that one.
 */
const TOLERANCE = 1;

async function transcribeAt(audio: string, at: number): Promise<string[]> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fa-test-"));
  const wav = path.join(dir, "a.wav");
  try {
    await exec(FFMPEG, ["-y", "-loglevel", "error", "-ss", String(at), "-i", audio,
      "-t", String(CLIP_SECONDS), "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav],
      { timeout: 120_000 });
    const { stdout } = await exec(BIN,
      ["-m", MODEL, "-f", wav, "-l", "ar", "--no-timestamps", "-np"],
      { timeout: 300_000, maxBuffer: 32 * 1024 * 1024 });
    return arabicWords(stdout);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Ayat whose text is verbatim identical to some other ayah of the surah. */
function refrains(surah: number): Set<number> {
  const ayat = loadBySurah().get(surah) ?? [];
  const seen = new Map<string, number[]>();
  for (const a of ayat) {
    const key = a.words.join(" ");
    const list = seen.get(key);
    if (list) list.push(a.ayah);
    else seen.set(key, [a.ayah]);
  }
  const out = new Set<number>();
  for (const list of seen.values()) {
    if (list.length > 1) for (const n of list) out.add(n);
  }
  return out;
}

/** Which ayah of the surah this text quotes at greatest length. */
function readsAs(words: string[], surah: number): number | null {
  const ayat = loadBySurah().get(surah) ?? [];
  let best = 0;
  let which: number | null = null;
  for (const a of ayat) {
    for (let i = 0; i < a.words.length; i++) {
      for (let t = 0; t < words.length; t++) {
        if (!wordsMatch(a.words[i], words[t])) continue;
        let run = 1;
        while (i + run < a.words.length && t + run < words.length &&
               wordsMatch(a.words[i + run], words[t + run])) run++;
        if (run > best) { best = run; which = a.ayah; }
      }
    }
  }
  return best >= MIN_RUN ? which : null;
}

async function main() {
  const [audio, surahArg, timingsPath, nArg] = process.argv.slice(2);
  if (!audio || !surahArg || !timingsPath) {
    console.error("usage: pnpm test:forced-align <audio> <surah> <timings.json> [samples]");
    process.exit(2);
  }
  const surah = Number(surahArg);
  const samples = Number(nArg || 12);
  // The aligner writes {starts, ends} since ends were measured; a bare map of
  // starts is what it wrote before and is still accepted.
  const parsed = JSON.parse(await fs.readFile(timingsPath, "utf8"));
  const times: Record<string, number> = parsed.starts ?? parsed;

  const repeated = refrains(surah);
  const testable = Object.keys(times).map(Number).filter((n) => !repeated.has(n)).sort((a, b) => a - b);
  if (testable.length === 0) {
    console.error("no distinctive ayat to test against");
    process.exit(1);
  }

  const step = Math.max(1, Math.floor(testable.length / samples));
  const picks = testable.filter((_, i) => i % step === 0).slice(0, samples);

  console.log(`surah ${surah}: ${Object.keys(times).length} timed, ` +
    `${repeated.size} refrain ayat excluded, sampling ${picks.length} of ${testable.length}\n`);
  console.log("  ayah      at   reads as   drift");
  console.log("  ────  ──────  ─────────  ──────");

  let ok = 0, unreadable = 0;
  const drifts: number[] = [];

  for (const n of picks) {
    const heard = readsAs(await transcribeAt(audio, times[String(n)]), surah);
    // A clip whose best quotation is a refrain cannot say which ayah it is,
    // even when the ayah it *starts* on is distinctive — an eight-second clip
    // runs into the next ayah, and if that one is a refrain it wins the
    // longest-run contest and reports its first occurrence. Ash-Shu'ara 66
    // came back as "ayah 8, drifted 58" that way, from a clip that starts
    // exactly right.
    if (heard !== null && repeated.has(heard)) {
      unreadable++;
      console.log(`  ${String(n).padStart(4)}  ${times[String(n)].toFixed(1).padStart(6)}    refrain       —`);
      continue;
    }
    if (heard === null) {
      unreadable++;
      console.log(`  ${String(n).padStart(4)}  ${times[String(n)].toFixed(1).padStart(6)}          —       —`);
      continue;
    }
    const drift = heard - n;
    drifts.push(Math.abs(drift));
    const good = Math.abs(drift) <= TOLERANCE;
    if (good) ok++;
    console.log(`  ${String(n).padStart(4)}  ${times[String(n)].toFixed(1).padStart(6)}  ` +
      `${String(heard).padStart(9)}  ${(drift > 0 ? "+" : "") + drift}`.padStart(8) +
      (good ? "" : "   <- drifted"));
  }

  const scored = picks.length - unreadable;
  const worst = drifts.length ? Math.max(...drifts) : 0;
  console.log(`\n  on target: ${ok}/${scored}   worst drift: ${worst} ayat   unreadable: ${unreadable}`);

  // Two thirds, and no single ayah more than three out. A clip whisper can't
  // read is a fact about whisper; an alignment three ayat away is not.
  const failed = scored === 0 || ok < Math.ceil(scored * 0.66) || worst > 3;
  console.log(failed ? "\nFAIL" : "\nPASS");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
