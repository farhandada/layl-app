/**
 * Backfills the follow-along timeline over tracks that don't have one.
 *
 *   pnpm ayat:align <trackId>     one track
 *   pnpm ayat:align --played      everything you've actually listened to
 *   pnpm ayat:align --all         the whole library
 *   pnpm ayat:align --all --force re-align even where a timeline exists
 *
 * Run it at home. It transcribes each recording end to end, which measured
 * between 0.14x and 0.44x realtime on an M4 — the spread is what else the
 * machine is doing at the time — so the 260 hours in the library is somewhere
 * upwards of 40 hours of whisper, and every track streamed from mp3quran has
 * to be fetched first. `--played` exists because the whole library is almost
 * never the job you want: the tracks worth aligning are the ones being
 * listened to.
 *
 * Safe to stop and restart. Each track is written as it finishes, and a track
 * that already has a timeline is skipped unless --force.
 */
import "dotenv/config";
import { Prisma } from "../app/generated/prisma/client";
import { alignTrack } from "../lib/align-track";
import { prisma } from "../lib/prisma";

function hhmmss(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}m${String(s).padStart(2, "0")}s`;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const ids = args.filter((a) => !a.startsWith("--"));

  const where = {
    surahNumber: { not: null },
    // Prisma.DbNull, not null: on a Json column a bare null means "the JSON
    // value null", which is a value we never write, rather than SQL NULL.
    ...(force ? {} : { ayahTimings: { equals: Prisma.DbNull } }),
    ...(flags.has("--played") ? { playCount: { gt: 0 } } : {}),
    ...(ids.length > 0 ? { id: { in: ids } } : {}),
  };

  if (ids.length === 0 && !flags.has("--all") && !flags.has("--played")) {
    console.error(
      "usage: pnpm ayat:align <trackId> | --played | --all  [--force]",
    );
    process.exit(2);
  }

  const tracks = await prisma.track.findMany({
    where,
    select: { id: true, title: true, durationSeconds: true, surahNumber: true },
    // Shortest first: a run that gets interrupted has then aligned the most
    // tracks it could in the time it had, rather than the fewest.
    orderBy: { durationSeconds: "asc" },
  });

  if (tracks.length === 0) {
    console.log("nothing to align");
    return;
  }

  const total = tracks.reduce((sum, t) => sum + t.durationSeconds, 0);
  // Deliberately the pessimistic end of the measured range, and still an
  // underestimate on an edited track: alignment runs on the *original*, which
  // is longer than the durationSeconds stored here by however much was cut.
  // A backfill that finishes sooner than advertised is the harmless direction.
  console.log(
    `${tracks.length} track(s), ${hhmmss(total)} of audio — ` +
      `expect upwards of ${hhmmss(total * 0.25)} of whisper\n`,
  );

  let done = 0;
  let failed = 0;

  for (const track of tracks) {
    const label = `${track.title} (${hhmmss(track.durationSeconds)})`;
    process.stdout.write(`  ${label} … `);

    const started = Date.now();
    const result = await alignTrack(track.id);
    const took = (Date.now() - started) / 1000;

    if (result.ok) {
      done++;
      console.log(
        `${result.firstAyah}-${result.lastAyah}, ` +
          `${result.matched} matched, coverage ${result.coverage.toFixed(3)} ` +
          `[${took.toFixed(0)}s]`,
      );
    } else {
      failed++;
      // Named, not swallowed. A track that can't be aligned is a track whose
      // follow-along view will silently not appear, and the one thing worse
      // than that is not knowing which tracks they are.
      console.log(`skipped — ${result.reason} [${took.toFixed(0)}s]`);
    }
  }

  console.log(`\naligned ${done}, skipped ${failed}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
