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
 *   pnpm tsx scripts/cbr-convert.ts <trackId> --adopt [--apply]
 *   pnpm tsx scripts/cbr-convert.ts <trackId> --mono [--apply]   (see MONO)
 *   pnpm tsx scripts/cbr-convert.ts <trackId> --adopt --mono --left [--apply]   (see LEFT)
 *
 * `--adopt` is for a recitation this app only streams, whose file is not
 * what its head says. One exists (Nov 2026): Maher Al Meaqli's Al-Insan on
 * mp3quran opens with 4.6 seconds at 128 kbps and is 192 from there, with no
 * tag. Every player sizes and seeks it by the first frame, so on the phone
 * it is 7:28 long instead of 5:00 and a seek to 4:10 lands at 2:46 — measured
 * in WebKit by seeking and timing the play to the end. Resume, a tap on an
 * ayah, and a Discover passage all land on the wrong part of the surah, and
 * no stored figure reaches that: the browser reads the file. The only fix is
 * a file that is what it says, which means keeping a copy. So the copy is
 * made here at the bitrate the recitation is really at, proven to line up
 * as below, stored, and the track pointed at it, with its length corrected
 * to the decode's. The address it was streamed from is printed and stays in
 * the backup, and pointing back is the undo. `pnpm lengths:check` is what
 * finds such a file; it refuses one that is constant already.
 */
import "dotenv/config";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { decodedDuration } from "@/lib/audio-trim";
import { surveyLength } from "@/lib/mp3-length";
import { prisma } from "@/lib/prisma";
import { putObject, storageKeyFor } from "@/lib/storage";
import { measureLoudness } from "@/lib/audio-loudness";

const exec = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
/** At or above what the VBR files averaged (Al-Isra: 250 kbps), so nothing audible is given up. */
const BITRATE = "256k";

/**
 * `--mono`: the stored library down to what link imports are now stored at,
 * 96k mono CBR (lib/extract.ts). The owner heard the same 45s at 160k stereo
 * and 96k mono and couldn't tell them apart, and approved converting what is
 * already stored to save R2's free 10GB (Dec 1 2026). Only files at 128k or
 * more: anything smaller is left alone, since a re-encode there saves little
 * for a second lossy generation. The loudness is measured again on the new
 * file and written with it, since a downmix moves it a little and a stale
 * reading would level the track wrong.
 */
const MONO = process.argv.includes("--mono");

/**
 * `--left` (with `--adopt --mono`): a streamed recording whose right channel
 * is its left turned upside down. Mixed to mono it cancels to near silence.
 * That is every mono path: one speaker, a mono Bluetooth link, and every
 * measurement here (alignment, the recitation gate, this script's own line-up
 * check). Found Dec 3 2026 in Hassan Saleh's mp3quran mushaf: surahs 23-24,
 * 42-47 and 55-66 read L -19 dB, R -19 dB, L+R -76 dB, correlation -1.00, and
 * Al-Mu'minun and Ash-Shura flip partway through. Forced alignment found
 * "nothing matched the surah" in eight of them. When every voiced stretch has
 * the right channel equal to the left or to its negative, the left channel
 * alone is the whole recording, so the copy is the left channel, lined up
 * against the left channel. Anything else is refused: a real stereo mix is
 * not this script's to fold.
 */
const LEFT = process.argv.includes("--left");
const MONO_BITRATE = "96k";

async function probeAudio(file: string): Promise<{ codec: string; channels: number; kbps: number } | null> {
  try {
    const { stdout } = await exec("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries",
      "stream=codec_name,channels,bit_rate", "-of", "json", file]);
    const st = JSON.parse(stdout).streams?.[0];
    return st ? { codec: st.codec_name, channels: Number(st.channels), kbps: Number(st.bit_rate) / 1000 } : null;
  } catch {
    return null;
  }
}

async function fetchTo(url: string, file: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
  await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
}

async function isVbr(file: string): Promise<boolean> {
  const head = (await fs.readFile(file)).subarray(0, 8192).toString("latin1");
  return head.includes("Xing") || head.includes("VBRI");
}

/**
 * Whether a file needs converting, and the bitrate to convert it at.
 *
 * A `Xing` head is one of ours from before imports were constant, and goes
 * to BITRATE as it always did. Otherwise the file is surveyed
 * (lib/mp3-length.ts): constant all through needs nothing; a head at another
 * rate than the body is re-encoded at the body's, since that is what the
 * recitation was made at and more would add size and nothing else.
 */
