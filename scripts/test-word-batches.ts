/**
 * pnpm test:word-batches — how a words run is cut into batches, how it says
 * the time left, and what a killed batch keeps (lib/word-times.ts).
 *
 * Dec 15 2026, the --refused run over 1,859 recordings: its time left was
 * paced in ayat and said 5 pm for a run that ended at 7:15 (the last ayat
 * are the longest); batches of six whole long surahs swapped to a halt; and
 * two killed batches dropped 7 recordings they had already measured.
 *
 * The last check runs measureWordTimes against a stand-in for Python that
 * writes the first recording's out file and dies, as the 19:15 batch did.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

let failures = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failures++;
    console.log(`FAIL ${name}\n     ${err instanceof Error ? err.message.split("\n").join("\n     ") : err}`);
  }
}

async function main() {
  // FORCED_ALIGN_PYTHON is read when lib/word-times.ts loads: the stand-in is
  // set first. It ignores the script it is handed, writes the first job's out
  // file, and is killed (SIGKILL), with the rest of the batch unwritten.
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "word-batches-test-"));
  const fake = path.join(dir, "python");
  await fs.writeFile(
    fake,
    `#!/bin/sh
jobs="$3"
out=$(node -e 'const j=require(process.argv[1]); process.stdout.write(j[0].out)' "$jobs")
printf '{"ayat":[{"ayah":1,"at":0,"starts":[0.1]}],"checked":1,"passed":1}' > "$out"
kill -9 $$
`,
    { mode: 0o755 },
  );
  process.env.FORCED_ALIGN_PYTHON = fake;
  const { audioBatches, BATCH_AUDIO_SECONDS, measureWordTimes, timeLeft } = await import("../lib/word-times");

  await check("batches keep every recording, in order", () => {
    const secs = [60, 120, 600, 30, 900, 45, 10, 3000, 20, 5];
    const got = audioBatches(secs, (s) => s, 6);
    assert.deepEqual(got.flat(), secs);
  });

  await check("a batch holds at most --chunk recordings", () => {
    const got = audioBatches(Array(14).fill(10), (s) => s, 6);
    assert.deepEqual(got.map((g) => g.length), [6, 6, 2]);
  });

  await check("a batch holds at most 20 minutes of audio", () => {
    // The run's own last batch: six recordings of 25.7 to 28.6 audio-minutes.
    const last = [25.7, 26.1, 26.6, 26.8, 27.8, 28.6].map((m) => m * 60);
    const got = audioBatches(last, (s) => s, 6);
    assert.deepEqual(got.map((g) => g.length), [1, 1, 1, 1, 1, 1]);
    // A 5 am batch: six recordings, 36 audio-minutes in all, goes as two.
    const early = [5.6, 5.8, 6.0, 6.1, 6.2, 6.2].map((m) => m * 60);
    const twoBatches = audioBatches(early, (s) => s, 6);
    assert.ok(twoBatches.every((g) => g.reduce((a, b) => a + b, 0) <= BATCH_AUDIO_SECONDS));
    assert.equal(twoBatches.length, 2);
  });

  await check("short recordings still share a batch", () => {
    const got = audioBatches([30, 40, 50, 60, 70, 80], (s) => s, 6);
    assert.deepEqual(got.map((g) => g.length), [6]);
  });

  await check("time left follows the audio, not the ayat", () => {
    // 20 minutes measured 40 ayat of 10s each (400s); left: 40 ayat of 60s
    // each (2400s). By ayat it would say 20 minutes; by audio, 2 hours.
    const t0 = Date.UTC(2026, 11, 15, 12, 0);
    const marks: [number, number][] = [[t0, 0]];
    const line = timeLeft(marks, t0 + 20 * 60_000, 400, 2400, 40);
    assert.match(line, /40 ayat left, about 2h 00m at this pace$/);
  });

  await check("time left with nothing measured yet says only what is left", () => {
    const t0 = Date.now();
    assert.match(timeLeft([[t0, 0]], t0 + 60_000, 0, 1000, 12), /12 ayat left$/);
  });

  await check("a killed batch keeps what it finished", async () => {
    const job = (n: number) => ({
      audioPath: path.join(dir, `a${n}.mp3`),
      surahNumber: 1,
      timings: [{ ayah: 1, startSeconds: 0, endSeconds: 5 }],
    });
    const out = await measureWordTimes([job(0), job(1), job(2)]);
    assert.equal(out.length, 3);
    assert.ok(out[0], "the recording measured before the kill is dropped");
    assert.equal(out[0]?.passed, 1);
    assert.equal(out[1], null);
    assert.equal(out[2], null);
  });

  await fs.rm(dir, { recursive: true, force: true });
  if (failures) {
    console.log(`\n${failures} failed`);
    process.exit(1);
  }
  console.log("\nall passed");
}

main();
