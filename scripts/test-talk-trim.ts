/**
 * Does planTalkTrim find the talk, and does it leave a clean recitation alone?
 *
 * Two cases, both real audio: the same recitation with talk concatenated onto
 * both ends at known offsets, and the untouched recitation as a control. The
 * control is the one that matters most — a trimmer that cuts something off a
 * recording with nothing to cut is worse than one that misses padding.
 *
 * The fixture is built rather than committed, since it is ~8MB of audio. Point
 * SOURCE_RECITATION at any single-surah recording and run with `--build`:
 *
 *   pnpm test:talk-trim --build
 *
 * The talk is macOS `say` in Arabic, which is cleaner than a real intro — no
 * music bed, no room noise, no clipping. Treat a threshold tuned only against
 * it as provisional; re-run against a real link before trusting the numbers.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { promisify } from "node:util";

const run_ = promisify(execFile);
const DIR = "/tmp/qtest";
const SOURCE_RECITATION =
  process.env.SOURCE_RECITATION ??
  "storage/audio/21331161-85a4-4197-901e-4a037b40c887.mp3";

const INTRO = "السلام عليكم ورحمة الله وبركاته. أهلا وسهلا بكم في هذه القناة المباركة. اليوم نستمع إلى تلاوة عطرة من كتاب الله عز وجل. قبل أن نبدأ أرجو منكم الاشتراك في القناة والضغط على زر الجرس ليصلكم كل جديد. كما نسألكم الدعاء لنا ولوالدينا وللمسلمين جميعا. وقد سجلنا هذه التلاوة في شهر رمضان المبارك من العام الماضي في أحد المساجد الكبيرة. نرجو أن تنال إعجابكم وأن تكون في ميزان حسناتنا جميعا. والآن نترككم مع التلاوة.";
const OUTRO = "وبهذا نكون قد وصلنا إلى نهاية هذه التلاوة المباركة. نشكركم على حسن استماعكم ومتابعتكم لنا. لا تنسوا مشاركة المقطع مع أصدقائكم وأحبابكم. ونلقاكم في تلاوة أخرى قريبا إن شاء الله تعالى. والسلام عليكم ورحمة الله وبركاته.";

/** Recitation kept, in seconds — enough to be a real recitation, short enough
 *  that a re-run costs seconds rather than minutes. */
const RECITATION_SECONDS = 420;

