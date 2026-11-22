/**
 * A clip as its own small piece of audio: the bytes of a recitation that hold
 * one passage, fetched with a Range request and played as a file of their
 * own. Pure, and free of DOM and Node imports — the feed runs it in the
 * browser and `pnpm test:clip-bytes` runs it against ffmpeg.
 *
 * **Why.** A clip was first played by pointing an `<audio>` at the whole
 * recitation and seeking: a connection, the file's head, then a second
 * request at the seek point, all after the swipe — and on an iPhone nothing
 * is buffered until play() is called, so loading the next one "early" loaded
 * nothing. The owner's words were "it could be much, much faster" (Nov 2026).
 * Bytes can be fetched before anybody taps anything: a 40-second passage is
 * 300 KB to 1 MB, and once it is in memory, playing it is instant.
 *
 * **Why it is allowed.** Stored files are constant-bitrate MP3 (CLAUDE.md,
 * the CBR note), and in a CBR file time is bytes: second `t` begins at
 * `firstAudio + t × bitrate / 8`. An MP3 is a run of self-contained frames,
 * so any run of them cut out of the middle is a playable MP3. Nothing is
 * re-encoded and nothing is stored; these are the archive's own bytes.
 *
 * **Where it is refused.** A file whose head says `Xing` is variable bitrate
 * and time is not bytes there; a head that can't be read is not guessed at.
 * Either way the feed falls back to seeking the whole file, which is slower
 * and right.
 */

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
/** By the header's version bits: 3 is MPEG-1, 2 is MPEG-2, 0 is MPEG-2.5. */
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000],
};

/** How much of a file's start is asked for to read its head. */
export const HEAD_BYTES = 16384;
/**
 * Audio taken before the passage, and so heard before it: a cut is played
 * from its own first byte, never sought into. It was 0.35s with playback
 * placed past it by a seek, and on the owner's iPhone that "glitched" (Nov
 * 2026): iOS does not seek exactly in an MP3 with no index, the feed saw the
 * clock short of the passage and sought again, every frame. Nothing here may
 * depend on a seek landing where it was asked to — except a seek to zero,
 * which every decoder can do. So the lead is only what the first frames of a
 * cut need (they can lean on bytes before it, MP3's bit reservoir, and
 * decode as silence), and short enough to sit inside the breath before an
 * ayah: served starts are already 0.12s early.
 */
export const LEAD_SECONDS = 0.1;
/** Audio taken after it, so the last word is whole before the loop. */
export const TAIL_SECONDS = 0.25;
/**
 * What a decoder drops from the front of a file that carries an Info tag:
 * the encoder's delay, 1105 samples for LAME at 44.1 kHz. The stored ayah
 * times were measured on audio decoded that way, so second 0 of them is this
 * far into the first audio frame. A cut has no tag, and nothing is dropped.
 */
export const TAGGED_DELAY_SECONDS = 1105 / 44100;

export type Mp3Head = {
  /** File offset of the first frame that holds audio. */
  firstAudio: number;
  bytesPerSecond: number;
  /** Whether the file opened with an Info frame (constant bitrate, tagged). */
  tagged: boolean;
};

export type Frame = {
  length: number;
  bitrateIndex: number;
  version: number;
  sampleRateIndex: number;
  seconds: number;
  /** Bits a second, and samples a second: what lib/mp3-length.ts measures by. */
  bitrate: number;
  sampleRate: number;
};

/** The frame starting at `i`, or null when those four bytes aren't a header. */
export function frameAt(b: Uint8Array, i: number): Frame | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 3;
  const layer = (b[i + 1] >> 1) & 3;
  const bitrateIndex = b[i + 2] >> 4;
  const sampleRateIndex = (b[i + 2] >> 2) & 3;
  const padding = (b[i + 2] >> 1) & 1;
  // Layer III only, and none of the reserved values.
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) return null;
  const bitrate = (version === 3 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex] * 1000;
  const sampleRate = SAMPLE_RATES[version][sampleRateIndex];
  const length = Math.floor(((version === 3 ? 144 : 72) * bitrate) / sampleRate) + padding;
  // Layer III holds 1152 samples a frame in MPEG-1 and 576 in MPEG-2/2.5.
  return {
    length,
    bitrateIndex,
    version,
    sampleRateIndex,
    seconds: (version === 3 ? 1152 : 576) / sampleRate,
    bitrate,
    sampleRate,
  };
}

