/**
 * Is a clip cut out of a recitation by bytes (lib/clip-bytes.ts) the audio
 * it claims to be, at the time it claims?
 *
 *   pnpm test:clip-bytes <file.mp3> [more.mp3 …]
 *
 * Does not take the arithmetic's word for it. Each file is decoded whole by
 * ffmpeg, a few passages are cut by bytes exactly as the phone cuts them and
 * decoded on their own, and the two are slid against each other to find
 * where the cut really sits. It passes when that is within 30 ms of where
 * `offsetSeconds` says — the ayah highlight is drawn from that number — and
 * each passage is paired with a control half a second out, which must not
 * match, or a recitation that correlates with itself everywhere would pass.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, openSync, readSync, closeSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HEAD_BYTES, LEAD_SECONDS, clipRange, cutClip, readHead, type Mp3Head } from "../lib/clip-bytes";

const RATE = 8000;
let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}

function bytesOf(path: string, from: number, to: number): Uint8Array {
  const fd = openSync(path, "r");
  const buf = Buffer.alloc(Math.max(0, to - from));
  const n = readSync(fd, buf, 0, buf.length, from);
  closeSync(fd);
  return new Uint8Array(buf.subarray(0, n));
}
function pcm(path: string): Int16Array {
  const out = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], {
    maxBuffer: 1 << 30,
  });
  return new Int16Array(out.buffer, out.byteOffset, out.byteLength >> 1);
}
/** Normalised correlation of `a` against `b` starting at sample `at`. */
function corr(a: Int16Array, b: Int16Array, at: number): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const y = b[at + i] ?? 0;
    ab += a[i] * y;
    aa += a[i] * a[i];
    bb += y * y;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("usage: pnpm test:clip-bytes <file.mp3> [more.mp3 …]");
  process.exit(2);
}
const dir = mkdtempSync(join(tmpdir(), "clip-bytes-"));
try {
  for (const file of files) {
    const size = statSync(file).size;
    let read = readHead(bytesOf(file, 0, HEAD_BYTES));
    if (read && "skipTo" in read) read = readHead(bytesOf(file, read.skipTo, read.skipTo + HEAD_BYTES), read.skipTo);
    if (!read || "skipTo" in read) {
      console.log(`skip  ${file}: not a constant-bitrate file this can cut (the feed would seek it instead)`);
      continue;
    }
    const head: Mp3Head = read;
    const whole = pcm(file);
    const seconds = whole.length / RATE;
    const byBytes = ((size - head.firstAudio) / head.bytesPerSecond);
    console.log(`\n${file}\n      ${(head.bytesPerSecond * 8) / 1000} kbps${head.tagged ? ", Info tag" : ", no tag"}, ${seconds.toFixed(1)}s decoded, ${byBytes.toFixed(1)}s by bytes`);
    check("time is bytes across the whole file", Math.abs(byBytes - seconds) < 0.5, `${(byBytes - seconds).toFixed(2)}s apart`);

    for (const frac of [0.02, 0.31, 0.64, 0.93]) {
      const start = Math.max(1, seconds * frac);
      const end = Math.min(seconds - 1, start + 20);
      const { from, to } = clipRange(head, start, end);
      const cut = cutClip(head, bytesOf(file, from, Math.min(size, to)), from);
      if (!cut) {
        check(`cut at ${start.toFixed(1)}s`, false, "no frame found in the bytes");
        continue;
      }
      const path = join(dir, "cut.mp3");
      writeFileSync(path, cut.audio);
      const piece = pcm(path);
      // Four seconds of it, from past the lead (whose first frames may be
      // silence), slid ±150 ms around where it is claimed to sit.
      const skip = Math.round((LEAD_SECONDS + 0.2) * RATE);
      const probe = piece.subarray(skip, skip + 4 * RATE);
      const claimed = Math.round(cut.offsetSeconds * RATE) + skip;
      let best = -1, lag = 0;
      for (let d = -Math.round(0.15 * RATE); d <= Math.round(0.15 * RATE); d++) {
        const c = corr(probe, whole, claimed + d);
        if (c > best) { best = c; lag = d; }
      }
      const control = corr(probe, whole, claimed + Math.round(0.5 * RATE));
      const ms = (lag / RATE) * 1000;
      check(
        `cut at ${start.toFixed(1)}s sits where it says`,
        Math.abs(ms) <= 30 && best > 0.9 && control < 0.5,
        `${ms >= 0 ? "+" : ""}${ms.toFixed(1)} ms, match ${best.toFixed(3)}, control ${control.toFixed(3)}, ${(cut.audio.length / 1024).toFixed(0)} KB`,
      );
      const heard = piece.length / RATE;
      check(
        `…and holds the whole passage`,
        cut.offsetSeconds <= start - 0.03 && cut.offsetSeconds >= start - 0.2 && cut.offsetSeconds + heard >= end + 0.1,
        `${cut.offsetSeconds.toFixed(2)}–${(cut.offsetSeconds + heard).toFixed(2)}s for ${start.toFixed(2)}–${end.toFixed(2)}s`,
      );
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
