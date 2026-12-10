/**
 * lib/partial-audio.ts: a file fetched only around its windows decodes, in
 * every window, to exactly the original's samples at the original's times.
 *
 *   pnpm test:partial-audio [real.mp3 …]
 *
 * Decodes with the measurer's own command (scripts/word_times.py: 16 kHz
 * mono float), so "equal" is what the model is handed. Makes its own audio
 * with ffmpeg (a tone wobbling in pitch and level, so every frame differs
 * from its neighbours), in the shapes the library holds: 96k mono CBR with a
 * LAME Info tag (every stored file), 128k stereo (padding on), no tag, cover
 * art in front. Real files named on the command line are checked the same
 * way (the run Dec 9 2026 used one mp3quran and one stored file).
 *
 * Controls: a variable-bitrate file is refused, and a partial file put off by
 * one frame fails the same comparison, so a pass is not a comparison that
 * can't fail.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findFrame, frameAt } from "../lib/clip-bytes";
import { batched, partialMp3, MARGIN_SECONDS } from "../lib/partial-audio";
import type { RangeReader } from "../lib/mp3-length";

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name.padEnd(52)} ${detail}`);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "layl-partial-"));
const SR = 16000;

function make(name: string, seconds: number, encode: string[], pre: string[] = []): string {
  const out = path.join(dir, name);
  execFileSync("ffmpeg", [
    "-v", "error", "-nostdin", "-y", ...pre,
    "-f", "lavfi", "-i", `sine=frequency=300:duration=${seconds}`,
    "-af", "vibrato=f=0.7:d=0.9,tremolo=f=0.37:d=0.8",
    ...encode, out,
  ]);
  return out;
}

/** The measurer's decode: what scripts/word_times.py hands the model. */
function decode(file: string): Float32Array {
  const raw = execFileSync("ffmpeg", ["-v", "quiet", "-i", file, "-ar", String(SR), "-ac", "1", "-f", "f32le", "-"], {
    maxBuffer: 1 << 30,
  });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

function reader(bytes: Uint8Array): RangeReader {
  return async (from, to) => ({ bytes: bytes.subarray(from, Math.min(bytes.length, to + 1)), size: bytes.length });
}

/** Windows spread over the file, as an --only run asks for a few ayat. */
function windowsFor(seconds: number): [number, number][] {
  const w: [number, number][] = [[0, 4]];
  for (const share of [0.13, 0.41, 0.42, 0.77]) w.push([seconds * share, seconds * share + 9]);
  w.push([seconds - 6, seconds]);
  return w;
}

/** Samples in every window differ by at most this much (0 = bit for bit). */
function worst(a: Float32Array, b: Float32Array, windows: [number, number][]): number {
  let max = 0;
  for (const [s, e] of windows) {
    for (let i = Math.floor(s * SR); i < Math.min(a.length, Math.ceil(e * SR)); i++) {
      max = Math.max(max, Math.abs(a[i] - b[i]));
    }
  }
  return max;
}

async function same(name: string, file: string) {
  const bytes = new Uint8Array(fs.readFileSync(file));
  const whole = decode(file);
  const seconds = whole.length / SR;
  const windows = windowsFor(seconds);
  const p = await partialMp3(reader(bytes), windows);
  if (!p.ok) return check(name, false, `refused: ${p.reason}`);
  const out = path.join(dir, `partial-${path.basename(file)}`);
  const fd = fs.openSync(out, "w");
  for (const piece of batched(p.pieces())) fs.writeSync(fd, piece);
  fs.closeSync(fd);
  const part = decode(out);
  const diff = worst(whole, part, windows);
  check(
    name,
    part.length === whole.length && diff === 0,
    `${part.length === whole.length ? "same length" : `length ${part.length} vs ${whole.length}`}, ` +
      `worst sample diff ${diff}, fetched ${((100 * p.fetchedBytes) / p.sizeBytes).toFixed(1)}% of ${(p.sizeBytes / 1e6).toFixed(1)} MB`,
  );
  // Control: one more silent frame in front of everything puts every window
  // one frame late; the comparison must see it.
  const late = shiftedByOneFrame(new Uint8Array(fs.readFileSync(out)));
  if (late) {
    const lateFile = out + ".late.mp3";
    fs.writeFileSync(lateFile, late);
    const lateDiff = worst(whole, decode(lateFile), windows.filter(([s]) => s > MARGIN_SECONDS + 1));
    check(`${name}: one frame late is caught`, lateDiff > 0.01, `worst sample diff ${lateDiff.toFixed(3)}`);
  }
}

/** The partial file with its second frame doubled: every later frame one frame late. */
function shiftedByOneFrame(b: Uint8Array): Uint8Array | null {
  let i = 0;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    i = (((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f)) + 10;
  }
  i = findFrame(b, i);
  if (i < 0) return null;
  const len = (start: number) => frameAt(b, start)!.length;
  const second = i + len(i);
  const n = len(second);
  const out = new Uint8Array(b.length + n);
  out.set(b.subarray(0, second + n), 0);
  out.set(b.subarray(second), second + n);
  return out;
}

async function main() {
  await same("96k mono CBR, Info tag (stored files)", make("mono96.mp3", 420, ["-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k"]));
  await same("128k stereo CBR (padding on)", make("st128.mp3", 300, ["-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k"]));
  await same("64k mono 22.05 kHz (MPEG-2)", make("m2.mp3", 240, ["-ac", "1", "-ar", "22050", "-c:a", "libmp3lame", "-b:a", "64k"]));
  await same("CBR, no tag frame", make("notag.mp3", 240, ["-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k", "-write_xing", "0"]));
  const cover = path.join(dir, "cover.png");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=600x600:d=1", "-frames:v", "1", cover]);
  const art = path.join(dir, "art.mp3");
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-i", make("plain.mp3", 240, ["-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k"]),
    "-i", cover, "-map", "0", "-map", "1", "-c", "copy", "-id3v2_version", "3", art,
  ]);
  await same("CBR with cover art in front", art);

  const vbr = make("vbr.mp3", 120, ["-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-q:a", "4"]);
  const v = await partialMp3(reader(new Uint8Array(fs.readFileSync(vbr))), [[10, 20]]);
  check("control: variable bitrate is refused", !v.ok, v.ok ? "made anyway" : v.reason);

  for (const real of process.argv.slice(2)) await same(`real: ${path.basename(real)}`, real);

  const small = make("small.mp3", 30, ["-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k"]);
  const sm = await partialMp3(reader(new Uint8Array(fs.readFileSync(small))), [[0, 25]]);
  check("a window over most of the file: fetched whole", !sm.ok, sm.ok ? "made anyway" : sm.reason);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `\n${failures} failed` : "\nall passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
