/**
 * When each word starts, measured for the stored timelines and written beside
 * their timings: word-by-word follow-along (lib/word-light.ts says what is
 * served, scripts/word_times.py what passes and why).
 *
 *   pnpm words:measure --all [--dry-run] [--force] [--chunk N] [--limit N]
 *   pnpm words:measure <trackId…> [--dry-run]
 *   pnpm words:measure --all --refused [--dry-run]
 *
 * With track ids, each row is measured whole if it never was, and only in
 * the ayat that light whole if it was (what lib/words-after.ts asks after a
 * script rewrites timings).
 *
 * --refused reads again only the ayat of measured rows that light whole —
 * refused when measured, or re-timed since (a word list is keyed by the
 * ayah start it was measured against) — and merges what passes onto the
 * row's words. For a measurer that learns to pass more (Dec 4 2026: a
 * reciter going back inside an ayah) without reading the library again.
 *
 * At home only: it needs FORCED_ALIGN_PYTHON. Against production with the
 * usual dotenv override (CLAUDE.md, "Scripts against production"); check the
 * `--dry-run` count first.
 *
 * Measured in two phases so a long run lets Neon sleep (lib/db-activity.ts):
 * the rows are read once, every recording is measured into
 * ~/.cache/layl-words (keyed by its timings, so a rerun after a stop picks up
 * where it was), and only then are the rows written, in one short pass. A row
 * is written only if its timings are still the ones measured, onto the row as
 * it is then; the rows as they were go to ~/.cache/forced-align/backups.
 *
 * Throughput, Dec 1 2026: an eighth of real time on the Mac's CPU, about a
 * fifteenth on its GPU (scripts/word_times.py picks it). Recordings are
 * fetched a chunk at a time while the model holds one batch.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { localCopy, type LocalCopy } from "@/lib/align-track";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { WORDS_VERSION, parseWords } from "@/lib/word-light";
import {
  jobSeconds,
  measureWordTimes,
  mergedWords,
  reuseMeasured,
  storedWords,
  unlitEntries,
  wordEntries,
  wordTimesAvailable,
  type WordTimesResult,
} from "@/lib/word-times";

const CACHE = path.join(os.homedir(), ".cache", "layl-words");
type CacheFile = WordTimesResult | { only: [number, number][]; result: WordTimesResult };
/**
 * The measurer itself is part of every cache key: a measurer that passes more
 * (Dec 5 2026: aligned in the model's own spelling) reads again what the one
 * before it refused, without WORDS_VERSION moving (that would light every
 * row whole until it was measured again).
 */
const MEASURER = createHash("sha1")
  .update(readFileSync(path.join(process.cwd(), "scripts", "word_times.py")))
  .digest("hex")
  .slice(0, 8);

