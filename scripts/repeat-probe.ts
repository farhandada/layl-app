/**
 * Which repeats does `alignAyat` find in a recording — the false-repeat
 * question, answered in seconds once each transcript is cached.
 *
 *   pnpm repeats:probe transcribe <name> <audio|trackId> <surah> [startAyah]
 *   pnpm repeats:probe show [name…]       the recited order, run by run
 *   pnpm repeats:probe snapshot <file>    every cached alignment, as JSON
 *   pnpm repeats:probe diff <file>        what changed against a snapshot
 *
 * Transcripts are cached in ~/.cache/layl-repeats with the options
 * lib/align-track.ts transcribes with, so what is probed is what ships.
 */
import "dotenv/config";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { alignAyat, type AyahTiming } from "@/lib/ayah-align";
import { transcribeWithTimestamps, type TranscriptSegment } from "@/lib/detect-audio";
import { publicUrl, storageKeyFor } from "@/lib/storage";

const ROOT = path.join(os.homedir(), ".cache", "layl-repeats");

type Cached = { name: string; surah: number; startAyah: number | null; segments: TranscriptSegment[] };

async function audioFor(source: string, dir: string): Promise<string> {
  if (existsSync(source)) return source;
  const { prisma } = await import("@/lib/prisma");
  const t = await prisma.track.findUnique({ where: { id: source }, select: { originalAudioUrl: true, audioUrl: true } });
  if (!t) throw new Error(`no track ${source}`);
  const url = t.originalAudioUrl ?? t.audioUrl;
  const key = storageKeyFor(url);
  const src = key ? publicUrl(key) : url;
  const res = await fetch(src);
  if (!res.ok) throw new Error(`fetch ${res.status} ${src}`);
  const file = path.join(dir, `${path.basename(dir)}.mp3`);
  await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

/** Runs of consecutive ayat in recited order: "1-12, 6-10, 13-30". */
export function recitedRuns(timings: AyahTiming[]): string {
  const order = [...timings].filter((t) => t.ayah > 0).sort((a, b) => a.startSeconds - b.startSeconds);
  const runs: string[] = [];
  let from = -1, to = -1, at = 0;
  for (const t of order) {
    if (from >= 0 && t.ayah === to + 1) { to = t.ayah; continue; }
    if (from >= 0) runs.push(from === to ? `${from}` : `${from}-${to}`);
    if (from >= 0 && t.ayah <= to) runs[runs.length - 1] += ` ↩@${t.startSeconds.toFixed(0)}s`;
    from = to = t.ayah;
    at = t.startSeconds;
  }
  void at;
  if (from >= 0) runs.push(from === to ? `${from}` : `${from}-${to}`);
  return runs.join(", ");
}

async function loadAll(names: string[]): Promise<Cached[]> {
  const files = (await fs.readdir(ROOT).catch(() => [])).filter((f) => f.endsWith(".json"));
  const all = await Promise.all(files.map(async (f) => JSON.parse(await fs.readFile(path.join(ROOT, f), "utf8")) as Cached));
  return all.filter((c) => names.length === 0 || names.includes(c.name)).sort((a, b) => a.name.localeCompare(b.name));
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  await fs.mkdir(ROOT, { recursive: true });
  if (cmd === "transcribe") {
    const [name, source, surah, startAyah] = rest;
    const out = path.join(ROOT, `${name}.json`);
    if (existsSync(out)) { console.log(`${name}: cached`); return; }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "repeat-probe-"));
    try {
      const audio = await audioFor(source, dir);
      const segments = await transcribeWithTimestamps(audio, { fine: true, skipOpeningFormula: true });
      if (!segments) throw new Error("transcription failed");
      const cached: Cached = { name, surah: Number(surah), startAyah: startAyah ? Number(startAyah) : null, segments };
      await fs.writeFile(out, JSON.stringify(cached));
      console.log(`${name}: ${segments.length} lines`);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  } else if (cmd === "show") {
    for (const c of await loadAll(rest)) {
      const a = alignAyat(c.segments, c.surah, { startAyah: c.startAyah });
      if (!a) { console.log(`${c.name}: nothing aligned`); continue; }
      const extra = a.timings.length - new Set(a.timings.map((t) => t.ayah)).size;
      console.log(`${c.name.padEnd(44)} extra ${String(extra).padStart(3)}  ${recitedRuns(a.timings)}`);
    }
  } else if (cmd === "snapshot") {
    const snap: Record<string, AyahTiming[] | null> = {};
    for (const c of await loadAll([])) snap[c.name] = alignAyat(c.segments, c.surah, { startAyah: c.startAyah })?.timings ?? null;
    await fs.writeFile(rest[0], JSON.stringify(snap));
    console.log(`${Object.keys(snap).length} alignments saved`);
  } else if (cmd === "diff") {
    const snap = JSON.parse(await fs.readFile(rest[0], "utf8")) as Record<string, AyahTiming[] | null>;
    let same = 0;
    for (const c of await loadAll([])) {
      const now = alignAyat(c.segments, c.surah, { startAyah: c.startAyah })?.timings ?? null;
      const was = snap[c.name];
      if (was === undefined) { console.log(`${c.name}: new`); continue; }
      if (JSON.stringify(now) === JSON.stringify(was)) { same++; continue; }
      const moved = (now ?? []).filter((t) => !(was ?? []).some((w) => w.ayah === t.ayah && Math.abs(w.startSeconds - t.startSeconds) < 0.01)).length;
      console.log(`${c.name}: changed, ${moved} starts moved`);
      console.log(`   was ${was ? recitedRuns(was) : "nothing"}`);
      console.log(`   now ${now ? recitedRuns(now) : "nothing"}`);
    }
    console.log(`${same} identical`);
  } else {
    console.log("usage: transcribe | show | snapshot | diff");
  }
}

if (process.argv[1]?.endsWith("repeat-probe.ts")) {
  main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
}
