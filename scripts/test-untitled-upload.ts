/**
 * Covers an upload sent with no title — the recitation naming itself.
 *
 *   pnpm test:untitled-upload <audio-file> <surah-number>
 *
 * It runs the real `runUploadPipeline` against real audio and checks the row
 * it creates, because the thing worth checking is not that the fallback
 * *expression* picks the right branch — it is that detection, handed a whole
 * recitation and nothing else, names it correctly. Nothing short of the real
 * pipeline over real audio answers that.
 *
 * Four runs, and each one is there because it can fail differently:
 *
 *   A  untitled, trim off  — the new path alone. One transcription.
 *   B  untitled, trim on   — the talk trim and the label now share a single
 *                            transcript. If that cache ever breaks, B pays
 *                            for a second whole-file transcription, so the
 *                            check is a *time* against A: the bug is silent
 *                            in the output and only visible in the clock.
 *   C  titled, trim off    — the path that existed before, which must not
 *                            have learned to transcribe. Also timed: that is
 *                            what "it costs nothing when you do type a
 *                            title" means.
 *   D  untitled, not listened to — the one case where nothing can name the
 *                            recording. It must land as a placeholder with
 *                            no surah invented, and it must actually reach
 *                            Needs tagging.
 *
 * **It writes to the database**, so it follows the rule in CLAUDE.md: a
 * throwaway reciter nothing else shares, every row and object deleted
 * afterwards, and the audio directory counted before and after so a leak is
 * reported rather than left to be found later.
 */
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../lib/prisma";
import { getTracksNeedingReview } from "../lib/queries";
import { deleteObject, storageKeyFor } from "../lib/storage";
import { SURAH_NAMES } from "../lib/surahs";
import { runUploadPipeline, type UploadBody } from "../lib/upload-pipeline";
import type { Track } from "../app/generated/prisma/client";

/** Shares nothing with the library, and is deleted at the end regardless. */
const RECITER = "Throwaway example.test";
/** Where the local driver keeps objects, for the leak count. */
const AUDIO_DIR = "storage/audio";

const [source, surahArg] = process.argv.slice(2);
if (!source || !surahArg) {
  console.error("usage: pnpm test:untitled-upload <audio-file> <surah-number>");
  process.exit(2);
}
const expectedSurah = Number(surahArg);
if (!Number.isInteger(expectedSurah) || expectedSurah < 1 || expectedSurah > 114) {
  console.error(`"${surahArg}" is not a surah number.`);
  process.exit(2);
}

let fail = 0;
const check = (label: string, pass: boolean, detail: string) => {
  if (!pass) fail++;
  console.log(`${pass ? "ok  " : "FAIL"}  ${label.padEnd(46)} ${detail}`);
};

const created: string[] = [];
/**
 * The audio directory as it was before any of this ran, captured once.
 *
 * The leak check compares against it, so it has to be read before the first
 * upload — reading it again in the failure path would be comparing the mess
 * against itself.
 */
let audioBefore: string[] = [];
let cleaned = false;

async function run(
  name: string,
  body: Partial<UploadBody>,
): Promise<{ track: Track; seconds: number }> {
  const buffer = await fs.readFile(source);
  const started = Date.now();
  const result = await runUploadPipeline(buffer, {
    ext: path.extname(source).toLowerCase(),
    reciterName: RECITER,
    ...body,
  } as UploadBody);
  const seconds = Number(((Date.now() - started) / 1000).toFixed(1));

  if ("error" in result) {
    // A refusal here is a real answer about the audio, not a test bug, so it
    // is reported as what it is rather than thrown.
    console.log(`\n### ${name}  [${seconds}s]\n  REFUSED (${result.status}): ${result.error}`);
    fail++;
    throw new Error(result.error);
  }

  created.push(result.track.id);
  const t = result.track;
  console.log(
    `\n### ${name}  [${seconds}s]\n` +
      `  title        ${JSON.stringify(t.title)}\n` +
      `  surah        ${t.surahNumber ?? "null"} ${t.surahName ?? ""} ` +
      `${t.ayahStart ?? "-"}-${t.ayahEnd ?? "-"}\n` +
      `  method       ${t.detectionMethod ?? "null"} @ ${t.detectionConfidence ?? "null"}\n` +
      `  needsReview  ${t.needsReview}`,
  );
  return { track: t, seconds };
}

