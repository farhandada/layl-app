/**
 * Moves measured loudness between databases, so a figure is only ever paid
 * for once.
 *
 * Measuring is the expensive half: `loudness:measure` downloads every
 * recording to read it, which is hours of bandwidth over a full library. The
 * reading itself is a property of the audio, not of the database it was
 * recorded in — so a production database can be filled from a local pass
 * rather than downloading all of it a second time.
 *
 *   pnpm loudness:export --out loudness.json          # from DATABASE_URL
 *   DATABASE_URL=<production> pnpm loudness:apply --in loudness.json
 *
 * Rows are matched on (sourceUrl, sourceStartSeconds) — the pair the schema
 * already holds a unique constraint on, and the only identity that survives
 * between two databases. Track ids do not: they're cuids, minted per insert,
 * so a seeded production row and its local counterpart share nothing else.
 *
 * Applying only ever fills a null. A row that already carries a reading is
 * left alone unless --overwrite says otherwise, on the same principle the
 * plays route backfills durations by: never overwrite a known value with a
 * derived one.
 *
 * One caveat, deliberately not worked around. Loudness is measured on what
 * actually plays, so for a track whose audio was trimmed or cut the reading
 * belongs to that edit. Carrying it to a database whose copy was edited
 * differently transfers a figure that is close rather than exact — the
 * integrated measurement barely moves for a few seconds of trimmed silence,
 * which is what the edits at import are. Seeded tracks, which are the bulk of
 * a library and are never edited, transfer exactly.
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

type Reading = {
  sourceUrl: string;
  sourceStartSeconds: number;
  loudnessLufs: number;
  truePeakDb: number | null;
};

async function exportReadings(outPath: string) {
  const rows = await prisma.track.findMany({
    where: { loudnessLufs: { not: null }, sourceUrl: { not: null } },
    select: {
      sourceUrl: true,
      sourceStartSeconds: true,
      loudnessLufs: true,
      truePeakDb: true,
    },
  });

  const readings: Reading[] = rows.map((r) => ({
    sourceUrl: r.sourceUrl as string,
    sourceStartSeconds: r.sourceStartSeconds,
    loudnessLufs: r.loudnessLufs as number,
    truePeakDb: r.truePeakDb,
  }));

  await fs.writeFile(outPath, JSON.stringify(readings, null, 2));
  console.log(`wrote ${readings.length} readings to ${outPath}`);
}

async function applyReadings(inPath: string, overwrite: boolean) {
  const raw = await fs.readFile(inPath, "utf8");
  const readings = JSON.parse(raw) as Reading[];
  if (!Array.isArray(readings)) throw new Error("expected an array of readings");

  console.log(
    `applying ${readings.length} readings` +
      (overwrite ? " (overwriting existing values)" : " to unmeasured rows only"),
  );

  let filled = 0;
  let missing = 0;
  let alreadySet = 0;

  for (const reading of readings) {
    const existing = await prisma.track.findUnique({
      where: {
        sourceUrl_sourceStartSeconds: {
          sourceUrl: reading.sourceUrl,
          sourceStartSeconds: reading.sourceStartSeconds,
        },
      },
      select: { id: true, loudnessLufs: true },
    });

    // A recording this database doesn't have. Expected when the two libraries
    // aren't identical, so it's counted rather than treated as an error.
    if (!existing) {
      missing++;
      continue;
    }
    if (existing.loudnessLufs !== null && !overwrite) {
      alreadySet++;
      continue;
    }

    await prisma.track.update({
      where: { id: existing.id },
      data: { loudnessLufs: reading.loudnessLufs, truePeakDb: reading.truePeakDb },
    });
    filled++;
  }

  console.log(
    `filled ${filled}, left ${alreadySet} already measured, ${missing} not in this database`,
  );
}

async function main() {
  const out = value("out");
  const inPath = value("in");

  if (out) return exportReadings(out);
  if (inPath) return applyReadings(inPath, flag("overwrite"));

  console.error(
    "Usage:\n" +
      "  pnpm loudness:export --out loudness.json\n" +
      "  pnpm loudness:apply --in loudness.json [--overwrite]",
  );
  process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
