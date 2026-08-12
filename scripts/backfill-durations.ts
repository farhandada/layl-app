/**
 * Fills in `Track.durationSeconds` for tracks that don't have it yet.
 *
 * The mp3quran API doesn't publish durations, so every seeded track lands with
 * 0 and the length column in the track list has nothing to show. Playing a
 * track backfills it (see app/api/plays/route.ts), but that only ever covers
 * what's already been listened to — this covers the rest of the library.
 *
 * Cheap, unlike `pnpm loudness:measure`: ffprobe reads the header and asks the
 * CDN for the file size over a range request rather than downloading the audio,
 * so a remote track costs a few hundred milliseconds and a few KB. The whole
 * library is a minute or two.
 *
 * Safe to stop and resume — it only looks at rows that are still 0.
 *
 *   pnpm durations:backfill
 *   pnpm durations:backfill --limit 50
 *   pnpm durations:backfill --dry-run
 *   pnpm durations:backfill --concurrency 3   # gentler on the CDN
 */
import "dotenv/config";
import path from "node:path";
import { probeDuration } from "@/lib/audio-trim";
import { prisma } from "@/lib/prisma";
import { storageKeyFor } from "@/lib/storage";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`);
  const n = i >= 0 ? Number(args[i + 1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const LIMIT = value("limit", Number.MAX_SAFE_INTEGER);
const CONCURRENCY = Math.min(value("concurrency", 6), 12);
const DRY_RUN = flag("dry-run");

/**
 * Same bounds the play reporter accepts. A reading outside them means ffprobe
 * misread a stream rather than that the recitation really is three seconds
 * long, and a wrong length is worse than the dash the UI shows for none.
 */
const MIN_SECONDS = 1;
const MAX_SECONDS = 12 * 60 * 60;

/**
 * What to hand ffprobe. Remote URLs go straight through — it opens them itself
 * and only reads as far as it needs to. One of our own files is read off disk.
 *
 * Local-disk only: under STORAGE_DRIVER=r2 the key would have to be downloaded
 * first, which this script doesn't do, so it skips those rather than guessing.
 */
function inputFor(audioUrl: string): string | null {
  const key = storageKeyFor(audioUrl);
  if (key === null) return audioUrl;
  if (process.env.STORAGE_DRIVER === "r2") return null;
  return path.join(process.cwd(), "storage", key);
}

type Row = {
  id: string;
  title: string;
  audioUrl: string;
  reciter: { name: string };
};

async function main() {
  const remaining = await prisma.track.count({ where: { durationSeconds: { lte: 0 } } });

  const tracks = await prisma.track.findMany({
    where: { durationSeconds: { lte: 0 } },
    select: { id: true, title: true, audioUrl: true, reciter: { select: { name: true } } },
    // Same reasoning as measure-loudness: most-played first, so a partial run
    // fixes the rows that are actually being looked at.
    orderBy: [
      { playCount: "desc" },
      { lastPlayedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "asc" },
    ],
    ...(LIMIT < Number.MAX_SAFE_INTEGER ? { take: LIMIT } : {}),
  });

  console.log(
    `${remaining} without a duration; doing ${tracks.length} now ` +
      `(${CONCURRENCY} at a time)` +
      (DRY_RUN ? " — dry run, nothing will be written" : ""),
  );

  let filled = 0;
  let failed = 0;
  let skipped = 0;
  let done = 0;

  async function handle(track: Row) {
    const n = ++done;
    const label = `${track.reciter.name} — ${track.title}`.slice(0, 46).padEnd(46);
    const input = inputFor(track.audioUrl);

    if (input === null) {
      console.log(`${String(n).padStart(5)}  ${label} skipped (R2 storage)`);
      skipped++;
      return;
    }

    const seconds = await probeDuration(input);
    if (seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
      console.log(
        `${String(n).padStart(5)}  ${label} FAILED` +
          (seconds > 0 ? ` (implausible: ${seconds}s)` : ""),
      );
      failed++;
      return;
    }

    const durationSeconds = Math.round(seconds);
    console.log(`${String(n).padStart(5)}  ${label} ${String(durationSeconds).padStart(6)}s`);

    if (!DRY_RUN) {
      // Guarded on 0 as well as on id: the player may have backfilled this row
      // from the browser while the pass was running, and a measurement of the
      // edited file beats one of the source.
      await prisma.track.updateMany({
        where: { id: track.id, durationSeconds: { lte: 0 } },
        data: { durationSeconds },
      });
    }
    filled++;
  }

  // A fixed pool of workers pulling from one queue: the timings vary enough
  // that fixed-size batches would spend most of the run waiting on a straggler.
  const queue = [...tracks];
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      for (let track = queue.shift(); track; track = queue.shift()) {
        await handle(track);
      }
    }),
  );

  console.log(
    `\nfilled ${filled}, failed ${failed}, skipped ${skipped}` +
      `, ${Math.max(0, remaining - filled)} still without one`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
