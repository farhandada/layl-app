/**
 * The two requests a clip's audio is made of, shared by both ways of playing
 * one (lib/clip-audio.ts, lib/clip-stream.ts). Browser only.
 */
import { HEAD_BYTES, readHead, type Mp3Head } from "@/lib/clip-bytes";
import { note } from "@/lib/clip-diag";

/** Enough of an address to tell hosts and files apart on the panel. */
const short = (url: string) => url.replace(/^https?:\/\//, "").slice(0, 44);

const heads = new Map<string, Promise<Mp3Head | null>>();

/** Bytes `from` up to `to` of a file, or null when the host won't give a range. */
export async function rangeOf(url: string, from: number, to: number, signal?: AbortSignal): Promise<Uint8Array | null> {
  const res = await rangeResponse(url, from, to, signal);
  return res ? new Uint8Array(await res.arrayBuffer()) : null;
}

/**
 * Where a file really is, once asking for it has been redirected. Later
 * requests go straight there.
 *
 * Not an economy. mp3quran began answering serverN.mp3quran.net with a 301
 * to cdn.mp3quran.net in Nov 2026, and the owner's iPhone does not carry a
 * Range header across a redirect to another host: the CDN was asked for the
 * whole recitation and sent it (200), so every mp3quran passage — most of
 * the library — was "not cuttable" and played by seeking the whole file,
 * with the page stalled ~0.7s on each swipe that changed element. The iOS
 * Simulator and Playwright's WebKit keep the header, so only the phone's own
 * panel showed it ("range refused: 200 after a redirect"). Asked directly,
 * the address a redirect led to gives the range. `pnpm test:clip-redirect`.
 */
const moved = new Map<string, string>();

/** The same, as a response still arriving, for reading as it comes. */
export async function rangeResponse(url: string, from: number, to: number, signal?: AbortSignal): Promise<Response | null> {
  const ask = (at: string) => fetch(at, { headers: { Range: `bytes=${from}-${to - 1}` }, signal });
  let res = await ask(moved.get(url) ?? url);
  if (res.redirected && res.url && !moved.has(url)) {
    moved.set(url, res.url);
    if (res.status === 200) {
      // The range was lost on the way: not read (it is the whole
      // recitation), and asked again where it ended up.
      void res.body?.cancel();
      note(`  range lost in a redirect, asking ${short(res.url)}`);
      res = await ask(res.url);
    }
  }
  // 200 is a host ignoring the Range and sending the whole recitation: not
  // read, or a "small" clip would cost a hundred megabytes.
  if (res.status !== 206) {
    note(`  range refused: ${res.status}${res.redirected ? " after a redirect" : ""}, ${res.headers.get("content-type") ?? "no type"}, ${short(url)}`);
    void res.body?.cancel();
    return null;
  }
  return res;
}

/** A file's head, read once: null when it can't be cut by bytes. */
export function headOf(url: string): Promise<Mp3Head | null> {
  let head = heads.get(url);
  if (!head) {
    // Why a file can't be cut is said on the panel, each way it can happen:
    // the owner's phone refused every mp3quran recitation (Nov 2026) while
    // the same requests succeeded in the Simulator and in Playwright, and
    // "not cuttable" alone left nothing to go on.
    head = (async () => {
      const first = await rangeOf(url, 0, HEAD_BYTES);
      if (!first) return null;
      let read = readHead(first);
      let seen = first;
      if (read && "skipTo" in read) {
        const next = await rangeOf(url, read.skipTo, read.skipTo + HEAD_BYTES);
        read = next ? readHead(next, read.skipTo) : null;
        if (next) seen = next;
      }
      if (read && !("skipTo" in read)) return read;
      const hex = [...seen.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
      const text = new TextDecoder("latin1").decode(seen.slice(0, 4000));
      note(`  head unreadable: ${seen.length} B, starts ${hex}${text.includes("Xing") ? ", Xing (VBR)" : ""}, ${short(url)}`);
      return null;
    })().catch((err) => {
      note(`  head fetch threw: ${String((err as Error)?.name)} ${String((err as Error)?.message)}, ${short(url)}`);
      return null;
    });
    heads.set(url, head);
  }
  return head;
}
