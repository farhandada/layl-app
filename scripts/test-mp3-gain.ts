/**
 * Is the lossless MP3 levelling lossless, exact, and the same however the
 * bytes arrive?
 *
 *   pnpm test:mp3-gain
 *
 * Makes MP3s of the shapes the library holds — MPEG-1 stereo at 128k and 160k
 * CBR (mp3quran, our imports), MPEG-2 mono at 64k and MPEG-2.5 at 32k (phone
 * captures), a VBR file with a Xing header, all with an ID3 tag in front — and
 * for each:
 *
 *  1. levelled whole by +2 and -3 steps, decoded, and fitted against the
 *     original: the ratio must be 2^(steps/4) and the residue rounding-small,
 *     with a control a frame out that must not fit;
 *  2. levelled as a stream in random pieces, which must be byte-identical to
 *     the whole — the service worker sees the network's pieces;
 *  3. levelled from 40 random byte ranges, starting and ending mid-frame as
 *     an iPhone's Range requests do, read with RANGE_PAD either side as the
 *     worker reads them; each must equal the same bytes of the levelled whole.
 *
 * And the service worker's copy (public/mp3-gain.js) must be what
 * scripts/build-mp3-gain.ts makes of lib/mp3-gain.ts today.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { levelBuffer, Mp3GainStream, paddedRange, stepsForGain, GAIN_STEP_DB } from "@/lib/mp3-gain";
import { buildWorkerCopy } from "./build-mp3-gain";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failures++;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mp3gain-"));
function make(name: string, args: string[]): string {
  const out = path.join(dir, name);
  // Speech-like: a voiced tone with vibrato over quiet noise, rising and
  // falling, so granules carry many different gains.
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i",
    "sine=frequency=220:duration=12,vibrato=f=5:d=0.5,volume='0.2+0.6*abs(sin(t))':eval=frame",
    "-f", "lavfi", "-i", "anoisesrc=d=12:a=0.02", "-filter_complex", "amix=inputs=2:duration=first",
    "-metadata", "title=test", ...args, out]);
  return out;
}

function pcm(file: string): Float64Array {
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-f", "f32le", "-ac", "1", "-"], { maxBuffer: 1 << 28 });
  const f = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  return Float64Array.from(f);
}

function fit(a: Float64Array, b: Float64Array, shift = 0) {
  const n = Math.min(a.length, b.length) - shift;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += a[i] * b[i + shift]; aa += a[i] * a[i]; bb += b[i + shift] * b[i + shift]; }
  const k = ab / aa;
  let res = 0;
  for (let i = 0; i < n; i++) { const r = b[i + shift] - k * a[i]; res += r * r; }
  return { k, residueDb: 10 * Math.log10(res / bb) };
}

let seed = 7;
const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };

const shapes: [string, string[]][] = [
  ["MPEG-1 stereo 128k CBR", ["-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k"]],
  ["MPEG-1 stereo 160k CBR", ["-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "160k"]],
  ["MPEG-2 mono 64k", ["-ac", "1", "-ar", "22050", "-c:a", "libmp3lame", "-b:a", "64k"]],
  ["MPEG-2.5 mono 32k", ["-ac", "1", "-ar", "11025", "-c:a", "libmp3lame", "-b:a", "32k"]],
  ["MPEG-1 stereo VBR + Xing", ["-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-q:a", "4"]],
];

for (const [name, args] of shapes) {
  const file = make(name.replace(/\W+/g, "_") + ".mp3", args);
  const original = new Uint8Array(fs.readFileSync(file));
  const before = pcm(file);

  for (const steps of [2, -3]) {
    const levelled = levelBuffer(original.slice(), steps);
    check(`${name}, ${steps > 0 ? "+" : ""}${steps}: same length`, levelled.length === original.length);
    const out = path.join(dir, "out.mp3");
    fs.writeFileSync(out, levelled);
    const after = pcm(out);
    const want = 2 ** (steps / 4);
    const { k, residueDb } = fit(before, after);
    const control = fit(before, after, 1152);
    check(
      `${name}, ${steps > 0 ? "+" : ""}${steps}: the original × ${want.toFixed(4)}`,
      Math.abs(k / want - 1) < 0.003 && residueDb < -40 && control.residueDb > -10,
      `fit ×${k.toFixed(4)}, residue ${residueDb.toFixed(1)} dB, control ${control.residueDb.toFixed(1)} dB`,
    );

    // 2. In random pieces.
    const stream = new Mp3GainStream(steps);
    const parts: Uint8Array[] = [];
    for (let at = 0; at < original.length; ) {
      const n = 1 + rand(5000);
      parts.push(stream.push(original.slice(at, at + n)));
      at += n;
    }
    parts.push(stream.end());
    const joined = Buffer.concat(parts.map((p) => Buffer.from(p)));
    check(`${name}, ${steps}: in pieces, byte for byte the same`, Buffer.compare(joined, Buffer.from(levelled)) === 0);

    // 3. Ranges, as a phone asks for them.
    let bad = 0;
    for (let r = 0; r < 40; r++) {
      const from = rand(original.length - 10);
      const to = Math.min(original.length, from + 1 + rand(60000));
      // As the service worker reads one: padded either side, levelled, cut back.
      const p = paddedRange(from, to - 1, original.length);
      const s = new Mp3GainStream(steps);
      const read = Buffer.concat([Buffer.from(s.push(original.slice(p.readFrom, p.readTo + 1))), Buffer.from(s.end())]);
      const got = read.subarray(p.skip, p.skip + p.take);
      if (Buffer.compare(got, Buffer.from(levelled.subarray(from, to))) !== 0) bad++;
    }
    check(`${name}, ${steps}: 40 random ranges match the whole`, bad === 0, `${bad} differed`);
  }
}

check("a lift never passes its headroom (rounded down)", stepsForGain(2.9) === 1 && stepsForGain(3.02) === 2);
check("a cut rounds to the nearest step", stepsForGain(-2.4) === -2 && stepsForGain(-2.0) === -1);
check("capped at 8 steps either way", stepsForGain(40) === 8 && stepsForGain(-40) === -8);
check("one step is 1.505 dB", Math.abs(GAIN_STEP_DB - 1.5051) < 1e-4);

const workerCopy = fs.readFileSync(path.join(process.cwd(), "public/mp3-gain.js"), "utf8");
check("public/mp3-gain.js is today's build of lib/mp3-gain.ts", workerCopy === buildWorkerCopy(), "run: npx tsx scripts/build-mp3-gain.ts");

fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
