/**
 * Moves measured facts about the audio between databases, so a figure is only
 * ever paid for once.
 *
 * Two things get measured rather than published: how long a recording runs
 * (the mp3quran API doesn't say) and how loud it is. Both are properties of
 * the audio itself, not of the row they land in — so a production database
 * can be filled from a local pass instead of measuring the whole library a
 * second time.
 *
 *   pnpm measurements:export --out measurements.json      # from DATABASE_URL
 *   DATABASE_URL=<production> pnpm measurements:apply --in measurements.json
 *
 * Rows are matched on (sourceUrl, sourceStartSeconds) — the pair the schema
 * already holds a unique constraint on, and the only identity that survives
 * between two databases. Track ids do not: they're cuids, minted per insert,
 * so a seeded production row and its local counterpart share nothing else.
 *
 * Applying only ever fills a blank, and each field is judged separately: a
 * row that already knows its duration can still be given a loudness. Nothing
 * already set is replaced unless --overwrite says so, on the same principle
 * the plays route backfills durations by — never overwrite a known value with
 * a derived one.
 *
 * Durations can also be rebuilt directly with `pnpm durations:backfill`, which
 * is cheap (ffprobe reads a header over a range request). Loudness cannot: it
 * decodes the whole recording, which is why carrying it matters. On R2,
 * `loudness:measure` can't open a stored file by path at all and skips exactly
 * the uploads and imports, so for those this is the only route.
 *
 * One caveat, deliberately not worked around. Both figures describe what
 * actually plays, so for a track whose audio was trimmed or cut they belong to
 * that edit. Carrying them to a database whose copy was edited differently
 * transfers something close rather than exact. Seeded tracks, which are the
 * bulk of a library and are never edited, transfer exactly.
 */
import "dotenv/config";
import { promises as fs } from "node:fs";
import { prisma } from "@/lib/prisma";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
};

type Measurement = {
  sourceUrl: string;
  sourceStartSeconds: number;
  durationSeconds: number;
  loudnessLufs: number | null;
  truePeakDb: number | null;
};

async function exportMeasurements(outPath: string) {
  const rows = await prisma.track.findMany({
    // Nothing measured means nothing to carry.
    where: {
      sourceUrl: { not: null },
      OR: [{ durationSeconds: { gt: 0 } }, { loudnessLufs: { not: null } }],
    },
    select: {
      sourceUrl: true,
      sourceStartSeconds: true,
      durationSeconds: true,
      loudnessLufs: true,
      truePeakDb: true,
    },
  });

  const measurements: Measurement[] = rows.map((r) => ({
    sourceUrl: r.sourceUrl as string,
    sourceStartSeconds: r.sourceStartSeconds,
    durationSeconds: r.durationSeconds,
    loudnessLufs: r.loudnessLufs,
    truePeakDb: r.truePeakDb,
  }));

  const withLoudness = measurements.filter((m) => m.loudnessLufs !== null).length;
  await fs.writeFile(outPath, JSON.stringify(measurements, null, 2));
  console.log(
    `wrote ${measurements.length} rows to ${outPath} ` +
      `(${withLoudness} with loudness, ${measurements.length - withLoudness} duration only)`,
  );
}

async function applyMeasurements(inPath: string, overwrite: boolean) {
  const raw = await fs.readFile(inPath, "utf8");
  const measurements = JSON.parse(raw) as Measurement[];
  if (!Array.isArray(measurements)) throw new Error("expected an array of measurements");

  console.log(
    `applying ${measurements.length} rows` +
      (overwrite ? " (overwriting what's already set)" : " to blanks only"),
  );

  let durationsFilled = 0;
  let loudnessFilled = 0;
  let untouched = 0;
  let missing = 0;

  for (const m of measurements) {
    const existing = await prisma.track.findUnique({
      where: {
        sourceUrl_sourceStartSeconds: {
          sourceUrl: m.sourceUrl,
          sourceStartSeconds: m.sourceStartSeconds,
        },
      },
      select: { id: true, durationSeconds: true, loudnessLufs: true },
    });

    // A recording this database doesn't have. Expected when the two libraries
    // aren't identical, so it's counted rather than treated as an error.
    if (!existing) {
      missing++;
      continue;
    }

    const data: { durationSeconds?: number; loudnessLufs?: number; truePeakDb?: number | null } =
      {};

    if (m.durationSeconds > 0 && (overwrite || existing.durationSeconds === 0)) {
      data.durationSeconds = m.durationSeconds;
    }
    if (m.loudnessLufs !== null && (overwrite || existing.loudnessLufs === null)) {
      data.loudnessLufs = m.loudnessLufs;
      // Carried together: the ceiling on a lift is derived from both, so a
      // loudness without its peak can't be applied safely.
      data.truePeakDb = m.truePeakDb;
    }

    if (Object.keys(data).length === 0) {
      untouched++;
      continue;
    }

    await prisma.track.update({ where: { id: existing.id }, data });
    if (data.durationSeconds !== undefined) durationsFilled++;
    if (data.loudnessLufs !== undefined) loudnessFilled++;
  }

  console.log(
    `filled ${durationsFilled} durations and ${loudnessFilled} loudness readings; ` +
      `${untouched} already had what this file offers, ${missing} not in this database`,
  );
}

async function main() {
  const out = value("out");
  const inPath = value("in");

  if (out) return exportMeasurements(out);
  if (inPath) return applyMeasurements(inPath, flag("overwrite"));

  console.error(
    "Usage:\n" +
      "  pnpm measurements:export --out measurements.json\n" +
      "  pnpm measurements:apply --in measurements.json [--overwrite]",
  );
  process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
