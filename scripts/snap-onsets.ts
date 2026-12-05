/**
 * Moves stored aligner-made ayah starts onto where each ayah's voice begins
 * (snapStartsToVoice in lib/audio-onset.ts).
 *
 *   pnpm timings:snap [trackId…] [--all] [--dry-run]
 *
 * Alignment applies this as it measures (`moveStart` in withMeasuredTimes);
 * this brings timelines aligned before that up to it without re-running
 * alignment. Re-measuring with `ayat:align --refine` was tried first and moved
 * other ayat by seconds — Al-Qalam 1 from 4.56s to 9.31s — so a fix to the
 * starts is applied to the stored starts and nothing else.
 *
 * The rule was proven against exact truth (`pnpm timings:bench whatif`, six
 * reciters, 1,068 ayat): earlier whenever the voice began before the start,
 * later only when it is clearly early and then short of the onset — right
 * 85% -> 96%, late 7 -> 3, early 124 -> 16. Until Nov 2026 this moved starts
 * earlier only, by the first frame 8 dB over the pause (onsetNear), which the
 * same benchmark showed taking breaths and the previous ayah's tail for a
 * start, and which could never fix an ayah lit early — the owner's one
 * "early" verdict.
 *
 * Forced timelines only: mp3quran's published ones are theirs, and a whisper
 * start is wrong by more than an onset can fix. Idempotent: a moved start
 * finds its own onset again and stays. Every timeline it changes is written
 * to a backup file first, so a run can be put back exactly.
 */
import "dotenv/config";
import { measureWordsAfter } from "@/lib/words-after";
import { prisma } from "@/lib/prisma";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loudnessEnvelopeOfStored, snapStartsToVoice } from "@/lib/audio-onset";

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
  const backupDir = path.join(os.homedir(), ".cache", "forced-align", "backups");
  await fs.mkdir(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `snap-voice-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const backup: { id: string; ayahTimings: unknown }[] = [];
  for (const t of tracks) {
    const row = t.ayahTimings as { timings: Timing[] } & Record<string, unknown>;
    // Stored times are offsets into the original.
    const env = await loudnessEnvelopeOfStored(t.originalAudioUrl ?? t.audioUrl).catch(() => null);
    if (!env) {
      console.log(`  ${t.title}: couldn't decode, left as it is`);
      continue;
    }
    const { timings, moved } = snapStartsToVoice(row.timings, env);
    total += moved;
    console.log(`  ${t.title}: ${moved} of ${timings.length} starts moved`);
    if (moved && !dryRun) {
      backup.push({ id: t.id, ayahTimings: row });
      await fs.writeFile(backupFile, JSON.stringify(backup));
      await prisma.track.update({ where: { id: t.id }, data: { ayahTimings: { ...row, timings } } });
    }
  }
  console.log(`\n${total} starts ${dryRun ? "would move" : "moved"}`);
  if (backup.length) console.log(`previous timelines of ${backup.length} tracks saved to ${backupFile}`);
  await prisma.$disconnect();
  measureWordsAfter(backup.map((b) => b.id));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
