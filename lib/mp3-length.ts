/**
 * How long an MP3 really is, from a few thousand of its bytes.
 *
 * Pure, and free of Node and DOM imports: `pnpm lengths:check` feeds it bytes
 * fetched by Range, `pnpm test:mp3-length` bytes of files it made.
 *
 * **Why this exists.** `Track.durationSeconds` was never measured for a
 * streamed recitation. It is ffprobe's reading of the file's head
 * (`pnpm durations:backfill`), or whatever the phone's `audio.duration` said
 * the first time somebody played it (`/api/plays`) — and both of those are
 * the same guess: the size of the file divided by the bitrate of its first
 * frame. On Nov 21 2026 that guess was found wrong by half on Maher Al
 * Meaqli's Al-Insan, which opens with 177 frames at 128 kbps and holds
 * 11,330 at 192: 449 seconds claimed, 300.6 of audio. It surfaced as a false
 * finding — a seek to "298s" in that file, placed by the same guess, landed
 * somewhere else in the surah, and what was heard there was written down as
 * recitation after the surah's end.
 *
 * **How.** In a constant-bitrate MP3, time is bytes: a frame of B bits a
 * second at any sample rate is on average B/8 bytes a second long, padding
 * included. So the length is the audio's bytes × 8 / B — *if* B is the same
 * all the way through, which is the thing a head cannot say. Frames are read
 * at points spread across the file (`sampleAt`); where they all agree the
 * arithmetic is exact to a frame or two, and where they don't (a head at
 * another rate, a variable-bitrate file) the answer is "decode it", not a
 * closer guess.
 *
 * Never by seeking to a time. That is the guess again.
 */
import { findFrame, frameAt } from "@/lib/clip-bytes";

/** What the start of a file says about itself. */
export type HeadFacts = {
  /** Offset of the first frame: past any ID3v2 block, cover art included. */
  firstFrame: number;
  /** Its bitrate, in bits a second: what a player sizes the file by. */
  bitrate: number;
  sampleRate: number;
  /** "Xing" is variable bitrate, "Info" constant; null is no tag frame. */
  tag: "Xing" | "Info" | null;
  /** The tag's own count of audio frames, where it gives one. */
  taggedFrames: number | null;
  /** Seconds a frame holds: 1152 samples in MPEG-1, 576 in MPEG-2. */
  frameSeconds: number;
  /** Bytes the first frame takes, which is all a tag frame is. */
  firstFrameBytes: number;
};

/**
 * Reads a file's head. `{ skipTo }` means the bytes given are all ID3 (cover
 * art runs to hundreds of KB) and the head starts there; null means no frame
 * could be found in them.
 */
export function headFacts(b: Uint8Array, base = 0): HeadFacts | { skipTo: number } | null {
  let i = 0;
  if (base === 0 && b.length > 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    const end = size + 10 + (b[5] & 0x10 ? 10 : 0);
    if (end + 2000 > b.length) return { skipTo: end };
    i = end;
  }
  const at = findFrame(b, i);
  if (at < 0) return null;
  const first = frameAt(b, at)!;

  let tag: HeadFacts["tag"] = null;
  let taggedFrames: number | null = null;
  const end = Math.min(b.length - 12, at + first.length);
  for (let k = at + 4; k < end; k++) {
    const word = String.fromCharCode(b[k], b[k + 1], b[k + 2], b[k + 3]);
    if (word !== "Xing" && word !== "Info") continue;
    tag = word;
    // Flags, then the frame count when bit 0 says it is there.
    if (b[k + 7] & 1) {
      taggedFrames = ((b[k + 8] << 24) | (b[k + 9] << 16) | (b[k + 10] << 8) | b[k + 11]) >>> 0;
    }
    break;
  }
  return {
    firstFrame: base + at,
    bitrate: first.bitrate,
    sampleRate: first.sampleRate,
    tag,
    taggedFrames,
    frameSeconds: first.seconds,
    firstFrameBytes: first.length,
  };
}

/** The kinds of frame found in a run of bytes from the middle of a file. */
export type Sampled = { bitrate: number; sampleRate: number; frames: number };

/**
 * Every whole frame from the first that can be found in `b`, counted by kind.
 *
 * A sample starts wherever its Range request happened to land, so the first
 * frame is found the way a cut is (`findFrame`: a header with another of the
 * same kind a frame's length on), and the walk stops at the first position
 * that isn't one.
 *
 * **The frame the scan lands on is walked past, not counted.** It is the one
 * frame that can be a false sync: four bytes of audio data that read as a
 * header, whose length happens to end on a real frame, so the check above
 * passes it. Every frame after it is reached from the one before. Ar-Rum's
 * 96k mono re-encode (Dec 1 2026) had `ff fb a1 9a` — 160 kbps, 522 bytes —
 * 208 bytes before its 0.66 sample's first real frame, landing on the next:
 * the survey said "frames at 96, 160 kbps" of a file ffprobe read as 67,751
 * frames of 313/314 bytes. A stretch holds at least two frames even at
 * 320 kbps (`SAMPLE_BYTES`), so one fewer still leaves something to count.
 */