async function conversionFor(file: string, mono = false): Promise<string | null> {
  if (mono) {
    const a = await probeAudio(file);
    return a && a.codec === "mp3" && a.kbps >= 128 ? MONO_BITRATE : null;
  }
  if (await isVbr(file)) return BITRATE;
  const all = new Uint8Array(await fs.readFile(file));
  const survey = await surveyLength(async (from, to) => ({ bytes: all.subarray(from, to + 1), size: all.length }));
  if (!survey || survey.measured.kind === "constant") return null;
  return survey.measured.kind === "head-differs" ? `${survey.measured.bitrate / 1000}k` : BITRATE;
}

/** Every frame the size one bitrate gives, padding byte aside: what CBR means. */
async function everyFrameSameSize(file: string): Promise<boolean> {
  const { stdout } = await exec("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries",
    "frame=pkt_size", "-of", "csv=p=0", file], { maxBuffer: 1 << 28 });
  const sizes = new Set(stdout.split("\n").filter(Boolean).map(Number));
  const min = Math.min(...sizes);
  return sizes.size > 0 && [...sizes].every((s) => s === min || s === min + 1);
}

async function toCbr(src: string, dest: string, bitrate: string, mono = false) {
  // -vn: a cover picture embedded in the source is a second stream, and an
  // MP3 that carries one puts it in a tag in front of the audio.
  await exec(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-vn", "-map_metadata", "0",
    "-c:a", "libmp3lame", "-b:a", bitrate, ...(LEFT ? ["-af", "pan=mono|c0=c0"] : mono ? ["-ac", "1"] : []), dest],
    { timeout: 600_000 });
}

