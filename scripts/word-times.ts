/**
 * When each word starts, measured for the stored timelines and written beside
 * their timings: word-by-word follow-along (lib/word-light.ts says what is
 * served, scripts/word_times.py what passes and why).
 *
 *   pnpm words:measure --all [--dry-run] [--force] [--chunk N] [--limit N]
 *   pnpm words:measure <trackId…> [--dry-run]
 *   pnpm words:measure --all --refused [--dry-run] [--write-every N]
 *   pnpm words:measure … --shortest     (shortest recordings first)
 *   pnpm words:measure --all --passages (never-measured rows: Discover's passages only)
 *   pnpm words:measure --all --refused --listed <file>  (only the ayat a file names)
 *   pnpm words:measure … --measure-only (measured and cached, nothing written)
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
 * it is then; the rows as they were go to ~/.cache/forced-align/backups
 * (word-times-<time>.jsonl, a row a line, kept before that row is written).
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
import { partialCopy } from "@/lib/partial-copy";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { makeClips } from "@/lib/clips";
import { sectionEnds } from "@/lib/quran-sections";
import { WORDS_VERSION, parseWordGroups, parseWords } from "@/lib/word-light";
import {
  jobSeconds,
  measuredWindows,
  measureWordTimes,
  mergedGroups,
  mergedWords,
  reuseMeasured,
  storedWords,
  unlitEntries,
  wordEntries,
  wordTimesAvailable,
  type WordTimesResult,
} from "@/lib/word-times";

// WORDS_CACHE: another folder, for tracing ayat a run already cached without
// touching what that run kept.
const CACHE = process.env.WORDS_CACHE ?? path.join(os.homedir(), ".cache", "layl-words");
type CacheFile = WordTimesResult | { only: [number, number][]; result: WordTimesResult };
/**
 * The measurer itself is part of every cache key: a measurer that passes more
 * (Dec 5 2026: aligned in the model's own spelling) reads again what the one
 * before it refused, without WORDS_VERSION moving (that would light every
 * row whole until it was measured again).
 */
const OWN_MEASURER = createHash("sha1")
  .update(readFileSync(path.join(process.cwd(), "scripts", "word_times.py")))
  .digest("hex")
  .slice(0, 8);
/**
 * A measurer shown to give every verdict the one before it gave reads and
 * writes that one's cache, so a change that only adds to what it reports
 * doesn't throw away hours measured. Keyed by the exact hash: any later edit
 * is a new measurer again. Each entry names its proof.
 *
 * 206be55d → 56d6f911 (Dec 9 2026): writes why each entry was refused. 9
 * real recordings (88 ayat, 23 passing, 3 reciters going back), old
 * measurer twice then new once on CPU: `ayat`, `checked`, `passed` equal
 * byte for byte, old against old equal too (the baseline), and every
 * refused entry given a reason.
 */
const SAME_VERDICTS: Record<string, string> = { "206be55d": "56d6f911" };
const MEASURER = SAME_VERDICTS[OWN_MEASURER] ?? OWN_MEASURER;

/**
 * Why each entry lit whole, by recording, as last measured: keyed by the
 * row's timings (a re-timed row starts again), not by the measurer, so a
 * later run can ask which ayat a given check refused. On this Mac only.
 */
const LEDGER = path.join(CACHE, "refusals");

async function keepRefusals(
  id: string,
  timings: unknown,
  read: [number, number][],
  refused: NonNullable<WordTimesResult["refused"]>,
): Promise<void> {
  const key = createHash("sha1").update(JSON.stringify(timings)).digest("hex").slice(0, 16);
  const file = path.join(LEDGER, `${id}.json`);
  type Ledger = { timings: string; entries: Record<string, Record<string, unknown>[]> };
  const prior = await fs
    .readFile(file, "utf8")
    .then((s) => JSON.parse(s) as Ledger)
    .catch(() => null);
  const ledger: Ledger = prior && prior.timings === key ? prior : { timings: key, entries: {} };
  const at = (ayah: number, start: number) => `${ayah}@${start.toFixed(2)}`;
  for (const [ayah, start] of read) delete ledger.entries[at(ayah, start)];
  for (const r of refused) ledger.entries[at(r.ayah, r.at)] = r.why;
  await fs.mkdir(LEDGER, { recursive: true });
  await fs.writeFile(file, JSON.stringify(ledger));
}

function flag(args: string[], name: string, fallback: number): number {
  const at = args.indexOf(name);
  return at === -1 ? fallback : Math.max(1, Number(args[at + 1]) || fallback);
}

/** How far back the pace is read from: long enough to span a slow chunk. */
const PACE_MINUTES = 20;

