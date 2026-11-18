/**
 * Re-encodes a stored recording to constant-bitrate MP3, so an iPhone seeks
 * in it exactly.
 *
 * Why, measured Nov 2026: imports were stored as LAME VBR (-q:a 2), and iOS
 * seeks a VBR file through its 100-point Xing table. On Abualnaja's Al-Isra
 * (109s) a play from 2s before ayah 10 lit the highlight after the reciter's
 * "wa", though the stored start sits before it — the element was ~0.3s
 * further into the audio than its currentTime said, and stays that way until
 * the next seek. Every mp3quran file is CBR (no Xing header) and seeks
 * exactly; only our own 11 stored files were VBR, and they carried 220 of the
 * owner's 360 plays. The owner agreed to the re-encode (a second lossy
 * generation, against the archive rule) for exactly this, Al-Isra first.
 *
 * Nothing is deleted: the new file goes to a new key and the track points at
 * it; the old objects stay, so pointing back undoes it. Before uploading, the
 * new file is decoded and lined up against the old by envelope correlation:
 * it must start within 10 ms and run the same length, since every stored
 * ayah timing and edit is an offset into this audio.
 *
 *   pnpm tsx scripts/cbr-convert.ts <trackId> [--apply]
 */
import "dotenv/config";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { prisma } from "@/lib/prisma";
import { putObject, storageKeyFor } from "@/lib/storage";

const exec = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
/** At or above what the VBR files averaged (Al-Isra: 250 kbps), so nothing audible is given up. */
const BITRATE = "256k";

async function fetchTo(url: string, file: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
  await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
}

async function isVbr(file: string): Promise<boolean> {
  const head = (await fs.readFile(file)).subarray(0, 8192).toString("latin1");
  return head.includes("Xing") || head.includes("VBRI");
}

async function toCbr(src: string, dest: string) {
  await exec(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-map_metadata", "0",
    "-c:a", "libmp3lame", "-b:a", BITRATE, dest], { timeout: 600_000 });
}

/** 10 ms RMS envelope in dB, from a mono 16 kHz decode. */
async function envelope(file: string): Promise<Float64Array> {
  const { stdout } = await exec(FFMPEG, ["-loglevel", "error", "-i", file, "-ac", "1", "-ar", "16000",
    "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 1 << 30 });
  const buf = stdout as unknown as Buffer;
  const n = Math.floor(buf.length / 2 / 160);
  const out = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    for (let j = 0; j < 160; j++) {
      const v = buf.readInt16LE((f * 160 + j) * 2) / 32768;
      s += v * v;
    }
    out[f] = 10 * Math.log10(s / 160 + 1e-10);
  }
  return out;
}

/** The lag, in 10 ms frames, at which `b` best matches `a`. */
function bestLag(a: Float64Array, b: Float64Array, maxLag = 30): number {
  const n = Math.min(a.length, b.length) - maxLag;
  let best = 0, bestScore = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = maxLag; i < n; i++) s += a[i] * b[i + lag];
    if (s > bestScore) { bestScore = s; best = lag; }
  }
  return best;
}

async function convert(url: string, dir: string, apply: boolean): Promise<string> {
  const src = path.join(dir, `src-${randomUUID()}.mp3`);
  const dest = path.join(dir, `cbr-${randomUUID()}.mp3`);
  await fetchTo(url, src);
  if (!(await isVbr(src))) {
    console.log(`  already constant bitrate: ${url}`);
    return url;
  }
  await toCbr(src, dest);
  const [a, b] = await Promise.all([envelope(src), envelope(dest)]);
  const lagMs = bestLag(a, b) * 10;
  const lengthMs = Math.abs(a.length - b.length) * 10;
  const [srcSize, destSize] = await Promise.all([fs.stat(src), fs.stat(dest)]);
  console.log(`  ${url}\n    offset ${lagMs} ms, length differs ${lengthMs} ms, ` +
    `${(srcSize.size / 1e6).toFixed(2)} MB -> ${(destSize.size / 1e6).toFixed(2)} MB`);
  if (Math.abs(lagMs) > 10 || lengthMs > 50) throw new Error("re-encode does not line up; nothing written");
  if (!apply) return url;
  const key = `audio/${randomUUID()}.mp3`;
  return putObject(key, await fs.readFile(dest), "audio/mpeg");
}

async function main() {
  const [trackId] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const apply = process.argv.includes("--apply");
  if (!trackId) throw new Error("usage: tsx scripts/cbr-convert.ts <trackId> [--apply]");
  const track = await prisma.track.findUniqueOrThrow({
    where: { id: trackId },
    select: { title: true, audioUrl: true, originalAudioUrl: true },
  });
  if (!storageKeyFor(track.audioUrl)) throw new Error("not one of our stored files");
  console.log(`${track.title} ${apply ? "(applying)" : "(dry run)"}`);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cbr-"));
  try {
    const audioUrl = await convert(track.audioUrl, dir, apply);
    // An edited track keeps its untouched original too; both must move, or a
    // later save re-renders from the VBR one.
    const originalAudioUrl =
      track.originalAudioUrl && track.originalAudioUrl !== track.audioUrl
        ? await convert(track.originalAudioUrl, dir, apply)
        : track.originalAudioUrl
          ? audioUrl
          : null;
    if (!apply) return;
    await prisma.track.update({ where: { id: trackId }, data: { audioUrl, originalAudioUrl } });
    console.log(`  now ${audioUrl}${originalAudioUrl && originalAudioUrl !== audioUrl ? `\n  original ${originalAudioUrl}` : ""}`);
    console.log(`  old files kept: ${track.audioUrl}${track.originalAudioUrl ? `, ${track.originalAudioUrl}` : ""}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