export function sampleAt(b: Uint8Array): Sampled[] {
  const kinds = new Map<string, Sampled>();
  let i = findFrame(b);
  let entry = true;
  while (i >= 0) {
    const f = frameAt(b, i);
    if (!f || i + f.length > b.length) break;
    if (!entry) {
      const key = `${f.bitrate}/${f.sampleRate}`;
      const seen = kinds.get(key) ?? { bitrate: f.bitrate, sampleRate: f.sampleRate, frames: 0 };
      seen.frames++;
      kinds.set(key, seen);
    }
    entry = false;
    i += f.length;
  }
  return [...kinds.values()];
}

/** Bytes an ID3v1 block takes off the end of a file: 128, or none. */
export function trailingTagBytes(tail: Uint8Array): number {
  const at = tail.length - 128;
  return at >= 0 && tail[at] === 0x54 && tail[at + 1] === 0x41 && tail[at + 2] === 0x47 ? 128 : 0;
}

export type Measured =
  | {
      /** Every sample agreed with the head: the arithmetic is the length. */
      kind: "constant";
      seconds: number;
      bitrate: number;
    }
  | {
      /**
       * The samples agree with each other and not with the head. `seconds` is
       * the body's arithmetic and is close, not exact: the head's stretch is
       * counted at the body's rate. `claimedSeconds` is the head's own.
       */
      kind: "head-differs";
      seconds: number;
      bitrate: number;
      headBitrate: number;
    }
  | { kind: "variable"; reason: string };

/**
 * A file's length from its head, samples from across it, and its size.
 *
 * `claimedSeconds` beside it is what the file's head would have a player
 * believe, which is the figure that was being stored.
 */
export function measureLength(
  head: HeadFacts,
  samples: Sampled[][],
  sizeBytes: number,
  trailingBytes: number,
): Measured {
  if (head.tag === "Xing") return { kind: "variable", reason: "the head says variable bitrate" };
  const seen = samples.flat();
  if (seen.length === 0) return { kind: "variable", reason: "no frame could be read in any sample" };
  const kinds = new Set(seen.map((s) => `${s.bitrate}/${s.sampleRate}`));
  if (kinds.size > 1) {
    return { kind: "variable", reason: `frames at ${[...new Set(seen.map((s) => s.bitrate / 1000))].join(", ")} kbps` };
  }
  if (samples.some((s) => s.length === 0)) {
    return { kind: "variable", reason: "a sample with no readable frame in it" };
  }
  const body = seen[0];
  // A tag frame is a frame of the file's own kind holding no audio.
  const tagBytes = head.tag ? head.firstFrameBytes : 0;
  const audioBytes = sizeBytes - head.firstFrame - tagBytes - trailingBytes;
  const seconds = (audioBytes * 8) / body.bitrate;
  if (body.bitrate !== head.bitrate || body.sampleRate !== head.sampleRate) {
    return { kind: "head-differs", seconds, bitrate: body.bitrate, headBitrate: head.bitrate };
  }
  return { kind: "constant", seconds, bitrate: body.bitrate };
}

/** Reads `from`–`to` (inclusive) of a file, and says how big the file is. */
export type RangeReader = (from: number, to: number) => Promise<{ bytes: Uint8Array; size: number }>;

/** How much of a file's start is asked for first; more follows if it is all cover art. */
export const HEAD_BYTES = 16_384;
/** One stretch from the middle: about ten frames at 128 kbps, five at 320. */
export const SAMPLE_BYTES = 4_096;
/**
 * Where in the file the stretches are taken, as shares of its size. Eight,
 * unevenly spaced on purpose: a file made of two encodes joined halfway is
 * the case evenly spaced points are most likely to straddle and miss.
 */
export const SAMPLE_POINTS = [0.03, 0.11, 0.24, 0.37, 0.52, 0.66, 0.81, 0.93];

export type Survey = {
  sizeBytes: number;
  head: HeadFacts;
  measured: Measured;
  /** What the head would have a player believe (`claimedSeconds`). */
  claimed: number;
};

/**
 * A file's length from about 50 KB of it: the head, eight stretches from
 * across it and the last 128 bytes, read through `read` — a Range request
 * for a file somewhere else, a slice for one in memory. By byte offset,
 * never by time. Null when the head holds no frame.
 */
export async function surveyLength(read: RangeReader): Promise<Survey | null> {
  let first = await read(0, HEAD_BYTES - 1);
  let head = headFacts(first.bytes);
  if (head && "skipTo" in head) {
    const skipTo = head.skipTo;
    first = await read(skipTo, skipTo + HEAD_BYTES - 1);
    head = headFacts(first.bytes, skipTo);
  }
  if (!head || "skipTo" in head) return null;
  const size = first.size;

  const samples: Sampled[][] = [];
  for (const share of SAMPLE_POINTS) {
    const from = Math.max(head.firstFrame, Math.floor(size * share));
    samples.push(sampleAt((await read(from, Math.min(size - 1, from + SAMPLE_BYTES - 1))).bytes));
  }
  const tail = await read(Math.max(0, size - 128), size - 1);
  return {
    sizeBytes: size,
    head,
    measured: measureLength(head, samples, size, trailingTagBytes(tail.bytes)),
    claimed: claimedSeconds(head, size),
  };
}

/**
 * What the head alone makes of the file's length: its tag's frame count if
 * it has one, else size over the first frame's bitrate. ffprobe's answer for
 * an untagged file, and near enough a browser's.
 */
export function claimedSeconds(head: HeadFacts, sizeBytes: number): number {
  if (head.taggedFrames) return head.taggedFrames * head.frameSeconds;
  return ((sizeBytes - head.firstFrame) * 8) / head.bitrate;
}
