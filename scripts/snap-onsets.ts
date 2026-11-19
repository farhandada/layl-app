/**
 * Moves stored aligner-made ayah starts onto where each ayah's sound begins.
 *
 *   pnpm timings:snap [trackId…] [--all] [--dry-run]
 *
 * Alignment applies this as it measures (`moveStart` in withMeasuredTimes);
 * this brings timelines aligned before that up to it without re-running
 * alignment. Re-measuring with `ayat:align --refine` was tried first and moved
 * other ayat by seconds — Al-Qalam 1 from 4.56s to 9.31s — so a fix to the
 * starts is applied to the stored starts and nothing else.
 *
 * Forced timelines only: mp3quran's published ones are theirs, and a whisper
 * start is wrong by more than an onset can fix. Idempotent — a start already
 * on its onset finds nothing earlier — so a rerun moves nothing.
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { loudnessEnvelopeOfStored, snapStoredStarts } from "@/lib/audio-onset";

type Timing = { ayah: number; startSeconds: number; endSeconds: number };

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const ids = args.filter((a) => !a.startsWith("--"));
  if (ids.length === 0 && !args.includes("--all")) {
    console.error("usage: pnpm timings:snap <trackId…> | --all  [--dry-run]");
    process.exit(2);
  }
  const tracks = await prisma.track.findMany({
    where: {
      ...(ids.length ? { id: { in: ids } } : {}),
      ayahTimings: { path: ["method"], equals: "forced" },
    },
    select: { id: true, title: true, audioUrl: true, originalAudioUrl: true, ayahTimings: true },
    orderBy: { durationSeconds: "asc" },
  });
  console.log(`${tracks.length} forced timeline(s)${dryRun ? " — dry run" : ""}`);
  let total = 0;
  for (const t of tracks) {
    const row = t.ayahTimings as { timings: Timing[] } & Record<string, unknown>;
    // Stored times are offsets into the original.
    const env = await loudnessEnvelopeOfStored(t.originalAudioUrl ?? t.audioUrl).catch(() => null);
    if (!env) {
      console.log(`  ${t.title}: couldn't decode, left as it is`);
      continue;
    }
    const { timings, moved } = snapStoredStarts(row.timings, env);
    total += moved;
    console.log(`  ${t.title}: ${moved} of ${timings.length} starts moved`);
    if (moved && !dryRun) {
      await prisma.track.update({ where: { id: t.id }, data: { ayahTimings: { ...row, timings } } });
    }
  }
  console.log(`\n${total} starts ${dryRun ? "would move" : "moved"}`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
