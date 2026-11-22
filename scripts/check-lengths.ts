/**
 * Is every recording as long as the library says it is?
 *
 *   pnpm lengths:check --all                  measure everything, write nothing
 *   pnpm lengths:check <trackId…>
 *   pnpm lengths:check --all --write          …and correct the stored figure
 *   pnpm lengths:check --all --concurrency 3  gentler on the CDN
 *
 * `Track.durationSeconds` was never a measurement for a streamed recitation:
 * it is the file's head read by ffprobe, or by the phone (lib/mp3-length.ts
 * says how that goes wrong). This measures instead, in two steps, and the
 * second is what makes the first safe to act on.
 *
 * **1. Everything, cheaply.** A streamed file is not downloaded. Its head,
 * its tail and eight stretches spread across it are fetched by Range — about
 * 50 KB of a file that averages 25 MB — and `measureLength` does the
 * arithmetic where every frame it saw agrees. By *byte* offset, never by
 * time: a time in an MP3 is found from its bitrate, which is the figure in
 * doubt. A file this app stores itself is small and few, so it is simply
 * fetched whole.
 *
 * **2. Anything that doesn't add up, exactly.** A recording whose arithmetic
 * disagrees with the stored figure, or whose frames disagree with each other
 * or with the head, is downloaded and decoded to PCM, and the length is the
 * count of samples. Nothing is reported as wrong, and nothing is written, on
 * the arithmetic alone.
 *
 * Read only without `--write`. With it, only a figure that a decode
 * contradicts by two seconds or more is changed, and the rows as they were
 * are kept in ~/.cache/forced-align/backups first. Against production, with
 * the usual dotenv override (CLAUDE.md, "Scripts run against production");
 * run it without `--write` first and read the table.
 *
 * What it cannot change is the file. A recitation streamed from mp3quran is
 * theirs, and a browser reads its head like any player: where the head is
 * wrong, `audio.duration` on the phone is wrong whatever is stored here.
 * The table's "head claims" column is that figure.
 */
import "dotenv/config";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { localCopy } from "@/lib/align-track";
import { decodedDuration } from "@/lib/audio-trim";
import { surveyLength, type Measured, type RangeReader } from "@/lib/mp3-length";
import { storageKeyFor } from "@/lib/storage";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const valued = ["concurrency", "limit", "out"];
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const ids = args.filter((a, i) => !a.startsWith("--") && !valued.includes((args[i - 1] ?? "").slice(2)));
const ALL = flag("all");
const WRITE = flag("write");
const CONCURRENCY = Math.min(Math.max(Number(option("concurrency") ?? 6), 1), 10);
const LIMIT = Number(option("limit") ?? Number.MAX_SAFE_INTEGER);

/**
 * A stored figure this far from the measurement is worth a decode. Stored
 * lengths are whole seconds, and the arithmetic is out by an encoder's
 * padding, so one second apart is agreement: over the 1,136 constant-bitrate
 * recordings of Nov 2026 the two were never more than half a second apart,
 * bar the one that was 733 seconds out.
 */
const SUSPECT_SECONDS = 2;
/** And a decode this far from the stored figure is a correction. */
const WRONG_SECONDS = 2;

type Row = {
  id: string;
  title: string;
  audioUrl: string;
  durationSeconds: number;
  reciter: { name: string } | null;
};

type Result = {
  id: string;
  label: string;
  url: string;
  stored: number;
  /** What the file's head would have a player believe. */
  claimed: number | null;
  measured: Measured | null;
  /** Why this one is to be decoded, or null when it adds up. */
  suspect: string | null;
  /** Exact: samples counted in a full decode. Only where suspect, or ours. */
  decoded: number | null;
  error: string | null;
};

/**
 * A reader over a URL, by Range. The first answer also says where the file
 * really lives — mp3quran's serverN addresses are a redirect to its CDN — so
 * the redirect is followed once and not eleven times.
 */
