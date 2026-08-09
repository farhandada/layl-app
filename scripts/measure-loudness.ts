/**
 * Fills in `Track.loudnessLufs` for tracks that don't have it yet.
 *
 * Measuring means decoding the whole recording, and most of this library
 * streams from mp3quran.net — so a full pass downloads every file once. That's
 * bandwidth and time rather than storage (nothing is written), but it's slow
 * enough that this runs in batches and is safe to stop and resume: it only ever
 * looks at rows that are still null.
 *
 *   pnpm loudness:measure                # 25 tracks
 *   pnpm loudness:measure --limit 200
 *   pnpm loudness:measure --local        # only our own files, which are quick
 *   pnpm loudness:measure --dry-run
 */
import "dotenv/config";
import path from "node:path";
import { measureLoudnessLufs } from "@/lib/audio-loudness";
import { gainDbFor, TARGET_LUFS } from "@/lib/loudness";
import { prisma } from "@/lib/prisma";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`);
  const n = i >= 0 ? Number(args[i + 1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const LIMIT = value("limit", 25);
const LOCAL_ONLY = flag("local");
const DRY_RUN = flag("dry-run");

const FILES_PREFIX = "/api/files/";

/**
 * What to hand ffmpeg. A stored file is read straight off disk; anything else
 * is a URL ffmpeg can open itself.
 *
 * Local-disk only: with STORAGE_DRIVER=r2 the key would need downloading first,
 * which this script doesn't do, so it skips those rather than guessing a path.
 */
function inputFor(audioUrl: string): string | null {
  if (!audioUrl.startsWith(FILES_PREFIX)) return audioUrl;
  if (process.env.STORAGE_DRIVER === "r2") return null;
  return path.join(process.cwd(), "storage", audioUrl.slice(FILES_PREFIX.length));
}

async function main() {
  const remaining = await prisma.track.count({ where: { loudnessLufs: null } });

  const tracks = await prisma.track.findMany({
    where: {
      loudnessLufs: null,
      ...(LOCAL_ONLY ? { audioUrl: { startsWith: FILES_PREFIX } } : {}),
    },
    select: { id: true, title: true, audioUrl: true, reciter: { select: { name: true } } },
    // Most-played first. A full pass downloads every recording once, so it may
    // be run in batches over days — ordering by what actually gets listened to
    // means the levelling is audible from the first batch instead of after the
    // last one. Recently played breaks ties; insertion order is the fallback.
    orderBy: [
      { playCount: "desc" },
      { lastPlayedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "asc" },
    ],
    take: LIMIT,
  });

  console.log(
    `${remaining} unmeasured in total; doing ${tracks.length} now (target ${TARGET_LUFS} LUFS)` +
      (DRY_RUN ? " — dry run, nothing will be written" : ""),
  );

  let measured = 0;
  let failed = 0;
  let skipped = 0;

  for (const [i, track] of tracks.entries()) {
    const label = `${track.reciter.name} — ${track.title}`.slice(0, 46).padEnd(46);
    const input = inputFor(track.audioUrl);

    if (input === null) {
      console.log(`${String(i + 1).padStart(4)}  ${label} skipped (R2 storage)`);
      skipped++;
      continue;
    }

    const lufs = await measureLoudnessLufs(input);
    if (lufs === null) {
      console.log(`${String(i + 1).padStart(4)}  ${label} FAILED`);
      failed++;
      continue;
    }

    const gain = gainDbFor(lufs);
    console.log(
      `${String(i + 1).padStart(4)}  ${label} ${String(lufs).padStart(7)} LUFS  gain ${gain > 0 ? "+" : ""}${gain} dB`,
    );

    if (!DRY_RUN) {
      await prisma.track.update({ where: { id: track.id }, data: { loudnessLufs: lufs } });
    }
    measured++;
  }

  console.log(
    `\nmeasured ${measured}, failed ${failed}, skipped ${skipped}` +
      `, ${Math.max(0, remaining - measured)} still unmeasured`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
