/**
 * The two requests a clip's audio is made of, shared by both ways of playing
 * one (lib/clip-audio.ts, lib/clip-stream.ts). Browser only.
 */
import { HEAD_BYTES, readHead, type Mp3Head } from "@/lib/clip-bytes";

const heads = new Map<string, Promise<Mp3Head | null>>();

/** Bytes `from` up to `to` of a file, or null when the host won't give a range. */
export async function rangeOf(url: string, from: number, to: number, signal?: AbortSignal): Promise<Uint8Array | null> {
  const res = await rangeResponse(url, from, to, signal);
  return res ? new Uint8Array(await res.arrayBuffer()) : null;
}

/** The same, as a response still arriving, for reading as it comes. */
export async function rangeResponse(url: string, from: number, to: number, signal?: AbortSignal): Promise<Response | null> {
  const res = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` }, signal });
  // 200 is a host ignoring the Range and sending the whole recitation: not
  // read, or a "small" clip would cost a hundred megabytes.
  if (res.status !== 206) {
    void res.body?.cancel();
    return null;
  }
  return res;
}

/** A file's head, read once: null when it can't be cut by bytes. */
export function headOf(url: string): Promise<Mp3Head | null> {
  let head = heads.get(url);
  if (!head) {
    head = (async () => {
      const first = await rangeOf(url, 0, HEAD_BYTES);
      if (!first) return null;
      let read = readHead(first);
      if (read && "skipTo" in read) {
        const next = await rangeOf(url, read.skipTo, read.skipTo + HEAD_BYTES);
        read = next ? readHead(next, read.skipTo) : null;
      }
      return read && !("skipTo" in read) ? read : null;
    })().catch(() => null);
    heads.set(url, head);
  }
  return head;
}