function remoteReader(url: string): RangeReader {
  let at = url;
  return async (from, to) => {
    const res = await fetch(at, {
      headers: { Range: `bytes=${from}-${to}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status !== 206) {
      await res.body?.cancel().catch(() => {});
      throw new Error(res.status === 200 ? "the server ignored the Range and sent the whole file" : `HTTP ${res.status}`);
    }
    const size = Number(/\/(\d+)\s*$/.exec(res.headers.get("content-range") ?? "")?.[1]);
    if (!Number.isFinite(size)) throw new Error("no size in Content-Range");
    at = res.url || at;
    return { bytes: new Uint8Array(await res.arrayBuffer()), size };
  };
}

/** The same over a file on disk. */
async function fileReader(filePath: string): Promise<RangeReader> {
  const all = new Uint8Array(await fs.readFile(filePath));
  return async (from, to) => ({ bytes: all.subarray(from, to + 1), size: all.length });
}

function suspicion(stored: number, measured: Measured): string | null {
  if (measured.kind === "variable") return measured.reason;
  if (measured.kind === "head-differs") {
    return `opens at ${measured.headBitrate / 1000} kbps, the rest is ${measured.bitrate / 1000}`;
  }
  if (Math.abs(stored - measured.seconds) >= SUSPECT_SECONDS) return "stored length disagrees with the bytes";
  return null;
}

async function check(t: Row): Promise<Result> {
  const label = `${t.reciter?.name ?? "?"} · ${t.title}`;
  const out: Result = {
    id: t.id, label, url: t.audioUrl, stored: t.durationSeconds,
    claimed: null, measured: null, suspect: null, decoded: null, error: null,
  };
  // One this app stores is small and there are few: it is fetched whole,
  // and since it is here it is decoded too. A streamed one is sampled.
  const own = storageKeyFor(t.audioUrl) !== null;
  let copy: Awaited<ReturnType<typeof localCopy>> | null = null;
  try {
    if (own) {
      copy = await localCopy(t.audioUrl);
      if ("reason" in copy) throw new Error(copy.reason);
    }
    const survey = await surveyLength(
      copy && !("reason" in copy) ? await fileReader(copy.filePath) : remoteReader(t.audioUrl),
    );
    if (!survey) throw new Error("no MP3 frame in the file's head");
    out.claimed = survey.claimed;
    out.measured = survey.measured;
    out.suspect = suspicion(t.durationSeconds, survey.measured);
    if (!copy && out.suspect) {
      copy = await localCopy(t.audioUrl);
      if ("reason" in copy) throw new Error(`couldn't fetch it to decode — ${copy.reason}`);
    }
    if (copy && !("reason" in copy)) out.decoded = await decodedDuration(copy.filePath);
  } catch (err) {
    out.error = err instanceof Error ? err.message : String(err);
  } finally {
    if (copy && !("reason" in copy)) await copy.cleanup();
  }
  return out;
}

const clock = (s: number | null) =>
  s === null ? "—" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")} (${s.toFixed(1)}s)`;

async function main() {
  if (!ALL && ids.length === 0) {
    console.error("usage: pnpm lengths:check <trackId…> | --all  [--write] [--concurrency n] [--limit n] [--out file.json]");
    process.exit(1);
  }
  const tracks: Row[] = (
    await prisma.track.findMany({
      where: ALL ? {} : { id: { in: ids } },
      select: { id: true, title: true, audioUrl: true, durationSeconds: true, reciter: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    })
  ).slice(0, LIMIT);
  console.log(`${tracks.length} recording(s)${WRITE ? "" : " — nothing will be written"}`);

  const results: Result[] = new Array(tracks.length);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (;;) {
        const i = next++;
        if (i >= tracks.length) return;
        results[i] = await check(tracks[i]);
        done++;
        const r = results[i];
        if (r.error) console.log(`  ! ${r.label}: ${r.error}`);
        else if (r.suspect) console.log(`  ? ${r.label}: ${r.suspect} — stored ${r.stored}s, decoded ${r.decoded?.toFixed(1)}s`);
        if (done % 100 === 0) console.log(`  … ${done} of ${tracks.length}`);
      }
    }),
  );

  const failed = results.filter((r) => r.error);
  const wrong = results.filter((r) => r.decoded !== null && Math.abs(r.decoded - r.stored) >= WRONG_SECONDS);
  const headWrong = results.filter(
    (r) => r.decoded !== null && r.claimed !== null && Math.abs(r.decoded - r.claimed) >= WRONG_SECONDS,
  );
  const decodedFine = results.filter((r) => r.suspect && r.decoded !== null && !wrong.includes(r));

  console.log(`\n${results.length - failed.length} measured, ${failed.length} could not be`);
  console.log(`${results.filter((r) => r.suspect).length} did not add up and were decoded; ${decodedFine.length} of those turned out right`);
  console.log(`\nstored length wrong (${wrong.length}):`);
  for (const r of wrong) {
    console.log(`  ${r.label}\n      stored ${clock(r.stored)}   head claims ${clock(r.claimed)}   decoded ${clock(r.decoded)}   — ${r.suspect ?? "ours"}`);
  }
  console.log(`\nfile's own head wrong, so a player's length for it is wrong (${headWrong.length}):`);
  for (const r of headWrong) console.log(`  ${r.label}: head claims ${clock(r.claimed)}, decoded ${clock(r.decoded)}`);

  const outPath =
    option("out") ??
    path.join(os.homedir(), ".cache", "layl-lengths", `lengths-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(results, null, 1));
  console.log(`\nevery recording's figures: ${outPath}`);

  if (WRITE && wrong.length > 0) {
    const dir = path.join(os.homedir(), ".cache", "forced-align", "backups");
    await fs.mkdir(dir, { recursive: true });
    const backup = path.join(dir, `lengths-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    await fs.writeFile(backup, JSON.stringify(wrong.map((r) => ({ id: r.id, durationSeconds: r.stored }))));
    for (const r of wrong) {
      await prisma.track.update({ where: { id: r.id }, data: { durationSeconds: Math.round(r.decoded!) } });
    }
    console.log(`${wrong.length} stored length(s) corrected; as they were: ${backup}`);
  }
  await prisma.$disconnect();
  if (failed.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
