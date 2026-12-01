/**
 * Where the sleep timer may stop, measured for the stored timelines and
 * written beside their timings (lib/sleep-stops.ts says what a stop is and
 * why it is measured, not guessed).
 *
 *   pnpm sleep:stops --all [--dry-run] [--force] [--jobs N]
 *   pnpm sleep:stops <trackId…> [--dry-run]
 *
 * Against production with the usual dotenv override (CLAUDE.md, "Scripts
 * against production"); check the `--dry-run` count first. Needs nothing but
 * ffmpeg: no model, no words.
 *
 * A recording already measured by the current version is skipped unless
 * `--force`. One whose timings were rewritten since by something that builds
 * the row afresh (`pnpm ayat:align`, `pnpm ayat:published`) has lost its
 * stops with its stamp and is due again; alignment measures them itself.
 *
 * Writes nothing but two fields inside `ayahTimings`, onto the row as it is
 * at the moment of writing, and only if its timings are still the ones that
 * were measured. Keeps the rows it changed in ~/.cache/forced-align/backups
 * first.
 */
import "dotenv/config";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { localCopy } from "@/lib/align-track";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { sectionEnds } from "@/lib/quran-sections";
import { SLEEP_STOPS_VERSION, sleepStopsFor, type SleepStopPoint } from "@/lib/sleep-stops";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const all = args.includes("--all");
  const jobsAt = args.indexOf("--jobs");
  const jobs = jobsAt === -1 ? 4 : Math.max(1, Number(args[jobsAt + 1]) || 4);
  const ids = args.filter((a, i) => !a.startsWith("--") && !(jobsAt !== -1 && i === jobsAt + 1));
  if (!all && ids.length === 0) {
    console.error("usage: pnpm sleep:stops <trackId…> | --all  [--dry-run] [--force] [--jobs N]");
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
    orderBy: { createdAt: "asc" },
  });

  const due = tracks.flatMap((t) => {
    const timeline = parseAyahTimeline(t.ayahTimings);
    if (!timeline || timeline.surahNumber !== t.surahNumber) return [];
    const row = t.ayahTimings as Record<string, unknown>;
    if (!force && row.sleepStopsCheck === SLEEP_STOPS_VERSION) return [];
    return [{ t, timeline, row }];
  });
  console.log(`${tracks.length} timeline(s), ${due.length} to measure${dryRun ? " — dry run, nothing written" : ""}, ${jobs} at a time`);

  const backup: { id: string; ayahTimings: unknown }[] = [];
  let boundaries = 0;
  let measured = 0;
  let failed = 0;
  let written = 0;
  let next = 0;

  async function one(n: number) {
    const { t, timeline } = due[n];
    const label = `${n + 1}/${due.length} ${t.reciter?.name ?? "?"} · ${t.title}`;
    const copy = await localCopy(t.originalAudioUrl ?? t.audioUrl);
    if ("reason" in copy) {
      failed++;
      console.log(`${label}: couldn't fetch — ${copy.reason}`);
      return;
    }
    try {
      const timings = [...timeline.timings, ...(timeline.passes ?? [])];
      const stops: SleepStopPoint[] = await sleepStopsFor(copy.filePath, timings, timeline.surahNumber);
      // How many section ends this timeline has an ayah after, to say what share got a stop.
      const ends = sectionEnds(timeline.surahNumber);
      const sorted = [...timings].sort((a, b) => a.startSeconds - b.startSeconds);
      const here = sorted.filter((x, i) => i < sorted.length - 1 && ends.includes(x.ayah)).length;
      boundaries += here;
      measured += stops.length;
      console.log(
        `${label}: ${stops.length}/${here} section end(s) with a stop` +
          (stops.length ? `  (${stops.map((s) => `${s.fromSeconds.toFixed(2)}–${s.toSeconds.toFixed(2)}`).join(", ")})` : ""),
      );
      if (dryRun) return;
      // Onto the row as it is now, and only if its timings are the ones measured.
      const fresh = await prisma.track.findUnique({ where: { id: t.id }, select: { ayahTimings: true } });
      const now = fresh?.ayahTimings as Record<string, unknown> | null;
      if (!now || JSON.stringify(now.timings) !== JSON.stringify((t.ayahTimings as Record<string, unknown>).timings)) {
        failed++;
        console.log(`${label}: its timings changed while it was measured — not written`);
        return;
      }
      backup.push({ id: t.id, ayahTimings: now });
      await prisma.track.update({
        where: { id: t.id },
        data: {
          ayahTimings: { ...now, sleepStops: stops, sleepStopsCheck: SLEEP_STOPS_VERSION } as Prisma.InputJsonValue,
        },
      });
      written++;
    } catch (err) {
      // One recording's failure is that recording's (a DNS blip, a bad file).
      failed++;
      console.log(`${label}: failed — ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      await copy.cleanup();
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(jobs, due.length) }, async () => {
      while (next < due.length) await one(next++);
    }),
  );

  if (backup.length > 0) {
    const dir = path.join(os.homedir(), ".cache", "forced-align", "backups");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `sleep-stops-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    await fs.writeFile(file, JSON.stringify(backup));
    console.log(`rows as they were: ${file}`);
  }
  console.log(
    `${measured}/${boundaries} section end(s) with a stop (${boundaries ? ((100 * measured) / boundaries).toFixed(1) : "0"}%), ` +
      `${written} recording(s) written${failed ? `, ${failed} not` : ""}`,
  );
  await prisma.$disconnect();
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
