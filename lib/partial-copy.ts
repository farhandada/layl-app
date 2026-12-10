/**
 * `partialMp3` (lib/partial-audio.ts) against a real address: a stored file
 * by key with ranged GETs, anything else (mp3quran, archive.org) with Range
 * requests. Written to a temp file the same shape `localCopy` gives, so a
 * caller falls back to `localCopy` on any refusal and nothing downstream
 * knows which it got.
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { batched, partialMp3 } from "@/lib/partial-audio";
import type { RangeReader } from "@/lib/mp3-length";
import { getObject, storageKeyFor } from "@/lib/storage";

/** One Range request's bound: a few hundred KB, so a minute is a stall. */
const RANGE_TIMEOUT_MS = 60_000;

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Reads ranges of `url`; throws where the server won't serve a range. */
export function rangeReader(url: string): RangeReader {
  const key = storageKeyFor(url);
  if (key) {
    return async (from, to) => {
      const object = await getObject(key, { start: from, end: to });
      if (!object) throw new Error(`couldn't read ${key} from storage`);
      return { bytes: await bytesOf(object.stream), size: object.size };
    };
  }
  // mp3quran answers its server names with a redirect to its CDN: followed
  // once, then asked directly.
  let target = url;
  return async (from, to) => {
    const res = await fetch(target, {
      headers: { Range: `bytes=${from}-${to}` },
      redirect: "follow",
      signal: AbortSignal.timeout(RANGE_TIMEOUT_MS),
    });
    if (res.status !== 206) {
      await res.body?.cancel();
      throw new Error(`asked for a range, got ${res.status}`);
    }
    target = res.url || target;
    const size = Number(res.headers.get("content-range")?.split("/")[1]);
    if (!Number.isFinite(size) || size <= 0) throw new Error("no size in the range answer");
    return { bytes: new Uint8Array(await res.arrayBuffer()), size };
  };
}

export type PartialCopy =
  | { filePath: string; cleanup: () => Promise<void>; fetchedBytes: number; sizeBytes: number }
  | { reason: string };

/** The recording at `url`, real only around `windows` (seconds), on local disk. */
export async function partialCopy(url: string, windows: [number, number][]): Promise<PartialCopy> {
  let made;
  try {
    made = await partialMp3(rangeReader(url), windows);
  } catch (err) {
    return { reason: err instanceof Error ? err.message : String(err) };
  }
  if (!made.ok) return { reason: made.reason };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "quran-align-"));
  const filePath = path.join(dir, "audio.mp3");
  const cleanup = () => fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  try {
    const fh = await fs.open(filePath, "w");
    try {
      for (const piece of batched(made.pieces())) await fh.write(piece);
    } finally {
      await fh.close();
    }
  } catch (err) {
    await cleanup();
    return { reason: err instanceof Error ? err.message : String(err) };
  }
  return { filePath, cleanup, fetchedBytes: made.fetchedBytes, sizeBytes: made.sizeBytes };
}