async function cleanUp() {
  // Called from the happy path and again from `finally`; the second call is
  // the one that matters when a run throws, and must not re-report.
  if (cleaned) return;
  cleaned = true;

  console.log("\n=== cleanup ===");
  for (const id of created) {
    const track = await prisma.track.findUnique({ where: { id } });
    if (!track) continue;
    for (const url of [track.audioUrl, track.originalAudioUrl]) {
      const key = storageKeyFor(url);
      if (key) await deleteObject(key);
    }
    await prisma.track.delete({ where: { id } });
  }
  const reciters = await prisma.reciter.deleteMany({ where: { name: RECITER } });

  const after = (await fs.readdir(AUDIO_DIR).catch(() => audioBefore)).sort();
  const leaked = after.filter((f) => !audioBefore.includes(f));
  const rowsLeft = await prisma.track.count({ where: { id: { in: created } } });

  console.log(`deleted ${created.length} tracks, ${reciters.count} reciter`);
  check(
    "nothing left on disk",
    leaked.length === 0,
    leaked.length
      ? `LEAKED ${leaked.join(", ")}`
      : `${audioBefore.length} files before and after`,
  );
  check("nothing left in the database", rowsLeft === 0, `${rowsLeft} rows`);
}

async function main() {
  audioBefore = (await fs.readdir(AUDIO_DIR).catch(() => [])).sort();
  const expectedName = SURAH_NAMES[expectedSurah - 1];
  console.log(`${source}\n  expected: ${expectedSurah} ${expectedName}`);

  const a = await run("A  untitled, trim off", { trimSilence: false });
  const b = await run("B  untitled, trim on", { trimSilence: true });
  const c = await run("C  titled, trim off", {
    title: "Typed By Hand",
    surahNumber: expectedSurah,
    surahName: expectedName,
    trimSilence: false,
  });
  const d = await run("D  untitled, nothing listened to", {
    analyzeAudio: false,
    trimSilence: false,
  });

  console.log("\n=== what this shows ===");
  check("A named itself", a.track.surahNumber === expectedSurah,
    `${a.track.surahNumber} ${a.track.title}`);
  check("A titled itself after the surah", a.track.title === expectedName, a.track.title);
  check("A recorded where the label came from", a.track.detectionMethod === "audio",
    `${a.track.detectionMethod} @ ${a.track.detectionConfidence}`);
  check("B agrees with A", b.track.surahNumber === a.track.surahNumber,
    `${b.track.surahNumber} ${b.track.title}`);
  // The cache is invisible in the output and only shows in the clock: a second
  // transcription would roughly double A's time, so anything under 1.8x is the
  // shared transcript doing its job.
  check("B transcribed once, not twice", b.seconds < a.seconds * 1.8,
    `B ${b.seconds}s vs A ${a.seconds}s (twice would be ~${(a.seconds * 2).toFixed(1)}s)`);
  check("C left exactly as it was typed",
    c.track.title === "Typed By Hand" && c.track.detectionMethod === null && !c.track.needsReview,
    `${c.track.title} method=${c.track.detectionMethod} review=${c.track.needsReview}`);
  check("C never listened to the recording", c.seconds < a.seconds / 2,
    `C ${c.seconds}s vs A ${a.seconds}s`);
  check("D invented nothing", d.track.surahNumber === null && d.track.surahName === null,
    `surah=${d.track.surahNumber} name=${d.track.surahName}`);
  check("D says so in its title", d.track.title === "Untitled recitation", d.track.title);

  const queue = await getTracksNeedingReview(500);
  check("D reaches Needs tagging", queue.some((q) => q.id === d.track.id),
    `queue holds ${queue.length}`);

  await cleanUp();
}

main()
  .catch((err) => {
    fail++;
    console.error(`\nrun failed: ${(err as Error).message}`);
  })
  // Runs whether the checks passed, failed or threw: a half-finished run must
  // not leave a throwaway reciter and three test tracks in the library.
  .finally(async () => {
    await cleanUp().catch((err) =>
      console.error(`cleanup failed: ${(err as Error).message}`),
    );
    await prisma.$disconnect();
    console.log(fail === 0 ? "\nAll checks passed." : `\n${fail} check(s) failed.`);
    process.exit(fail === 0 ? 0 : 1);
  });
