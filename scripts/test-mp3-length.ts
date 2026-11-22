/**
 * lib/mp3-length.ts against files whose length is known.
 *
 *   pnpm test:mp3-length
 *
 * Makes its own audio with ffmpeg in a temporary folder, so it needs nothing
 * but ffmpeg and leaves nothing behind. Each file's true length is its
 * decode (`decodedDuration`: samples counted), and the survey — which reads
 * about 50 KB of it — has to say the same, or say plainly that it can't.
 *
 * The cases are the ways a head misleads, and the first is the real one:
 * Maher Al Meaqli's Al-Insan opens with 177 frames at 128 kbps and holds
 * 11,330 at 192, so a player that sizes it by its first frame says 449
 * seconds of a 300-second recitation (Nov 2026). The control is that the
 * head's own claim *is* wrong on those files: a survey that agreed with the
 * head there would be measuring nothing.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decodedDuration } from "../lib/audio-trim";
import { surveyLength, type RangeReader } from "../lib/mp3-length";

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name.padEnd(58)} ${detail}`);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "layl-mp3-length-"));
const file = (name: string) => path.join(dir, name);

/** A tone of `seconds`, encoded with whatever `encode` says. */
function make(name: string, seconds: number, encode: string[]): string {
  execFileSync("ffmpeg", [
    "-v", "error", "-nostdin", "-y",
    "-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`,
    ...encode,
    file(name),
  ]);
  return file(name);
}

const reader = (bytes: Uint8Array): RangeReader => async (from, to) => ({
  bytes: bytes.subarray(from, to + 1),
  size: bytes.length,
});

/** An ID3v2 block of `size` bytes of nothing, the way cover art sits in front of a file. */
function id3(size: number): Buffer {
  const h = Buffer.alloc(10 + size);
  h.write("ID3", 0);
  h[3] = 3;
  h[6] = (size >> 21) & 0x7f;
  h[7] = (size >> 14) & 0x7f;
  h[8] = (size >> 7) & 0x7f;
  h[9] = size & 0x7f;
  return h;
}

async function main() {
  const untagged = ["-write_xing", "0", "-id3v2_version", "0"];
  const cbr128 = make("cbr128.mp3", 40, ["-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100"]);
  const bare128 = make("bare128.mp3", 40, ["-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", ...untagged]);
  const bare192 = make("bare192.mp3", 60, ["-c:a", "libmp3lame", "-b:a", "192k", "-ar", "44100", ...untagged]);
  const lead128 = make("lead128.mp3", 4.6, ["-c:a", "libmp3lame", "-b:a", "128k", "-ar", "44100", ...untagged]);
  // Long enough that the lead is under the first sample point, as it is in
  // the real file: 1% of it.
  const long192 = make("long192.mp3", 240, ["-c:a", "libmp3lame", "-b:a", "192k", "-ar", "44100", ...untagged]);
  const mono64 = make("mono64.mp3", 40, ["-c:a", "libmp3lame", "-b:a", "64k", "-ar", "22050", "-ac", "1"]);
  const vbr = make("vbr.mp3", 40, ["-c:a", "libmp3lame", "-q:a", "5", "-ar", "44100"]);

  const bytes = (p: string) => fs.readFileSync(p);
  const write = (name: string, parts: Buffer[]) => {
    fs.writeFileSync(file(name), Buffer.concat(parts));
    return file(name);
  };
  const v1 = Buffer.alloc(128);
  v1.write("TAG", 0);

  type Case = { name: string; path: string; want: "constant" | "head-differs" | "variable"; headLies?: boolean };
  const cases: Case[] = [
    { name: "constant bitrate, Info tag (an import's own file)", path: cbr128, want: "constant" },
    { name: "constant bitrate, no tag (most mp3quran streams)", path: bare128, want: "constant" },
    { name: "MPEG-2 mono at 64 kbps, tagged", path: mono64, want: "constant" },
    {
      name: "behind 60 KB of ID3, with an ID3v1 block on the end",
      path: write("art.mp3", [id3(60_000), bytes(bare128), v1]),
      want: "constant",
    },
    {
      name: "Al-Insan's shape: 4.6s at 128 kbps, then 192",
      path: write("lead.mp3", [bytes(lead128), bytes(long192)]),
      want: "head-differs",
      headLies: true,
    },
    {
      name: "two encodes joined in the middle",
      path: write("joined.mp3", [bytes(bare128), bytes(bare192)]),
      want: "variable",
      headLies: true,
    },
    { name: "variable bitrate, Xing tag", path: vbr, want: "variable" },
  ];

  for (const c of cases) {
    const all = new Uint8Array(bytes(c.path));
    const truth = await decodedDuration(c.path);
    const survey = await surveyLength(reader(all));
    if (!survey) {
      check(c.name, false, "no frame found in its head");
      continue;
    }
    const m = survey.measured;
    const said = m.kind === "variable" ? `variable (${m.reason})` : `${m.kind} ${m.seconds.toFixed(2)}s`;
    check(c.name, m.kind === c.want, `decoded ${truth.toFixed(2)}s, survey: ${said}`);
    if (m.kind === "constant") {
      // A frame is 26 ms; an encoder pads the end by up to two.
      check("  …and its arithmetic is the decode, to a tenth", Math.abs(m.seconds - truth) < 0.1, `${(m.seconds - truth).toFixed(3)}s apart`);
    }
    if (m.kind === "head-differs") {
      // Close, not exact: the head's stretch is counted at the body's rate.
      check("  …close enough to know it is wrong, not to store", Math.abs(m.seconds - truth) < 3, `${(m.seconds - truth).toFixed(2)}s apart`);
    }
    if (c.headLies) {
      check(
        "  …while the head's own claim is far out (the control)",
        Math.abs(survey.claimed - truth) > 5,
        `head claims ${survey.claimed.toFixed(1)}s of ${truth.toFixed(1)}s`,
      );
    } else if (m.kind === "constant") {
      check("  …and the head agrees", Math.abs(survey.claimed - truth) < 0.5, `head claims ${survey.claimed.toFixed(2)}s`);
    }
  }

  // A sample that lands in the wrong place must not pass for agreement.
  const none = await surveyLength(reader(new Uint8Array(200_000)));
  check("a file with no frames in it has no length", none === null, none ? "it was given one" : "");
}

main()
  .catch((err) => {
    console.error(err);
    failures++;
  })
  .finally(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (failures) {
      console.error(`\n${failures} mp3-length check(s) failed`);
      process.exit(1);
    }
    console.log("\nall mp3-length checks passed");
  });
