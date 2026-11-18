/**
 * Backfills the follow-along timeline over tracks that don't have one.
 *
 *   pnpm ayat:align <trackId>        one track
 *   pnpm ayat:align --played         everything you've actually listened to
 *   pnpm ayat:align --all            the whole library
 *   pnpm ayat:align --all --under 10 ...but only recitations under 10 minutes
 *   pnpm ayat:align --all --force    re-align even what is already current
 *   pnpm ayat:align --played --refine  keep the ayat already found, re-measure when
 *   pnpm ayat:align --all --dry-run  say what would be done, write nothing
 *   pnpm ayat:align --all --force --include-published
 *                                    ...replacing mp3quran's own timings too
 *                                    (left alone otherwise, whatever their version)
 *   pnpm ayat:align <ids…> --include-published --only-repeats
 *                                    ...but only where the reciter goes back
 *                                    over ayat, which published timings can't show
 *
 * Run it at home, and mind what "at home" is worth. Transcribing a recording
 * end to end measured between 0.14x and 0.44x realtime on an M4, so the 260
 * hours in the library is upwards of 40 hours of whisper there — but the same
 * work on a GitHub runner measured 1.35x to 1.61x, four to five times slower,
 * which is the difference between a backfill being free and it being a bill.
 * Every track streamed from mp3quran has to be fetched first, too.
 *
 * `--played` exists because the whole library is almost never the job you
 * want: the tracks worth aligning are the ones being listened to.
 *
 * `--under` exists because the whole library is also badly distributed. The
 * cost is concentrated in a few long recitations while the *count* is
 * concentrated in short ones — measured over the 1,125 unaligned tracks in the
 * library, those under ten minutes are 677 of them, 60%, for 40 of the 258
 * hours. So `--all --under 10` buys most of the library back in about a tenth
 * of the time, and the whole-surah recitations that dominate the remainder can
 * wait for a night when nothing else needs the machine.
 *
 * Safe to stop and restart, and that is now true of a re-align too. A track is
 * skipped when its timeline was written by the **current** aligner —
 * AYAH_TIMELINE_VERSION — rather than merely existing, so a run interrupted
 * after a version bump resumes by being started again. It used to be skipped
 * on existence alone, which meant the only way to redo stale timings was
 * `--force`, and `--force` has no memory: a run that died two thirds of the way
 * through the Sep 2026 backfill had to redo the lot, because 612 of 613 rows
 * came out byte-identical and nothing in them said which code had written them.
 * `--force` still means "redo it whatever it says", for when the aligner
 * changed in a way that doesn't move the version.
 *
 * `--refine` is the cheap half of a re-align. A stored timeline already says
 * which ayat the recording holds, and that is the expensive question — whisper
 * over the whole file. `--refine` keeps that answer and re-runs only the CTC
 * measurement of when each ayah starts and ends, so it needs
 * FORCED_ALIGN_PYTHON and is pointless without it. A track with nothing stored
 * gets the full alignment regardless.
 *
 * "Current" also means *measured*, wherever measuring is possible. With
 * FORCED_ALIGN_PYTHON set, a row whisper timed is stale however new its
 * version — otherwise every recitation the import worker aligns, on a runner
 * with no torch, would be stamped current and never come back for the pass
 * that makes it accurate. That is how the whole library sat whisper-timed for
 * two months after forced alignment shipped.
 *
 * `--dry-run` answers "how far through are we" without starting hours of
 * whisper to find out. The header alone used to be the only way to ask, and
 * asking it started the run — so checking on a backfill meant either launching
 * a second one against it or reading a log from the first, and after a version
 * bump the interesting number is not how many tracks are left but how many are
 * left *stale*, which nothing reported at all.
 */
import "dotenv/config";
import { Prisma } from "../app/generated/prisma/client";
import { alignTrack } from "../lib/align-track";
import { AYAH_TIMELINE_VERSION, MEASURED_METHODS } from "../lib/ayah-timeline";
import { forcedAlignAvailable } from "../lib/forced-align";
import { prisma } from "../lib/prisma";

