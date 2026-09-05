/**
 * Streaming a recitation to local disk, bounded.
 *
 * Its own module rather than part of `lib/align-track.ts` because that file
 * reaches Prisma and whisper, and this needs neither — which is what lets
 * `scripts/test-align-fetch.ts` stand a server up and exercise the bounds
 * without a database anywhere in the picture.
 */
/**
 * How long a download may stall, and the hard bound on the whole transfer.
 *
 * Both exist because they catch different failures, and the pair was bought
 * with six hours. During the Sep 2026 backfill a single 16m18s recitation
 * stalled mid-transfer and was not abandoned at all — `fetch` was called with
 * no signal and the pipeline with no timeout — so it sat for 5h49m and then
 * handed whisper a truncated file, which failed to decode. The run reported
 * "transcription failed", which is the wrong end of the problem entirely.
 *
 * A stall timer rather than a total alone, because a whole-surah Al-Baqarah is
 * over 100MB and a slow but *moving* download is fine on a home connection.
 * What is never fine is bytes having stopped arriving. The total is the
 * backstop for a transfer that trickles indefinitely without ever going quiet
 * for a whole minute.
 */
const FETCH_STALL_MS = 60_000;
const FETCH_TOTAL_MS = 30 * 60_000;

export type FetchOutcome = { ok: true } | { ok: false; reason: string };

/**
 * Streams a URL to a file, bounded, and says what went wrong if it didn't.
 *
 * Exported for `scripts/test-align-fetch.ts`, which is the only way to prove
 * the bounds fire: they need a server that goes quiet mid-response, and
 * nothing in the real library does that on demand.
 */
export async function fetchToFile(
  url: string,
  filePath: string,
  // Overridable only so the test can prove the bounds fire in under a second
  // instead of waiting out a real minute. Production never passes these.
  bounds: { stallMs?: number; totalMs?: number } = {},
): Promise<FetchOutcome> {
  const stallMs = bounds.stallMs ?? FETCH_STALL_MS;
  const totalMs = bounds.totalMs ?? FETCH_TOTAL_MS;
  const { createWriteStream } = await import("node:fs");
  const { Readable, Transform } = await import("node:stream");
  const { pipeline } = await import("node:stream/promises");

  const controller = new AbortController();
  let stalled = false;
  let timedOut = false;

  const total = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, totalMs);
  let stall: ReturnType<typeof setTimeout> | undefined;
  const armStall = () => {
    if (stall) clearTimeout(stall);
    stall = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, stallMs);
  };

  // Hoisted out of the try because the catch needs them: undici detects a body
  // that ends short of its own content-length and errors the stream with a
  // bare "terminated", so the explanation has to be assembled out here.
  let declared = 0;
  let written = 0;

  try {
    armStall();
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return { ok: false, reason: `the host answered ${response.status}` };
    if (!response.body) return { ok: false, reason: "the host sent no body" };

    declared = Number(response.headers.get("content-length")) || 0;

    // Counted inside the pipeline rather than on a "data" listener: attaching
    // one puts the stream into flowing mode before the pipeline is wired up,
    // and the first chunks go on the floor.
    const count = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        written += chunk.length;
        armStall();
        cb(null, chunk);
      },
    });

    // Streamed, not buffered, to match downloadToFile. A whole-surah Al-Baqarah
    // from mp3quran is 2.7 hours and well over 100MB, and arrayBuffer() holds
    // all of it in memory at once — which a backfill walking the entire library
    // would do 1,100 times over.
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      count,
      createWriteStream(filePath),
      { signal: controller.signal },
    );

    // A truncated download is worse than a failed one. What arrived decodes as
    // perfectly good audio, so the alignment covers the opening stretch and is
    // then refused on coverage — reporting a recitation that didn't match when
    // the truth is that most of it never turned up.
    if (declared > 0 && written !== declared) {
      return {
        ok: false,
        reason: `the download stopped at ${written} of ${declared} bytes`,
      };
    }
    if (written === 0) return { ok: false, reason: "the download was empty" };
    return { ok: true };
  } catch (error) {
    if (stalled) {
      return { ok: false, reason: `no bytes arrived for ${stallMs / 1000}s` };
    }
    if (timedOut) {
      const spent = totalMs >= 60_000 ? `${totalMs / 60_000}m` : `${totalMs / 1000}s`;
      return { ok: false, reason: `the download ran past ${spent}` };
    }
    // Same refusal either way, but say which one it was: "terminated" tells
    // whoever reads it nothing, and this is the failure that actually happened.
    if (declared > 0 && written < declared) {
      return {
        ok: false,
        reason: `the download stopped at ${written} of ${declared} bytes`,
      };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `the download failed (${detail})` };
  } finally {
    clearTimeout(total);
    if (stall) clearTimeout(stall);
  }
}