async function buildFixture() {
  await fs.mkdir(DIR, { recursive: true });
  for (const [name, text] of [["intro", INTRO], ["outro", OUTRO]] as const) {
    await fs.writeFile(`${DIR}/${name}.txt`, text);
    await run_("say", ["-v", "Majed", "-f", `${DIR}/${name}.txt`, "-o", `${DIR}/${name}.aiff`]);
    await run_("ffmpeg", ["-y", "-v", "error", "-i", `${DIR}/${name}.aiff`, "-ar", "44100", "-ac", "1", "-b:a", "128k", `${DIR}/${name}.mp3`]);
  }
  await run_("ffmpeg", ["-y", "-v", "error", "-i", SOURCE_RECITATION, "-t", String(RECITATION_SECONDS), "-ar", "44100", "-ac", "1", "-b:a", "128k", `${DIR}/control.mp3`]);
  await fs.writeFile(`${DIR}/list.txt`, [`file '${DIR}/intro.mp3'`, `file '${DIR}/control.mp3'`, `file '${DIR}/outro.mp3'`].join("\n"));
  await run_("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", `${DIR}/list.txt`, "-c", "copy", `${DIR}/talk-recit-talk.mp3`]);

  const seconds = async (f: string) =>
    Number((await run_("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${DIR}/${f}`])).stdout.trim());
  const intro = await seconds("intro.mp3");
  const total = await seconds("talk-recit-talk.mp3");
  console.log(`built fixture: talk 0-${intro.toFixed(2)}, recitation to ${(intro + RECITATION_SECONDS).toFixed(2)}, talk to ${total.toFixed(2)}`);
  console.log("update the offsets in `cases` below if these moved.");
}
import { transcribeWithTimestamps } from "@/lib/detect-audio";
import { findSections, SECTION_FLOOR_SECONDS } from "@/lib/detect-boundaries";
import { planTalkTrim } from "@/lib/talk-trim";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${String(Math.round((s % 1) * 10))}`;

const cases = [
  {
    name: "talk + recitation + talk",
    path: "/tmp/qtest/talk-recit-talk.mp3",
    duration: 494.38,
    expect: [
      { startSeconds: 0, endSeconds: 47.67 },
      { startSeconds: 467.67, endSeconds: 494.38 },
    ],
  },
  { name: "control: recitation only", path: "/tmp/qtest/control.mp3", duration: 420, expect: [] },
];

async function main() {
  if (process.argv.includes("--build")) await buildFixture();

  try {
    await fs.access(`${DIR}/talk-recit-talk.mp3`);
  } catch {
    console.log(`no fixture at ${DIR}. Build it with: pnpm test:talk-trim --build`);
    process.exit(1);
  }

  let failures = 0;

  for (const c of cases) {
    console.log(`\n${c.name}`);
    const transcript = await transcribeWithTimestamps(c.path);
    if (!transcript) throw new Error(`no transcript for ${c.name}`);

    // The surah has to be identified before the talk can be scored against it.
    const sections = findSections(transcript, { minSectionSeconds: SECTION_FLOOR_SECONDS });
    const surah = sections[0]?.surahNumber;
    if (!surah) throw new Error(`no surah identified for ${c.name}`);

    const plan = planTalkTrim({ segments: transcript, sections, durationSeconds: c.duration });
    console.log(`  surah ${surah}; recitation ${plan.recitation ? `${fmt(plan.recitation.startSeconds)}-${fmt(plan.recitation.endSeconds)}` : `not trimmed (${plan.declinedReason})`}`);
    console.log(`  ${plan.excludeRanges.length} cut(s), ${c.expect.length} expected`);

    for (const [i, r] of plan.excludeRanges.entries()) {
      const want = c.expect[i];
      const errStart = want ? r.startSeconds - want.startSeconds : NaN;
      const errEnd = want ? r.endSeconds - want.endSeconds : NaN;
      console.log(
        `    cut ${fmt(r.startSeconds)}-${fmt(r.endSeconds)}` +
          (want ? `  (want ${fmt(want.startSeconds)}-${fmt(want.endSeconds)}; off by ${errStart.toFixed(1)}s / ${errEnd.toFixed(1)}s)` : "  UNEXPECTED"),
      );
    }

    const cut = plan.excludeRanges.reduce((t, r) => t + (r.endSeconds - r.startSeconds), 0);
    const wanted = c.expect.reduce((t, r) => t + (r.endSeconds - r.startSeconds), 0);
    console.log(`  removed ${cut.toFixed(1)}s of ${wanted.toFixed(1)}s of talk`);

    if (plan.excludeRanges.length !== c.expect.length) {
      console.log("  FAIL: wrong number of cuts");
      failures++;
      continue;
    }
    // A cut that eats recitation is the failure that matters; one that leaves a
    // little talk in is the tolerated direction, per the codebase's standing rule.
    for (const [i, r] of plan.excludeRanges.entries()) {
      const want = c.expect[i];
      if (r.startSeconds === 0 && r.endSeconds > want.endSeconds + 0.6) {
        console.log(`  FAIL: head cut runs ${(r.endSeconds - want.endSeconds).toFixed(1)}s into the recitation`);
        failures++;
      }
      if (r.endSeconds === c.duration && r.startSeconds < want.startSeconds - 0.6) {
        console.log(`  FAIL: tail cut starts ${(want.startSeconds - r.startSeconds).toFixed(1)}s inside the recitation`);
        failures++;
      }
    }
  }

  console.log(failures === 0 ? "\nOK" : `\n${failures} failure(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