function hhmmss(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}m${String(s).padStart(2, "0")}s`;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const dryRun = args.includes("--dry-run");
  const refineOnly = args.includes("--refine");
  if (refineOnly && !forcedAlignAvailable()) {
    console.error("--refine re-measures with forced alignment; set FORCED_ALIGN_PYTHON");
    process.exit(2);
  }
  const flags = new Set(args.filter((a) => a.startsWith("--")));

  // `--under 10` takes the next argument, so it mustn't be read as a track id.
  const underAt = args.indexOf("--under");
  const underMinutes = underAt >= 0 ? Number(args[underAt + 1]) : null;
  if (underAt >= 0 && (!underMinutes || underMinutes <= 0)) {
    console.error("--under wants a number of minutes, e.g. --under 10");
    process.exit(2);
  }

  const ids = args.filter(
    (a, i) => !a.startsWith("--") && !(underAt >= 0 && i === underAt + 1),
  );

  // Never aligned, or aligned by something older than the current aligner.
  // Two clauses rather than one because they are different questions in SQL:
  // Prisma.DbNull, not null, is how a Json column says SQL NULL — a bare null
  // would mean "the JSON value null", which is a value we never write — and a
  // path comparison against a NULL column is NULL rather than true, so the
  // never-aligned rows have to be asked for separately.
  const stale = {
    OR: [
      { ayahTimings: { equals: Prisma.DbNull } },
      { NOT: { ayahTimings: { path: ["version"], equals: AYAH_TIMELINE_VERSION } } },
      // Safe as a NOT only because every row that reaches it has the key: a
      // path comparison against a missing key is NULL, which NOT leaves NULL,
      // but `method` is written by every version that passes the clause above.
      ...(forcedAlignAvailable()
        ? [
            {
              AND: MEASURED_METHODS.map((method) => ({
                NOT: { ayahTimings: { path: ["method"], equals: method } },
              })),
            },
          ]
        : []),
    ],
  };

  // Published timelines are mp3quran's own and stay out of every run unless
  // asked for by name — see AlignOptions.overwritePublished. Two clauses for
  // the same SQL NULL reason as above: a bare NOT on the path would drop the
  // never-aligned rows too.
  const includePublished = flags.has("--include-published");
  const notPublished = {
    OR: [
      { ayahTimings: { equals: Prisma.DbNull } },
      { NOT: { ayahTimings: { path: ["method"], equals: "published" } } },
    ],
  };

  const where = {
    surahNumber: { not: null },
    AND: [force ? {} : stale, includePublished ? {} : notPublished],
    ...(flags.has("--played") ? { playCount: { gt: 0 } } : {}),
    ...(underMinutes ? { durationSeconds: { lte: underMinutes * 60 } } : {}),
    ...(ids.length > 0 ? { id: { in: ids } } : {}),
  };

  if (ids.length === 0 && !flags.has("--all") && !flags.has("--played")) {
    console.error(
      "usage: pnpm ayat:align <trackId> | --played | --all" +
        "  [--under <minutes>] [--refine] [--force] [--dry-run]",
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
  // Two figures because the hardware decides which one you get, and quoting
  // only the laptop's was how a run got sized at 248 minutes, given a 180
  // minute budget, and cancelled two thirds of the way through. The high end
  // is what a GitHub runner actually did over seven recordings; the low end is
  // an M4. Both are underestimates on an edited track, since alignment runs on
  // the *original*, which is longer than the durationSeconds stored here by
  // however much was cut.
  console.log(
    `${tracks.length} track(s)${underMinutes ? ` under ${underMinutes}m` : ""}, ` +
      `${hhmmss(total)} of audio — ` +
      `expect ${hhmmss(total * 0.25)} of whisper on a fast laptop, ` +
      `nearer ${hhmmss(total * 1.6)} on a CI runner\n`,
  );

  // Split by *why* each track is in scope. After a version bump the number
  // that matters is how many carry timings that no longer mean what the
  // aligner writes, which is invisible in a plain total: a backfill halfway
  // through looks identical to one that hasn't started.
  const neverAligned = await prisma.track.count({
    where: { ...where, ayahTimings: { equals: Prisma.DbNull } },
  });
  console.log(`  never aligned            ${String(neverAligned).padStart(5)}`);
  console.log(
    `  stale or not measured    ` +
      `${String(tracks.length - neverAligned).padStart(5)}\n`,
  );
  console.log(
    forcedAlignAvailable()
      ? `  forced alignment: on${refineOnly ? ", refining stored timelines" : ""}\n`
      : "  forced alignment: OFF — FORCED_ALIGN_PYTHON is unset, timings will be whisper's\n",
  );

  if (dryRun) {
    console.log("--dry-run: nothing written");
    return;
  }

  let done = 0;
  let failed = 0;

  for (const track of tracks) {
    const label = `${track.title} (${hhmmss(track.durationSeconds)})`;
    process.stdout.write(`  ${label} … `);

    const started = Date.now();

    // One track's failure must not end the run. This walks the whole library
    // over days, and a single unhandled error — a database connection dropping
    // as Neon idles, a recitation whose audio has gone — used to take the
    // remaining hundreds down with it: measured, a run stopped at 154 of 1,142
    // because one update landed on a closed connection. Everything already
    // written stays written, so the cost of carrying on is nothing.
    let result: Awaited<ReturnType<typeof alignTrack>>;
    try {
      result = await alignTrack(track.id, {
        refineOnly,
        overwritePublished: includePublished,
        onlyIfRepeats: flags.has("--only-repeats"),
      });
    } catch (err) {
      failed++;
      const why = String(err).split("\n")[0].slice(0, 120);
      console.log(`errored — ${why} [${((Date.now() - started) / 1000).toFixed(0)}s]`);
      continue;
    }
    const took = (Date.now() - started) / 1000;

    if (result.ok) {
      done++;
      console.log(
        `${result.firstAyah}-${result.lastAyah}, ` +
          `${result.matched} matched, coverage ${result.coverage.toFixed(3)}, ` +
          `${result.method} ` +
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
