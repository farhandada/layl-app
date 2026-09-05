/**
 * Proves lib/ayah-align.ts against real audio, rather than asserting it.
 *
 * The alignment's own confidence means nothing here — it is a measure of how
 * well the aligner agreed with itself. The only question that matters is
 * whether the time it puts on an ayah is the moment that ayah is actually
 * recited, and the only way to answer it is to go and listen at that offset.
 *
 * So: pick ayat spread across the recording, cut ten seconds of audio starting
 * where the aligner says each one begins, transcribe that slice on its own, and
 * ask the corpus which ayah it reads as. The error is reported in ayat.
 *
 * Every probe is paired with a **control** taken from a deliberately wrong
 * offset elsewhere in the same recording. Without it the test proves nothing:
 * a long surah recited in order means a probe landing anywhere near the right
 * region scores well by construction, and only the gap between probe and
 * control says the timing is doing real work.
 *
 *   pnpm test:ayah-align <audio file> <surah> [ayahStart] [ayahEnd]
 */
import "dotenv/config";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { alignAyat, MIN_ALIGNMENT_COVERAGE } from "../lib/ayah-align";
import { transcribeWithTimestamps, type TranscriptSegment } from "../lib/detect-audio";
import { arabicWords, wordsMatch } from "../lib/arabic";
import { loadBySurah } from "../lib/quran-corpus";
import { surahName } from "../lib/surahs";

const execFileAsync = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const WHISPER_BIN = process.env.WHISPER_BIN || "whisper-cli";
const WHISPER_MODEL =
  process.env.WHISPER_MODEL ||
  path.join(os.homedir(), ".cache", "whisper-models", "ggml-base.bin");

/** Seconds of audio each probe listens to. */
const PROBE_SECONDS = 10;

/**
 * Seconds listened to when measuring *onset* rather than identity.
 *
 * Short on purpose. The question here is not "which ayah is this" but "does
 * this ayah start where we said it starts", and a ten-second window spans two
 * or three ayat of an ordinary recitation, which hides a two-second error
 * completely.
 */
const ONSET_SECONDS = 6;
/** How many ayat to probe, spread evenly over those that matched. */
const PROBES = 8;
/**
 * How far off a probe may land before it counts as a miss.
 *
 * Not zero, and not because the aligner is allowed to be sloppy: a ten-second
 * slice of a slow recitation frequently spans two or three ayat, so the corpus
 * matcher reading the slice can legitimately name the one either side of the
 * one it starts on.
 */
const TOLERANCE_AYAT = 2;

/**
 * How many words into a slice the ayah's own opening appears.
 *
 * 0 means the recitation of that ayah begins exactly where the timeline says.
 * A positive number means the slice opens on something else — the tail of the
 * ayah before — so the stored time is early by that many words. Null means the
 * ayah's opening isn't in the slice at all, which is the late case: by the time
 * we started listening it had already been said.
 *
 * Words rather than seconds because a word is what the transcript actually
 * resolves, and in recitation it is roughly a second.
 */
function onsetOffset(sliceText: string, ayahWords: string[]): number | null {
  const heard = arabicWords(sliceText);
  if (heard.length === 0 || ayahWords.length === 0) return null;

  const need = Math.min(2, ayahWords.length);
  for (let t = 0; t + need <= heard.length; t++) {
    let ok = true;
    for (let k = 0; k < need; k++) {
      if (!wordsMatch(heard[t + k], ayahWords[k])) { ok = false; break; }
    }
    if (ok) return t;
  }
  return null;
}

