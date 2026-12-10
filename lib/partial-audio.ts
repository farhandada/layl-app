/**
 * A recitation fetched only where it will be listened to: the frames around
 * the moments asked for, real, and every other frame silent, in a file with
 * exactly as many frames as the original. Decoded, each window asked for is
 * the original's own samples at the original's own times.
 *
 * **Why.** `pnpm words:measure --refused` reads a few ayat of each recording
 * (the ones that light whole), and fetched every recording whole to do it:
 * on Dec 9 2026 a rerun spent ~2 of every 4-5 minutes downloading, at the
 * ~200 KB/s this Mac gets, for windows that are a few percent of each file.
 *
 * **Why it is allowed.** The same reason a Discover clip is (lib/clip-bytes.ts):
 * in a constant-bitrate MP3, time is bytes. Frame k starts at
 * `firstFrame + k × frameBytes` give or take a byte of padding, and every
 * frame holds the same number of samples, so a frame's place in time is its
 * index. Here nothing is guessed from a time: each run of fetched frames
 * finds its first header in the bytes, takes its index from where it sits,
 * and every frame walked after it must sit where its index says (±2 bytes),
 * or the whole file is fetched instead. The silent frames put in between keep
 * every later frame at its index, so the decoder's clock is the original's.
 *
 * **What is not the original.** The first frame or two of each fetched run
 * can lean on bytes before it (the bit reservoir), which are silence here,
 * so they decode as noise; and the decoder's overlap carries silence into
 * them. `MARGIN_SECONDS` of real audio is fetched before and after each
 * window so that happens outside it. `pnpm test:partial-audio` decodes the
 * two files with the measurer's own ffmpeg command and holds every sample in
 * every window equal.
 *
 * **Where it is refused** (the caller fetches the whole file): a head that
 * says `Xing` or can't be read, samples across the file at more than one
 * bitrate (`surveyLength`), a frame not where its index says, a tag whose
 * frame count disagrees with the frames counted.
 */
import { findFrame, frameAt } from "@/lib/clip-bytes";
import { surveyLength, trailingTagBytes, type RangeReader } from "@/lib/mp3-length";

/** Real audio kept either side of each window: covers the reservoir and the decoder's overlap many times over. */
export const MARGIN_SECONDS = 2;
/** Windows closer than this are fetched as one run: a request costs more than a few seconds of bytes. */
export const JOIN_SECONDS = 20;
/** How far a frame may sit from `firstFrame + k × frameBytes` (padding rounds within one byte). */
const SLACK_BYTES = 2;
/** Read either side of a run's estimated bytes, so its first and last frames are certainly inside. */
const EDGE_BYTES = 4096;

export type Partial =
  | {
      ok: true;
      /** The file, in order: written piece by piece, never held whole (an Al-Baqarah is 100+ MB). */
      pieces: () => Iterable<Uint8Array>;
      fetchedBytes: number;
      sizeBytes: number;
    }
  | { ok: false; reason: string };

/**
 * The file `read` reads, real only around `windows` ([from, to] seconds of
 * the decoded audio), or why it can't be made that way.
 */