function flag(args: string[], name: string, fallback: number): number {
  const at = args.indexOf(name);
  return at === -1 ? fallback : Math.max(1, Number(args[at + 1]) || fallback);
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const refused = args.includes("--refused");
  const all = args.includes("--all");
  const chunk = flag(args, "--chunk", 6);
  const limit = flag(args, "--limit", Infinity);
  const ids = args.filter((a, i) => !a.startsWith("--") && !["--chunk", "--limit"].includes(args[i - 1]));
  if (!all && ids.length === 0) {
    console.error("usage: pnpm words:measure <trackId…> | --all  [--dry-run] [--force] [--chunk N] [--limit N]");
    process.exit(1);
  }
  if (!wordTimesAvailable()) {
    console.error("FORCED_ALIGN_PYTHON is not set: word times are measured at home, with the alignment model.");
    process.exit(1);
  }

  const tracks = await prisma.track.findMany({
    where: { ...(all ? {} : { id: { in: ids } }), ayahTimings: { not: Prisma.DbNull } },
    select: {
      id: true,
      title: true,
      surahNumber: true,
      ayahTimings: true,
      audioUrl: true,
      originalAudioUrl: true,
      reciter: { select: { name: true } },
    },
    // Most played first, so a long run reaches what is listened to soonest
    // (with --limit, a run in rounds lights those first).
    orderBy: [{ playCount: "desc" }, { createdAt: "asc" }],
  });
  // Read once; nothing touches the DB again until the write pass.
  await prisma.$disconnect();

  const due = tracks
    .flatMap((t) => {
      const timeline = parseAyahTimeline(t.ayahTimings);
      if (!timeline || timeline.surahNumber !== t.surahNumber) return [];
      const row = t.ayahTimings as Record<string, unknown>;
      const measured = row.wordsCheck === WORDS_VERSION;
      if (refused ? !measured : all && !force && measured) return [];
      // Named ids: a measured row reads again only what lights whole.
      const onlyUnlit = refused || (!all && !force && measured);
      // Words are measured against the entries as served: the timings with
      // the passes merged in (a pass is an ayah recited again).
      const timings = wordEntries(timeline.timings, timeline.passes);
      const only = onlyUnlit ? unlitEntries(timings, parseWords(row) ?? []) : undefined;
      if (only && only.length === 0) return [];
      const key = createHash("sha1")
        .update(`${WORDS_VERSION}|${MEASURER}|${t.originalAudioUrl ?? t.audioUrl}|${JSON.stringify(row.timings)}`)
        // Not keyed by which entries: a run reads a row's unlit entries and
        // a later one may find fewer (reuseMeasured).
        .update(only ? "|only3" : "")
        .digest("hex")
        .slice(0, 16);
      const seconds = jobSeconds({ audioPath: "", surahNumber: timeline.surahNumber, timings, only });
      return [{ t, timeline, timings, only, cache: path.join(CACHE, `${t.id}-${key}.json`), seconds }];
    })
    .slice(0, limit);
  const hours = due.reduce((s, d) => s + d.seconds, 0) / 3600;
  console.log(
    `${tracks.length} timeline(s), ${due.length} to measure (${hours.toFixed(1)}h of recitation, ` +
      `~${(hours / 15).toFixed(1)}h on the Mac's GPU)${dryRun ? " — dry run, nothing measured or written" : ""}`,
  );
  if (dryRun) return;

  await fs.mkdir(CACHE, { recursive: true });
  const results = new Map<string, WordTimesResult>();
  let failed = 0;
  for (const d of due) {
    const cached = await fs.readFile(d.cache, "utf8").then((s) => JSON.parse(s) as CacheFile).catch(() => null);
    if (!cached) continue;
    const r = !d.only ? (cached as WordTimesResult) : "only" in cached ? reuseMeasured(cached, d.only) : null;
    if (r) results.set(d.t.id, r);
  }
  const todo = due.filter((d) => !results.has(d.t.id));
  if (results.size) console.log(`${results.size} already measured (cache), ${todo.length} to go`);

  // Two chunks in a row with nothing fetched or measured: the connection is
  // gone (Dec 6 2026: the Mac lost DNS overnight twice, and a run spent
  // hours failing 849 downloads, then failed its write too). Stop, write what
  // was measured, and exit non-zero; a rerun reads the cache.
  let deadChunks = 0;
  let stopped = false;
  for (let i = 0; i < todo.length && !stopped; i += chunk) {
    const group = todo.slice(i, i + chunk);
    // One recording's failed download is that recording's: a dropped
    // connection (ECONNRESET) once threw out of here and ended the run
    // before its write pass.
    const copies: LocalCopy[] = await Promise.all(
      group.map((d) =>
        localCopy(d.t.originalAudioUrl ?? d.t.audioUrl).catch(
          (err): LocalCopy => ({ reason: err instanceof Error ? err.message : String(err) }),
        ),
      ),
    );
    const ready = group.flatMap((d, k) => {
      const c = copies[k];
      if ("reason" in c) {
        failed++;
        console.log(`${d.t.reciter?.name ?? "?"} · ${d.t.title}: couldn't fetch — ${c.reason}`);
        return [];
      }
      return [{ d, c }];
    });
    try {
      const out = await measureWordTimes(
        ready.map(({ d, c }) => ({
          audioPath: c.filePath,
          surahNumber: d.timeline.surahNumber,
          timings: d.timings,
          ...(d.only ? { only: d.only } : {}),
        })),
      );
      for (let k = 0; k < ready.length; k++) {
        const { d } = ready[k];
        const r = out[k];
        const label = `${i + k + 1}/${todo.length} ${d.t.reciter?.name ?? "?"} · ${d.t.title}`;
        if (!r) {
          failed++;
          console.log(`${label}: not measured`);
          continue;
        }
        results.set(d.t.id, r);
        await fs.writeFile(d.cache, JSON.stringify(d.only ? { only: d.only, result: r } : r));
        console.log(`${label}: ${r.passed}/${r.checked} ayat word by word`);
      }
      deadChunks = out.some(Boolean) ? 0 : deadChunks + 1;
    } finally {
      await Promise.all(copies.map((c) => ("cleanup" in c ? c.cleanup() : null)));
    }
    if (deadChunks >= 2) {
      stopped = true;
      failed++;
      console.log(`nothing fetched or measured in two chunks: stopping at ${i + group.length}/${todo.length} to write`);
    }
  }

  // The write pass: short, so the DB is awake only for it.
  const backup: { id: string; ayahTimings: unknown }[] = [];
  let written = 0;
  let checked = 0;
  let passed = 0;
  for (const d of due) {
    const r = results.get(d.t.id);
    if (!r) continue;
    checked += r.checked;
    passed += r.passed;
    const fresh = await prisma.track.findUnique({ where: { id: d.t.id }, select: { ayahTimings: true } });
    const now = fresh?.ayahTimings as Record<string, unknown> | null;
    if (!now || JSON.stringify(now.timings) !== JSON.stringify((d.t.ayahTimings as Record<string, unknown>).timings)) {
      failed++;
      console.log(`${d.t.title}: its timings changed since it was measured — not written`);
      continue;
    }
    backup.push({ id: d.t.id, ayahTimings: now });
    const words = d.only ? { ...storedWords(r), words: mergedWords(d.timings, parseWords(now) ?? [], r.ayat) } : storedWords(r);
    await prisma.track.update({
      where: { id: d.t.id },
      data: { ayahTimings: { ...now, ...words } as Prisma.InputJsonValue },
    });
    written++;
  }
  if (backup.length > 0) {
    const dir = path.join(os.homedir(), ".cache", "forced-align", "backups");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `word-times-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    await fs.writeFile(file, JSON.stringify(backup));
    console.log(`rows as they were: ${file}`);
  }
  console.log(
    `${passed}/${checked} ayat word by word (${checked ? ((100 * passed) / checked).toFixed(1) : "0"}%), ` +
      `${written} recording(s) written${failed ? `, ${failed} not` : ""}`,
  );
  await prisma.$disconnect();
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