async function cutAndTranscribe(audio: string, at: number, seconds = PROBE_SECONDS): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "align-probe-"));
  const wav = path.join(dir, "probe.wav");
  try {
    await execFileAsync(
      FFMPEG,
      // -ss before -i so ffmpeg seeks rather than decoding up to the offset.
      ["-y", "-loglevel", "error", "-ss", String(at), "-i", audio,
       "-t", String(seconds),
       "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav],
      { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
    );
    const { stdout } = await execFileAsync(
      WHISPER_BIN,
      ["-m", WHISPER_MODEL, "-f", wav, "-l", "ar", "--no-timestamps", "-np"],
      { timeout: 300_000, maxBuffer: 32 * 1024 * 1024 },
    );
    return stdout.trim();
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Which ayah of `surah` a slice reads as, by longest contiguous quotation.
 *
 * Deliberately **not** detectAyahRange, which was what this used first and
 * which measured the wrong thing. That function searches the whole corpus, so
 * a slice can come back named as another surah and be scored here as "the
 * corpus couldn't place it" — the exact confusion CLAUDE.md records for
 * "Sad 74". Measured: the probes at 565s and 723s were reported as misses that
 * way, and transcribing those ten seconds by hand showed the aligner had named
 * both correctly (66 and 92). The question this test actually asks is "given
 * that this recording is Ash-Shu'ara, which ayah is being recited here", so it
 * asks exactly that.
 *
 * Still independent of the thing under test: it uses no timing, no cursor and
 * no monotonicity — only how much of a single ayah the slice quotes verbatim.
 */
function ayahOf(text: string, surah: number): number[] {
  const words = arabicWords(text);
  const ayat = loadBySurah().get(surah);
  if (!ayat || words.length === 0) return [];

  let best = 0;
  const winners = new Map<number, number>();

  for (const ayah of ayat) {
    let run = 0;
    for (let a = 0; a < ayah.words.length; a++) {
      for (let t = 0; t < words.length; t++) {
        if (!wordsMatch(ayah.words[a], words[t])) continue;
        let here = 1;
        while (
          a + here < ayah.words.length &&
          t + here < words.length &&
          wordsMatch(ayah.words[a + here], words[t + here])
        ) {
          here++;
        }
        if (here > run) run = here;
      }
    }
    winners.set(ayah.ayah, run);
    if (run > best) best = run;
  }

  // Three words, as detect-ayah.ts uses: shorter runs are coincidence between
  // any two pieces of Qur'anic Arabic.
  if (best < 3) return [];
  return [...winners.entries()].filter(([, run]) => run === best).map(([a]) => a);
}

/**
 * Transcribing a long recording costs minutes, and tuning the aligner means
 * running this repeatedly over the same file. Cached on content, not path, so
 * re-encoding the audio invalidates it.
 */
async function transcript(audio: string): Promise<TranscriptSegment[] | null> {
  const stat = await fs.stat(audio);
  // The options are in the key because they change the transcript: the lead-in
  // skip moves every timestamp in the first window, which is the whole point of
  // it, and a cache that ignored them would test the old behaviour forever.
  const key = createHash("sha1")
    .update(`${path.resolve(audio)}:${stat.size}:${stat.mtimeMs}:formula`)
    .digest("hex")
    .slice(0, 16);
  const cache = path.join(os.tmpdir(), `quran-align-transcript-${key}.json`);

  try {
    return JSON.parse(await fs.readFile(cache, "utf8")) as TranscriptSegment[];
  } catch {
    // Not cached yet.
  }

  console.log("transcribing the whole recording (cached for later runs)…");
  const started = Date.now();
  // Exactly what lib/align-track.ts asks for, so this measures what ships.
  const segments = await transcribeWithTimestamps(audio, {
    fine: true,
    skipOpeningFormula: true,
  });
  if (!segments) return null;
  console.log(`  ${segments.length} lines in ${((Date.now() - started) / 1000).toFixed(0)}s\n`);

  await fs.writeFile(cache, JSON.stringify(segments), "utf8");
  return segments;
}

async function main() {
  const [audio, surahArg, startArg, endArg] = process.argv.slice(2);
  if (!audio || !surahArg) {
    console.error("usage: pnpm test:ayah-align <audio file> <surah> [ayahStart] [ayahEnd]");
    process.exit(2);
  }

  const surah = Number(surahArg);
  const ayahStart = startArg ? Number(startArg) : null;
  const ayahEnd = endArg ? Number(endArg) : null;

  const segments = await transcript(audio);
  if (!segments) {
    console.error("transcription failed — is whisper set up?");
    process.exit(1);
  }

  const aligned = alignAyat(segments, surah);
  if (!aligned) {
    console.error("alignment produced nothing");
    process.exit(1);
  }

  const matched = aligned.timings.filter((t) => t.confidence === 1);
  const duration = segments[segments.length - 1].endSeconds;

  console.log(`${surahName(surah)} ${aligned.firstAyah}-${aligned.lastAyah} — ` +
    `${aligned.timings.length} ayat timed, ${matched.length} matched outright`);
  if (ayahStart !== null || ayahEnd !== null) {
    console.log(`track claims ${ayahStart ?? "?"}-${ayahEnd ?? "?"}` +
      (ayahEnd !== null && ayahEnd !== aligned.lastAyah
        ? `  <- label disagrees with the audio` : ""));
  }
  console.log(`coverage ${aligned.coverage.toFixed(3)} ` +
    `(floor ${MIN_ALIGNMENT_COVERAGE})\n`);

  let failures = 0;

  // Monotonicity. A timeline that goes backwards would send the follow-along
  // view jumping up the page mid-recitation, and it is cheap to rule out.
  for (let i = 1; i < aligned.timings.length; i++) {
    const prev = aligned.timings[i - 1];
    const curr = aligned.timings[i];
    if (curr.startSeconds < prev.startSeconds) {
      console.log(`FAIL  ayah ${curr.ayah} starts before ayah ${prev.ayah}`);
      failures++;
    }
  }
  if (failures === 0) console.log("PASS  timeline is monotonic\n");

  // The probes.
  const step = Math.max(1, Math.floor(matched.length / PROBES));
  const probes = matched.filter((_, i) => i % step === 0).slice(0, PROBES);

  const corpus = loadBySurah().get(surah)!;

  console.log("   ayah      at    reads as   err   control   onset");
  console.log("  ─────  ──────  ──────────  ────  ────────  ──────");

  let hits = 0;
  let scored = 0;
  let ambiguous = 0;
  let controlHits = 0;
  let controlScored = 0;
  const onsets: (number | null)[] = [];

  const nearest = (candidates: number[], to: number) =>
    candidates.length === 0
      ? null
      : Math.min(...candidates.map((c) => Math.abs(c - to)));

  for (const timing of probes) {
    const heard = ayahOf(await cutAndTranscribe(audio, timing.startSeconds), surah);

    // Somewhere else entirely in the same recording, so the control is the
    // same reciter, same surah, same recording quality — only the offset is
    // wrong. Wrapped rather than clamped so a probe near the end still gets
    // a control far from it.
    const controlAt = (timing.startSeconds + duration / 2) % duration;
    const control = ayahOf(await cutAndTranscribe(audio, controlAt), surah);

    // A slice whose best quotation is a refrain reads identically at every
    // ayah that carries it — Ash-Shu'ara's "إن في ذلك لآية" sits verbatim at
    // eight of them — so this probe cannot say which one is being recited, in
    // either direction. Counting it as a hit would flatter the aligner and
    // counting it as a miss would slander it, so it is counted as neither and
    // reported on its own line. Position is exactly what the aligner has and
    // the probe hasn't.
    const isAmbiguous = heard.length > 1;
    const err = nearest(heard, timing.ayah);
    const ok = err !== null && err <= TOLERANCE_AYAT;

    if (isAmbiguous) {
      ambiguous++;
    } else {
      scored++;
      if (ok) hits++;
    }

    if (control.length === 1) {
      controlScored++;
      const controlErr = nearest(control, timing.ayah)!;
      if (controlErr <= TOLERANCE_AYAT) controlHits++;
    }

    // Does the ayah actually begin here? Measured on its own short slice.
    const own = corpus.find((a) => a.ayah === timing.ayah);
    const ownWords = own
      ? (timing.ayah === 1 ? own.words.slice(4) : own.words)
      : [];
    const offset = onsetOffset(
      await cutAndTranscribe(audio, timing.startSeconds, ONSET_SECONDS),
      ownWords,
    );
    onsets.push(offset);

    const reads = heard.length === 0
      ? "—"
      : isAmbiguous
        ? `${heard.slice(0, 3).join("/")}${heard.length > 3 ? "…" : ""}`
        : String(heard[0]);

    console.log(
      `  ${String(timing.ayah).padStart(5)}` +
      `  ${timing.startSeconds.toFixed(0).padStart(6)}` +
      `  ${reads.padStart(10)}` +
      `  ${(err === null ? "—" : String(err)).padStart(4)}` +
      `  ${(control.length === 1 ? String(control[0]) : "—").padStart(8)}` +
      `  ${(offset === null ? "late" : `+${offset}w`).padStart(6)}` +
      `  ${isAmbiguous ? "  <- refrain, can't be scored" : ok ? "" : "  <- miss"}`,
    );
  }

  console.log(`\n  probes on target: ${hits}/${scored}` +
    (ambiguous > 0 ? `  (${ambiguous} unscorable refrain${ambiguous > 1 ? "s" : ""})` : ""));
  console.log(`  controls on target: ${controlHits}/${controlScored}  (want ~0)`);

  // What a tap actually lands on. 0 means the ayah begins exactly there.
  const onTime = onsets.filter((o) => o === 0).length;
  const early = onsets.filter((o): o is number => o !== null && o > 0);
  const late = onsets.filter((o) => o === null).length;
  console.log(
    `  onset: ${onTime}/${onsets.length} exact, ` +
      `${early.length} early by ${early.length ? (early.reduce((a, b) => a + b, 0) / early.length).toFixed(1) : 0}w avg, ` +
      `${late} late`,
  );

  // Two thirds rather than all: a probe can miss because the *slice* was
  // unreadable — ten seconds of a held vowel transcribes to nothing the corpus
  // can place — which is a fact about whisper, not about the alignment.
  if (scored === 0 || hits < Math.ceil(scored * 0.66)) {
    console.log("\nFAIL  too many probes landed off their ayah");
    failures++;
  }
  if (controlHits > controlScored / 4) {
    console.log("\nFAIL  controls scored too well — the probes prove nothing");
    failures++;
  }
  if (aligned.coverage < MIN_ALIGNMENT_COVERAGE) {
    console.log("\nFAIL  coverage below the floor");
    failures++;
  }

  console.log(failures === 0 ? "\nall good" : `\n${failures} failure(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
