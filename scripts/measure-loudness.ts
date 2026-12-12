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
 *   pnpm loudness:measure --jobs 4       # at once (default 4)
 */
import "dotenv/config";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { measureLoudness } from "@/lib/audio-loudness";
import { gainDbFor, TARGET_LUFS } from "@/lib/loudness";
import { prisma } from "@/lib/prisma";
import { downloadToFile, storageKeyFor } from "@/lib/storage";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`);
  const n = i >= 0 ? Number(args[i + 1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const LIMIT = value("limit", 25);
// Several at once: one ebur128 pass keeps one core busy and spends part of
// its time waiting on mp3quran, so four together run about four times as fast.
const JOBS = value("jobs", 4);
const LOCAL_ONLY = flag("local");
const DRY_RUN = flag("dry-run");

const FILES_PREFIX = "/api/files/";

/**
 * What to hand ffmpeg. A stored file is read straight off disk; anything else
 * is a URL ffmpeg can open itself — except an old `/api/files/` address under
 * R2, which only the app could serve, so that one is fetched by key into a
 * temporary file first. It used to be skipped, and a skipped row stays null
 * and comes back at the head of every run.
 */
async function inputFor(audioUrl: string, tmp: string): Promise<string | null> {
  if (!audioUrl.startsWith(FILES_PREFIX)) return audioUrl;
  if (process.env.STORAGE_DRIVER !== "r2") {
    return path.join(
      process.cwd(),
      "storage",
      audioUrl.slice(FILES_PREFIX.length),
    );
  }
  const key = storageKeyFor(audioUrl);
  if (!key) return null;
  const file = path.join(tmp, path.basename(key));
  return (await downloadToFile(key, file)) ? file : null;
}

/** Rows fetched at a time while looking for ones that will measure. */
const PAGE = 50;

async function main() {
  const remaining = await prisma.track.count({
    where: { OR: [{ loudnessLufs: null }, { truePeakDb: null }] },
  });

  // A row that can't be measured stays null, and it is usually near the top
  // of the order below — so taking exactly LIMIT rows meant that once LIMIT of
  // them failed, every later run retried the same ones and measured nothing.
  // Rows are paged instead, past whatever this run has already tried, until
  // LIMIT have been measured or nothing is left.
  const tried: string[] = [];
  const nextPage = () =>
    prisma.track.findMany({
      where: {
        // truePeakDb too: rows measured before the peak column existed can't be
        // boosted safely, so they need another pass rather than being skipped.
        OR: [{ loudnessLufs: null }, { truePeakDb: null }],
        ...(LOCAL_ONLY ? { audioUrl: { startsWith: FILES_PREFIX } } : {}),
        ...(tried.length > 0 ? { id: { notIn: tried } } : {}),
      },
      select: {
        id: true,
        title: true,
        audioUrl: true,
        reciter: { select: { name: true } },
      },
      // Most-played first. A full pass downloads every recording once, so it may
      // be run in batches over days — ordering by what actually gets listened to
      // means the levelling is audible from the first batch instead of after the
      // last one. Recently played breaks ties; insertion order is the fallback.
      orderBy: [
        { playCount: "desc" },
        { lastPlayedAt: { sort: "desc", nulls: "last" } },
        { createdAt: "asc" },
      ],
      take: PAGE,
    });

  console.log(
    `${remaining} unmeasured in total; measuring up to ${LIMIT} now (target ${TARGET_LUFS} LUFS)` +
      (DRY_RUN ? " — dry run, nothing will be written" : ""),
  );

  let measured = 0;
  let failed = 0;
  let skipped = 0;
  let i = -1;
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "loudness-"));

  try {
    for (;;) {
      const page = measured < LIMIT ? await nextPage() : [];
      if (page.length === 0) break;
      const one = async (track: (typeof page)[number]) => {
        tried.push(track.id);
        const n = ++i + 1;
        const label = `${track.reciter.name} — ${track.title}`
          .slice(0, 46)
          .padEnd(46);
        const input = await inputFor(track.audioUrl, tmp).catch(() => null);

        if (input === null) {
          console.log(
            `${String(n).padStart(4)}  ${label} skipped (stored file missing)`,
          );
          skipped++;
          return;
        }

        const reading = await measureLoudness(input);
        if (input.startsWith(tmp)) await fs.rm(input, { force: true });
        if (reading === null) {
          console.log(`${String(n).padStart(4)}  ${label} FAILED`);
          failed++;
          return;
        }

        const gain = gainDbFor(reading.lufs, reading.truePeakDb);
        const wanted = gainDbFor(reading.lufs, -Infinity);
        console.log(
          `${String(n).padStart(4)}  ${label} ${String(reading.lufs).padStart(7)} LUFS  ` +
            `peak ${String(reading.truePeakDb ?? "?").padStart(6)} dBTP  ` +
            `gain ${gain > 0 ? "+" : ""}${gain} dB` +
            (wanted > gain + 0.01
              ? `  (capped from ${wanted > 0 ? "+" : ""}${wanted})`
              : ""),
        );

        if (!DRY_RUN) {
          await prisma.track.update({
            where: { id: track.id },
            data: {
              loudnessLufs: reading.lufs,
              truePeakDb: reading.truePeakDb,
            },
          });
        }
        measured++;
      };
      const batch = page.slice(0, LIMIT - measured);
      for (let at = 0; at < batch.length; at += JOBS) {
        await Promise.all(batch.slice(at, at + JOBS).map(one));
      }
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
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
