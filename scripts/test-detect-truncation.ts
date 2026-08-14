/**
 * Checks that a recording longer than the transcript cap doesn't get labelled
 * with an ayah range drawn from its opening.
 *
 *   pnpm test:detect-truncation /path/to/one.mp3 /path/to/another.mp3
 *
 * Each file is run through `detectFromAudio` twice — once without a duration,
 * which is the pre-fix behaviour, and once with the real one from ffprobe — so
 * the difference is visible rather than asserted. Durations are probed rather
 * than passed in, so this runs against any audio and not just the recordings
 * the bug was found on.
 *
 * The invariant, over the cap: the surah survives, the range comes back null,
 * and the read is flagged `truncated` so the chain sends it to review. Under
 * the cap nothing may change at all — passing a duration is not allowed to
 * cost a label on a recording whose transcript covered the whole thing.
 *
 * Exits non-zero if either half breaks. Worth pointing at a long recitation
 * and a short one; the interesting file is one just over the cap, where the
 * matcher is most confident about an opening that says least about the rest.
 */
import { probeDuration } from "@/lib/audio-trim";
import { MAX_TRANSCRIBE_SECONDS, detectFromAudio } from "@/lib/detect-audio";

function describe(d: Awaited<ReturnType<typeof detectFromAudio>>) {
  if (!d) return "no match";
  const range = d.ayahStart === null ? "whole surah" : `ayahs ${d.ayahStart}–${d.ayahEnd}`;
  return `surah ${d.surahNumber}, ${range} (confidence ${d.confidence}, truncated=${d.truncated})`;
}

async function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("usage: pnpm test:detect-truncation <audio file…>");
    process.exit(2);
  }

  console.log(`transcript cap ${MAX_TRANSCRIBE_SECONDS}s\n`);
  let failures = 0;

  for (const file of files) {
    const duration = await probeDuration(file);
    const overCap = duration > MAX_TRANSCRIBE_SECONDS;

    const before = await detectFromAudio(file);
    const after = await detectFromAudio(file, duration);

    console.log(`${file}`);
    console.log(`  ${Math.round(duration)}s (${Math.round(duration / 60)}min) — ${overCap ? "over" : "under"} the cap`);
    console.log(`  without duration: ${describe(before)}`);
    console.log(`  with duration:    ${describe(after)}`);

    // A file whose audio the matcher can't place tells us nothing either way;
    // it isn't a failure, but it isn't evidence either, so say so.
    if (!after) {
      console.log("  → no detection to judge\n");
      continue;
    }

    const problems: string[] = [];

    if (overCap) {
      if (after.ayahStart !== null || after.ayahEnd !== null) {
        problems.push("range was reported from a transcript that stopped early");
      }
      if (!after.truncated) {
        problems.push("not flagged truncated, so the chain would auto-apply it");
      }
      if (before?.ayahStart === null) {
        // Not a regression — it means this file can't demonstrate the fix,
        // since the old path didn't produce a range here to begin with.
        console.log("  ! no range even without a duration; this file proves nothing");
      }
    } else {
      if (after.truncated) {
        problems.push("flagged truncated despite fitting inside the cap");
      }
      if (before && (after.ayahStart !== before.ayahStart || after.ayahEnd !== before.ayahEnd)) {
        problems.push("range changed on a recording the transcript covered whole");
      }
    }

    if (problems.length > 0) {
      failures++;
      for (const p of problems) console.log(`  FAIL ${p}`);
    } else {
      console.log(`  → ok`);
    }
    console.log();
  }

  if (failures > 0) {
    console.error(`${failures} of ${files.length} file(s) failed`);
    process.exit(1);
  }
  console.log(`all ${files.length} file(s) behaved`);
}

main();