/**
 * "13:42 · 310 ayat left, about 1h 05m at this pace": the clock, and the
 * time left from the ayat left at the pace of the last twenty minutes, so
 * it slows with the run when the long recordings come up. `marks` is
 * (when, ayat done so far) per chunk, kept here.
 */
function timeLeft(marks: [number, number][], now: number, done: number, left: number): string {
  marks.push([now, done]);
  while (marks.length > 2 && now - marks[1][0] >= PACE_MINUTES * 60_000) marks.shift();
  const [since, doneThen] = marks[0];
  const clock = new Date(now).toTimeString().slice(0, 5);
  if (done <= doneThen || now <= since) return `${clock} · ${left} ayat left`;
  const minutes = Math.round(((now - since) / 60_000 / (done - doneThen)) * left);
  return `${clock} · ${left} ayat left, about ${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m at this pace`;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const measureOnly = args.includes("--measure-only");
  const force = args.includes("--force");
  const refused = args.includes("--refused");
  const listedAt = args.indexOf("--listed");
  const listed: Record<string, string[]> | null =
    listedAt === -1 ? null : JSON.parse(readFileSync(args[listedAt + 1], "utf8"));
  const all = args.includes("--all");
  const chunk = flag(args, "--chunk", 6);
  const limit = flag(args, "--limit", Infinity);
  const writeEvery = flag(args, "--write-every", Infinity);
  const shortest = args.includes("--shortest");
  const passages = args.includes("--passages");
  const ids = args.filter((a, i) => !a.startsWith("--") && !["--chunk", "--limit", "--write-every", "--listed"].includes(args[i - 1]));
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
      // --passages: a row never measured reads only the ayat of its Discover
      // passages (lib/clips.ts, whole sections), fetched in part. Dec 12
      // 2026: 100h of the 272h left were inside passages, so Discover came
      // back whole in about a third of the time; a later --refused run
      // reads the rest of each row as ayat that light whole.
      const inPassages = () => {
        const clips = makeClips(timings, sectionEnds(timeline.surahNumber));
        return timings
          .filter((e) => e.ayah > 0 && clips.some((c) => e.startSeconds >= c.startSeconds - 0.01 && e.endSeconds <= c.endSeconds + 0.01))
          .map((e): [number, number] => [e.ayah, e.startSeconds]);
      };
      const only = onlyUnlit
        ? unlitEntries(timings, parseWords(row) ?? [])
        : passages && !measured
          ? inPassages()
          : undefined;
      // --listed: of those, only the entries a file names ({ trackId:
      // ["ayah@start", …] }, the ledger's own keys). For a measurer change
      // that can only move ayat one check refused (Dec 13 2026: the 531
      // rule 3 refused for a piece of the held word itself), so the run
      // reads those and not every refused ayah of their recordings.
      const named = listed && only ? only.filter(([a, at]) => listed[t.id]?.includes(`${a}@${at.toFixed(2)}`)) : only;
      if (listed && !named) return [];
      return [{ t, row, timeline, timings, measured, only: named }];
    })
    .flatMap(({ t, row, timeline, timings, measured, only }) => {
      if (only && only.length === 0) return [];
      const key = createHash("sha1")
        .update(`${WORDS_VERSION}|${MEASURER}|${t.originalAudioUrl ?? t.audioUrl}|${JSON.stringify(row.timings)}`)
        // Not keyed by which entries: a run reads a row's unlit entries and
        // a later one may find fewer (reuseMeasured).
        .update(only ? "|only3" : "")
        // A listed run's cache holds fewer entries than the row's unlit
        // ones: never the file a later --refused run reads as its own.
        .update(listed ? "|listed" : "")
        .digest("hex")
        .slice(0, 16);
      const seconds = jobSeconds({ audioPath: "", surahNumber: timeline.surahNumber, timings, only });
      return [{ t, timeline, timings, only, cache: path.join(CACHE, `${t.id}-${key}.json`), seconds }];
    })
    // --shortest: shortest first, so a run brings back the most recordings
    // soonest (Dec 11 2026: nine reciters out of Discover until measured).
    .sort((a, b) => (shortest ? a.seconds - b.seconds : 0))
    .slice(0, limit);
  const hours = due.reduce((s, d) => s + d.seconds, 0) / 3600;
  // No time is promised up front. Hours of recitation said 5.9h for a
  // --refused run that took 12h20 (Dec 14 2026): the time goes on the ayat
  // read, each read several ways, and --shortest leaves recordings with 40
  // to 55 of them for last. The run says how long is left as it goes
  // (`timeLeft`), from ayat left at the pace of its last twenty minutes.
  const ayatOf = (d: (typeof due)[number]) => d.only?.length ?? d.timings.length;
  console.log(
    `${tracks.length} timeline(s), ${due.length} to measure (${due.reduce((s, d) => s + ayatOf(d), 0)} ayat, ` +
      `${hours.toFixed(1)}h of recitation)${dryRun ? " — dry run, nothing measured or written" : ""}`,
  );
  if (dryRun) return;

  await fs.mkdir(CACHE, { recursive: true });
  const results = new Map<string, WordTimesResult>();
  let failed = 0;
  // Refused ayat lit in part, as measured (not as written: a cached row counts none).
  let partly = 0;
  for (const d of due) {
    const cached = await fs.readFile(d.cache, "utf8").then((s) => JSON.parse(s) as CacheFile).catch(() => null);
    if (!cached) continue;
    const r = !d.only ? (cached as WordTimesResult) : "only" in cached ? reuseMeasured(cached, d.only) : null;
    if (r) results.set(d.t.id, r);
  }
  const todo = due.filter((d) => !results.has(d.t.id));
  if (results.size) console.log(`${results.size} already measured (cache), ${todo.length} to go`);

  // The write pass: short, so the DB is awake only for it. With
  // --write-every N it runs each time N recordings are measured, so a long
  // run lights as it goes (Dec 6 2026: a --refused pass over the library
  // ran ~30h, and a run that writes only at its end showed nothing for a
  // day and lost its write twice to a dropped connection).
  const writtenIds = new Set<string>();
  let written = 0;
  let checked = 0;
  let passed = 0;
  async function writePass() {
    // --measure-only: measured and cached, nothing written. For trying a
    // measurer change on a sample before any row of the library moves.
    if (measureOnly) return;
    // Each pass keeps the rows as they were before it touches them, a line
    // per row appended before that row is written.
    const dir = path.join(os.homedir(), ".cache", "forced-align", "backups");
    const file = path.join(dir, `word-times-${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
    await fs.mkdir(dir, { recursive: true });
    const keep = (row: { id: string; ayahTimings: unknown }) => fs.appendFile(file, JSON.stringify(row) + "\n");
    const before = written;
    try {
      await writeRows(keep);
    } finally {
      if (written > before) console.log(`rows as they were: ${file}`);
    }
  }
  async function writeRows(keep: (row: { id: string; ayahTimings: unknown }) => Promise<void>) {
    for (const d of due) {
      const r = results.get(d.t.id);
      if (!r || writtenIds.has(d.t.id)) continue;
      const fresh = await prisma.track.findUnique({ where: { id: d.t.id }, select: { ayahTimings: true } });
      const now = fresh?.ayahTimings as Record<string, unknown> | null;
      if (!now || JSON.stringify(now.timings) !== JSON.stringify((d.t.ayahTimings as Record<string, unknown>).timings)) {
        writtenIds.add(d.t.id);
        failed++;
        console.log(`${d.t.title}: its timings changed since it was measured — not written`);
        continue;
      }
      await keep({ id: d.t.id, ayahTimings: now });
      const merged = d.only ? mergedWords(d.timings, parseWords(now) ?? [], r.ayat) : r.ayat;
      const words = d.only
        ? {
            ...storedWords(r),
            words: merged,
            wordGroups: mergedGroups(d.timings, merged, parseWordGroups(now), r.parts ?? [], d.only),
          }
        : storedWords(r);
      await prisma.track.update({
        where: { id: d.t.id },
        data: { ayahTimings: { ...now, ...words } as Prisma.InputJsonValue },
      });
      // Marked only once written: a write that fails part way leaves the rest for later.
      writtenIds.add(d.t.id);
      checked += r.checked;
      passed += r.passed;
      written++;
    }
  }
  let sinceWrite = 0;

  // Two chunks in a row with nothing fetched or measured: the connection is
  // gone (Dec 6 2026: the Mac lost DNS overnight twice, and a run spent
  // hours failing 849 downloads, then failed its write too). Stop, write what
  // was measured, and exit non-zero; a rerun reads the cache.
  let deadChunks = 0;
  let stopped = false;
  // One recording's failed download is that recording's: a dropped
  // connection (ECONNRESET) once threw out of here and ended the run
  // before its write pass.
  //
  // A row read only in some ayat fetches only those stretches when its file
  // allows (lib/partial-audio.ts: constant bitrate; the rest of the file
  // silent frames, every window decoded sample for sample as the original,
  // `pnpm test:partial-audio`). Dec 9 2026: a few percent of each file, at
  // the ~200 KB/s this Mac gets. Anything it refuses is fetched whole.
  const fetchOne = async (d: (typeof todo)[number]): Promise<LocalCopy> => {
    const url = d.t.originalAudioUrl ?? d.t.audioUrl;
    if (d.only) {
      const part = await partialCopy(url, measuredWindows(d.timings, d.only));
      if ("filePath" in part) {
        fetchedMB += part.fetchedBytes / 1e6;
        wholeMB += part.sizeBytes / 1e6;
        return part;
      }
      console.log(`${d.t.reciter?.name ?? "?"} · ${d.t.title}: fetched whole (${part.reason})`);
    }
    return localCopy(url);
  };
  let fetchedMB = 0;
  let wholeMB = 0;
  const fetchGroup = (group: typeof todo): Promise<LocalCopy[]> =>
    Promise.all(
      group.map((d) =>
        fetchOne(d).catch((err): LocalCopy => ({ reason: err instanceof Error ? err.message : String(err) })),
      ),
    );
  const cleanupAll = (copies: LocalCopy[]) => Promise.all(copies.map((c) => ("cleanup" in c ? c.cleanup() : null)));
  // The next chunk downloads while the model reads this one (Dec 9 2026:
  // sampled over three chunks of a --refused rerun, each spent ~2 min
  // fetching with the model idle, then 1-3 min measuring with the network
  // idle; whole recordings are fetched for a few ayat each). One chunk
  // ahead only: the same six downloads at once, one more chunk of temp files.
  const ayatTotal = todo.reduce((s, d) => s + ayatOf(d), 0);
  let ayatDone = 0;
  const pace: [number, number][] = [[Date.now(), 0]];
  let ahead: Promise<LocalCopy[]> | null = todo.length ? fetchGroup(todo.slice(0, chunk)) : null;
  try {
    for (let i = 0; i < todo.length && !stopped; i += chunk) {
      const group = todo.slice(i, i + chunk);
      const copies: LocalCopy[] = await ahead!;
      ahead = i + chunk < todo.length ? fetchGroup(todo.slice(i + chunk, i + 2 * chunk)) : null;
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
          sinceWrite++;
          await fs.writeFile(d.cache, JSON.stringify(d.only ? { only: d.only, result: r } : r));
          if (r.refused) {
            const read = d.only ?? d.timings.map((e): [number, number] => [e.ayah, e.startSeconds]);
            await keepRefusals(d.t.id, (d.t.ayahTimings as Record<string, unknown>).timings, read, r.refused).catch(
              () => {},
            );
          }
          const parts = r.parts?.length ?? 0;
          partly += parts;
          const guessed = r.parts?.filter((g) => g.guess).length ?? 0;
          console.log(
            `${label}: ${r.passed}/${r.checked} ayat word by word` +
              `${parts ? `, ${parts - guessed} in part${guessed ? `, ${guessed} by guess` : ""}` : ""}`,
          );
        }
        deadChunks = out.some(Boolean) ? 0 : deadChunks + 1;
      } finally {
        await cleanupAll(copies);
      }
      if (wholeMB) console.log(`  fetched ${fetchedMB.toFixed(1)} MB for ${wholeMB.toFixed(1)} MB of recordings read in part`);
      ayatDone += group.reduce((s, d) => s + ayatOf(d), 0);
      const left = timeLeft(pace, Date.now(), ayatDone, ayatTotal - ayatDone);
      if (left) console.log(`  ${left}`);
      if (sinceWrite >= writeEvery) {
        sinceWrite = 0;
        // A write that fails here is tried again at the end (and the rows stay
        // measured in the cache); measuring carries on.
        try {
          await writePass();
          console.log(`written so far: ${written}`);
          await prisma.$disconnect();
        } catch (err) {
          console.log(`write failed, kept for later: ${err instanceof Error ? err.message.split("\n").pop() : String(err)}`);
        }
      }
      if (deadChunks >= 2) {
        stopped = true;
        failed++;
        console.log(`nothing fetched or measured in two chunks: stopping at ${i + group.length}/${todo.length} to write`);
      }
    }
  } finally {
    // A chunk fetched ahead and never measured (stopped, or a throw) would
    // leave its temp files behind.
    if (ahead) await ahead.then(cleanupAll).catch(() => {});
  }

  // Whatever is still unwritten (all of it, without --write-every).
  try {
    await writePass();
  } catch (err) {
    failed++;
    console.log(`write pass failed: ${err instanceof Error ? err.message.split("\n").pop() : String(err)} — measured, cached, written next run`);
  }
  console.log(
    `${passed}/${checked} ayat word by word (${checked ? ((100 * passed) / checked).toFixed(1) : "0"}%), ` +
      `${partly ? `${partly} more in part, ` : ""}${written} recording(s) written${failed ? `, ${failed} not` : ""}`,
  );
  await prisma.$disconnect();
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