export async function partialMp3(read: RangeReader, windows: [number, number][]): Promise<Partial> {
  let fetched = 0;
  const counted: RangeReader = async (from, to) => {
    const r = await read(from, to);
    fetched += r.bytes.length;
    return r;
  };
  const survey = await surveyLength(counted);
  if (!survey) return { ok: false, reason: "no frame in the head" };
  if (survey.measured.kind !== "constant") {
    return { ok: false, reason: survey.measured.kind === "variable" ? survey.measured.reason : "the head is at another bitrate" };
  }
  const { head, sizeBytes } = survey;
  const frameBytes = (head.frameSeconds * head.bitrate) / 8;
  const at = (k: number) => head.firstFrame + k * frameBytes;
  const fs = head.frameSeconds;
  // Frame 0 is the tag frame where there is one; audio starts at frame 1.
  const audioFrom = head.tag ? 1 : 0;

  // The last frame: walked to from a run near the end, so the count is
  // frames that exist, not arithmetic.
  const tail = await counted(Math.max(head.firstFrame, sizeBytes - 2 * EDGE_BYTES), sizeBytes - 1);
  const audioEnd = sizeBytes - trailingTagBytes(tail.bytes.subarray(Math.max(0, tail.bytes.length - 128)));
  const tailRun = walk(tail.bytes, sizeBytes - tail.bytes.length, at, frameBytes, head.bitrate);
  if (typeof tailRun === "string") return { ok: false, reason: `tail: ${tailRun}` };
  let lastIndex = -1;
  for (const f of tailRun) if (f.pos + f.length <= audioEnd) lastIndex = f.index;
  if (lastIndex < 0) return { ok: false, reason: "tail: no whole frame" };
  const frames = lastIndex + 1;
  if (head.taggedFrames && head.taggedFrames !== frames && head.taggedFrames !== frames - 1) {
    return { ok: false, reason: `the tag counts ${head.taggedFrames} frames, the file holds ${frames}` };
  }

  // Runs of frames to fetch, in frame indices, joined where close.
  const runs: [number, number][] = [];
  for (const [a, b] of [...windows].sort((x, y) => x[0] - y[0])) {
    // Frame 0 always comes with the head, tag or not.
    const from = Math.max(1, Math.floor((a - MARGIN_SECONDS) / fs) + audioFrom);
    const to = Math.min(lastIndex, Math.ceil((b + MARGIN_SECONDS) / fs) + audioFrom + 1);
    if (to < from) continue;
    const prev = runs[runs.length - 1];
    if (prev && from - prev[1] <= JOIN_SECONDS / fs) prev[1] = Math.max(prev[1], to);
    else runs.push([from, to]);
  }

  // Most of a small file is cheaper whole: the survey is ~50 KB already.
  const runBytes = runs.reduce((sum, [from, to]) => sum + (to - from + 1) * frameBytes, 0);
  if (runBytes > sizeBytes / 2) return { ok: false, reason: "most of the file is needed" };

  // The head as it is (ID3, and the tag frame or first frame), byte for byte:
  // the decoder reads its delay and frame count from there.
  const headEnd = head.firstFrame + head.firstFrameBytes;
  const headBytes = (await counted(0, headEnd - 1)).bytes;
  if (headBytes.length !== headEnd) return { ok: false, reason: "short head" };

  const real = new Map<number, Uint8Array>();
  for (const [from, to] of runs) {
    const lo = Math.max(headEnd, Math.floor(at(from)) - EDGE_BYTES);
    const hi = Math.min(sizeBytes - 1, Math.ceil(at(to + 1)) + EDGE_BYTES);
    const got = await counted(lo, hi);
    const run = walk(got.bytes, lo, at, frameBytes, head.bitrate);
    if (typeof run === "string") return { ok: false, reason: `frames ${from}-${to}: ${run}` };
    for (const f of run) {
      if (f.index >= from && f.index <= to) real.set(f.index, got.bytes.subarray(f.pos - lo, f.pos - lo + f.length));
    }
    for (let k = from; k <= to; k++) if (!real.has(k)) return { ok: false, reason: `frame ${k} not found where it should be` };
  }

  // A run reaching the last frame takes the file's end as it is (a cut-short
  // last frame decodes to something, and the decoded length is the
  // measurer's clock for the last ayah).
  let end: Uint8Array = new Uint8Array(0);
  if (runs.length && runs[runs.length - 1][1] === lastIndex) {
    const last = tailRun.find((f) => f.index === lastIndex)!;
    if (last.pos + last.length < sizeBytes) end = (await counted(last.pos + last.length, sizeBytes - 1)).bytes;
  }

  const silent = silentFrame(headBytes, head.firstFrame);
  if (!silent) return { ok: false, reason: "no header to make a silent frame from" };
  function* pieces() {
    yield headBytes;
    for (let k = 1; k < frames; k++) yield real.get(k) ?? silent!;
    yield end;
  }
  return { ok: true, pieces, fetchedBytes: fetched, sizeBytes };
}

type Walked = { index: number; pos: number; length: number };

/**
 * Every frame in `b` (which starts at file offset `base`) from the first
 * real one, each given the index its offset says. A string says why not.
 */
function walk(
  b: Uint8Array,
  base: number,
  at: (k: number) => number,
  frameBytes: number,
  bitrate: number,
): Walked[] | string {
  // The first header found can be four bytes of audio that happen to read
  // as one (lib/mp3-length.ts, `sampleAt`); in a constant-bitrate file a
  // real one sits on the grid, so one off it is passed over.
  let i = findFrame(b);
  let index = 0;
  for (; i >= 0; i = findFrame(b, i + 1)) {
    index = Math.round((base + i - at(0)) / frameBytes);
    if (Math.abs(base + i - at(index)) <= SLACK_BYTES) break;
  }
  if (i < 0) return "no frame on the grid in the bytes";
  const out: Walked[] = [];
  for (let k = index; ; k++) {
    const f = frameAt(b, i);
    if (!f || i + f.length > b.length) break;
    if (f.bitrate !== bitrate) return `a frame at ${f.bitrate / 1000} kbps`;
    if (Math.abs(base + i - at(k)) > SLACK_BYTES) return `frame ${k} ${(base + i - at(k)).toFixed(1)} bytes off the grid`;
    out.push({ index: k, pos: base + i, length: f.length });
    i += f.length;
  }
  return out;
}

/**
 * A frame of the file's own kind that decodes as silence: its header with
 * padding and CRC off, then zeros (no reservoir, no granule data).
 */
function silentFrame(headBytes: Uint8Array, firstFrame: number): Uint8Array | null {
  const f = frameAt(headBytes, firstFrame);
  if (!f) return null;
  const length = f.length - ((headBytes[firstFrame + 2] >> 1) & 1);
  const out = new Uint8Array(length);
  out.set(headBytes.subarray(firstFrame, firstFrame + 4), 0);
  out[1] |= 1; // protection bit set: no CRC follows
  out[2] &= ~2; // no padding byte
  return out;
}

/** Joins `pieces` into writes of about a megabyte each. */
export function* batched(pieces: Iterable<Uint8Array>, size = 1 << 20): Iterable<Uint8Array> {
  let buf: Uint8Array[] = [];
  let n = 0;
  for (const p of pieces) {
    buf.push(p);
    n += p.length;
    if (n >= size) {
      yield concat(buf, n);
      buf = [];
      n = 0;
    }
  }
  if (n) yield concat(buf, n);
}

function concat(parts: Uint8Array[], n: number): Uint8Array {
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