/**
 * The first position at or after `from` where a frame starts and another of
 * the same kind follows it. One header's worth of bits turns up by chance in
 * audio data; two a frame apart does not.
 */
export function findFrame(b: Uint8Array, from = 0): number {
  for (let i = from; i + 4 <= b.length; i++) {
    const f = frameAt(b, i);
    if (!f) continue;
    const next = frameAt(b, i + f.length);
    if (next && next.version === f.version && next.sampleRateIndex === f.sampleRateIndex) return i;
  }
  return -1;
}

/**
 * Reads a file's head. `{ skipTo }` means the bytes given are all tag (cover
 * art in an ID3 block can run to hundreds of KB) and the head starts there.
 */
export function readHead(b: Uint8Array, base = 0): Mp3Head | { skipTo: number } | null {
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
  const second = frameAt(b, at + first.length);
  const bitrate = (first.version === 3 ? BITRATES_V1 : BITRATES_V2)[first.bitrateIndex] * 1000;

  const within = (tag: string) => {
    const end = Math.min(b.length, at + first.length);
    for (let k = at + 4; k + 4 <= end; k++) {
      if (b[k] === tag.charCodeAt(0) && b[k + 1] === tag.charCodeAt(1) && b[k + 2] === tag.charCodeAt(2) && b[k + 3] === tag.charCodeAt(3)) return true;
    }
    return false;
  };
  if (within("Xing")) return null; // variable bitrate: time is not bytes
  const tagged = within("Info");
  // Untagged and the second frame at another rate: variable bitrate with no
  // tag to say so.
  if (!tagged && second && second.bitrateIndex !== first.bitrateIndex) return null;
  // A tagged file's own bitrate is its audio frames', not the tag frame's.
  const audio = tagged && second ? second : first;
  const audioBitrate = (audio.version === 3 ? BITRATES_V1 : BITRATES_V2)[audio.bitrateIndex] * 1000;
  return {
    firstAudio: base + at + (tagged ? first.length : 0),
    bytesPerSecond: (tagged ? audioBitrate : bitrate) / 8,
    tagged,
  };
}

/** The bytes to ask for to hold `startSeconds`–`endSeconds` of the file. */
export function clipRange(head: Mp3Head, startSeconds: number, endSeconds: number): { from: number; to: number } {
  const delay = head.tagged ? TAGGED_DELAY_SECONDS : 0;
  const byteAt = (t: number) => head.firstAudio + Math.floor(Math.max(0, t + delay) * head.bytesPerSecond);
  return { from: byteAt(startSeconds - LEAD_SECONDS), to: byteAt(endSeconds + TAIL_SECONDS) + 2000 };
}

/**
 * Trims fetched bytes to start on a frame, and says where in the recitation
 * the cut's own second 0 is: `offsetSeconds` is what to add to the cut's
 * clock to get the recitation's.
 */
export function cutClip(
  head: Mp3Head,
  bytes: Uint8Array,
  from: number,
): { audio: Uint8Array; offsetSeconds: number } | null {
  const at = findFrame(bytes);
  if (at < 0) return null;
  const delay = head.tagged ? TAGGED_DELAY_SECONDS : 0;
  return {
    audio: bytes.subarray(at),
    offsetSeconds: (from + at - head.firstAudio) / head.bytesPerSecond - delay,
  };
}

/**
 * How far whole frames run from `from`, which must be the start of one, and
 * how much audio that is. Stops at the first frame that isn't all there, so
 * what is left over can wait for the bytes that complete it: a passage is
 * streamed in pieces (lib/clip-stream.ts) and only whole frames are ever
 * handed to the decoder, which is what lets pieces of different passages be
 * appended in any order.
 */
export function wholeFrames(b: Uint8Array, from = 0): { end: number; seconds: number } {
  let i = from;
  let seconds = 0;
  for (;;) {
    const f = frameAt(b, i);
    if (!f || i + f.length > b.length) break;
    i += f.length;
    seconds += f.seconds;
  }
  return { end: i, seconds };
}