/** 10 ms RMS envelope in dB, from a mono 16 kHz decode. */
async function envelope(file: string, leftOnly = false): Promise<Float64Array> {
  const { stdout } = await exec(FFMPEG, ["-loglevel", "error", "-i", file,
    ...(leftOnly ? ["-af", "pan=mono|c0=c0"] : ["-ac", "1"]), "-ar", "16000",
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

/**
 * The lag, in 10 ms frames, at which `b` best matches `a`.
 *
 * Each envelope is floored at -60 dB and centred first. Raw, a recording with
 * runs of digital silence (-100 dB, the log's own floor) was matched on those
 * runs rather than the voice, since a re-encode lays faint noise over them:
 * Quraysh (41s, 3.3s of digital zero) read -300 ms, the search's limit, for a
 * copy that lines up exactly, and the same against a copy delayed 120 ms. It
 * refused 14 short surahs on the Dec 1 2026 --mono run. Floored and centred,
 * both clips read 0 ms and the delayed copies +120 ms, short and long alike.
 */
function bestLag(rawA: Float64Array, rawB: Float64Array, maxLag = 30): number {
  const prep = (x: Float64Array) => {
    const y = x.map((v) => Math.max(v, -60));
    const mean = y.reduce((s, v) => s + v, 0) / (y.length || 1);
    return y.map((v) => v - mean);
  };
  const a = prep(rawA), b = prep(rawB);
  const n = Math.min(a.length, b.length) - maxLag;
  let best = 0, bestScore = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = maxLag; i < n; i++) s += a[i] * b[i + lag];
    if (s > bestScore) { bestScore = s; best = lag; }
  }
  return best;
}

/**
 * Whether the right channel is ± the left all through, with some of it
 * flipped. Judged in 2s windows: Hassan Saleh's flipped files read -1.00,
 * his good ones +1.00, a real stereo mix (his Al-Furqan) 0.77, so a voiced
 * window counts at |r| of 0.95 or more. At most 1% may read less, for the
 * window a file flips in (Al-Mu'minun at 188s, Ash-Shura at 520s) and a
 * quiet fade (Al-Mu'minun 1156s, -0.971).
 */
async function rightIsFlippedLeft(file: string): Promise<boolean> {
  const { stdout } = await exec(FFMPEG, ["-loglevel", "error", "-i", file, "-ac", "2", "-ar", "8000",
    "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 1 << 30 });
  const buf = stdout as unknown as Buffer;
  const frames = Math.floor(buf.length / 4);
  const win = 8000 * 2;
  let voiced = 0, unclear = 0, flipped = 0;
  for (let start = 0; start + win <= frames; start += win) {
    let ll = 0, rr = 0, lr = 0;
    for (let i = start; i < start + win; i++) {
      const l = buf.readInt16LE(i * 4), r = buf.readInt16LE(i * 4 + 2);
      ll += l * l; rr += r * r; lr += l * r;
    }
    if (Math.sqrt(ll / win) < 30) continue; // silence says nothing
    voiced++;
    const corr = lr / Math.sqrt(ll * rr || 1);
    if (Math.abs(corr) < 0.95) unclear++;
    else if (corr < 0) flipped++;
  }
  return voiced > 0 && flipped > 0 && unclear <= voiced * 0.01;
}

/** The decoded length of each file converted this run, by the address it came from. */
const converted = new Map<string, number>();
/** Where each converted file sits on disk this run, by the address it came from. */
const convertedFile = new Map<string, string>();

async function convert(url: string, dir: string, apply: boolean): Promise<string> {
  const src = path.join(dir, `src-${randomUUID()}.mp3`);
  const dest = path.join(dir, `cbr-${randomUUID()}.mp3`);
  await fetchTo(url, src);
  const bitrate = await conversionFor(src, MONO);
  if (!bitrate) {
    console.log(MONO ? `  under 128k or not mp3, left as it is: ${url}` : `  already constant bitrate: ${url}`);
    return url;
  }
  if (LEFT && !(await rightIsFlippedLeft(src))) {
    throw new Error("--left: the right channel is not the left flipped all the way through; nothing written");
  }
  await toCbr(src, dest, bitrate, MONO);
  const [a, b] = await Promise.all([envelope(src, LEFT), envelope(dest)]);
  const lagMs = bestLag(a, b) * 10;
  const lengthMs = Math.abs(a.length - b.length) * 10;
  const [srcSize, destSize] = await Promise.all([fs.stat(src), fs.stat(dest)]);
  console.log(`  ${url}\n    at ${bitrate}: offset ${lagMs} ms, length differs ${lengthMs} ms, ` +
    `${(srcSize.size / 1e6).toFixed(2)} MB -> ${(destSize.size / 1e6).toFixed(2)} MB`);
  if (Math.abs(lagMs) > 10 || lengthMs > 50) throw new Error("re-encode does not line up; nothing written");
  // And the copy has to be what the source was not: the same all the way through.
  // Under --mono, by every frame ffprobe reads rather than the sampled survey:
  // the survey took a false frame header inside Ar-Rum's 96k copy for a 160k
  // frame ("frames at 96, 160 kbps") though all 67,751 frames were 313/314
  // bytes, the count its Info tag gives (Dec 1 2026).
  if (MONO ? !(await everyFrameSameSize(dest)) : await conversionFor(dest)) {
    throw new Error("the re-encode is not constant bitrate either; nothing written");
  }
  converted.set(url, await decodedDuration(dest));
  convertedFile.set(url, dest);
  if (!apply) return url;
  const key = `audio/${randomUUID()}.mp3`;
  return putObject(key, await fs.readFile(dest), "audio/mpeg");
}

async function main() {
  const [trackId] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const apply = process.argv.includes("--apply");
  const adopt = process.argv.includes("--adopt");
  if (!trackId) throw new Error("usage: tsx scripts/cbr-convert.ts <trackId> [--adopt] [--mono] [--left] [--apply]");
  if (LEFT && !(adopt && MONO)) throw new Error("--left goes with --adopt --mono");
  const track = await prisma.track.findUniqueOrThrow({
    where: { id: trackId },
    select: { title: true, audioUrl: true, originalAudioUrl: true, durationSeconds: true, loudnessLufs: true },
  });
  const streamed = !storageKeyFor(track.audioUrl);
  if (streamed && !adopt) {
    throw new Error("not one of our stored files (--adopt keeps a corrected copy of a streamed one)");
  }
  if (!streamed && adopt) throw new Error("already one of our stored files; --adopt is for a streamed one");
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
    // A streamed file's stored length was its head's reading, which is the
    // thing that was wrong; the copy's is its decode.
    const length = streamed ? converted.get(track.audioUrl) : undefined;
    if (length !== undefined) {
      console.log(`    length ${length.toFixed(1)}s (stored as ${track.durationSeconds}s)`);
    }
    // What plays changed, so what levels it is measured again, on the new file.
    const played = MONO ? convertedFile.get(track.audioUrl) : undefined;
    const loudness = played ? await measureLoudness(played) : null;
    if (played) console.log(`    loudness ${track.loudnessLufs} -> ${loudness?.lufs ?? "unmeasured"} LUFS`);
    if (played && !loudness) throw new Error("the new file's loudness could not be measured; nothing written");
    if (!apply || audioUrl === track.audioUrl) return;
    await prisma.track.update({
      where: { id: trackId },
      data: {
        audioUrl,
        originalAudioUrl,
        ...(loudness ? { loudnessLufs: loudness.lufs, truePeakDb: loudness.truePeakDb } : {}),
        ...(length !== undefined ? { durationSeconds: Math.round(length) } : {}),
      },
    });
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
