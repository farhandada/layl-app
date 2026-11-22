/**
 * Which gaps in the stored timelines are breaks: measures them and writes
 * the verdicts beside the timings (lib/break-check.ts, lib/gap-skip.ts).
 *
 *   pnpm breaks:check --all [--dry-run] [--force]
 *   pnpm breaks:check <trackId…> [--dry-run]
 *
 * Needs FORCED_ALIGN_PYTHON, like everything that measures words. Against
 * production, with the usual dotenv override (CLAUDE.md, "Scripts run against
 * production"); check the `--dry-run` count first.
 *
 * Only a recording whose timeline leaves a gap of ten seconds or more is
 * fetched at all — 76 of 1,151 in Nov 2026. The rest have nowhere a break
 * could be and are left exactly as they are: no stamp is written to say so,
 * because the timings already do.
 *
 * A recording already checked by the current checker is skipped unless
 * `--force`. One whose timings were rewritten since by something that builds
 * the row afresh (`pnpm ayat:align`, `pnpm ayat:published`) has lost its
 * stamp with its breaks, and is due again; that is deliberate.
 *
 * Writes nothing but two fields inside `ayahTimings`, and keeps the rows it
 * changed in ~/.cache/forced-align/backups first.
 */
import "dotenv/config";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/app/generated/prisma/client";
import { localCopy } from "@/lib/align-track";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { BREAK_CHECK_VERSION, breakCheckAvailable, checkBreaks } from "@/lib/break-check";
import { breakCandidates, breakLength } from "@/lib/gap-skip";
import { parseEditMap } from "@/lib/edit-map";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const all = args.includes("--all");
  const ids = args.filter((a) => !a.startsWith("--"));
  if (!all && ids.length === 0) {
    console.error("usage: pnpm breaks:check <trackId…> | --all  [--dry-run] [--force]");
    process.exit(1);
  }
  if (!breakCheckAvailable()) {
    console.error("FORCED_ALIGN_PYTHON isn't set: nothing here can measure words.");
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
      durationSeconds: true,
      editMap: true,
      reciter: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  // Who has anywhere to look. The stored length is the header's, which runs
  // long on some files and never short, so judging candidates by it can only
  // list a recording that turns out to have none — the check itself goes by
  // the decoded length.
  const due = tracks.flatMap((t) => {
    const timeline = parseAyahTimeline(t.ayahTimings);
    if (!timeline || timeline.surahNumber !== t.surahNumber) return [];
    const row = t.ayahTimings as Record<string, unknown>;
    if (!force && row.breaksCheck === BREAK_CHECK_VERSION) return [];
    const original = parseEditMap(t.editMap).sourceDurationSeconds ?? t.durationSeconds;
    const candidates = breakCandidates(timeline.timings, original);
    return candidates.length > 0 ? [{ t, timeline, row, candidates }] : [];
  });

  console.log(
    `${tracks.length} timeline(s), ${due.length} with a gap to check${dryRun ? " — dry run, nothing written" : ""}`,
  );

  const backup: { id: string; ayahTimings: unknown }[] = [];
  let found = 0;
  let failed = 0;
  for (const [n, { t, timeline, row }] of due.entries()) {
    const label = `${n + 1}/${due.length} ${t.reciter?.name ?? "?"} · ${t.title}`;
    const copy = await localCopy(t.originalAudioUrl ?? t.audioUrl);
    if ("reason" in copy) {
      failed++;
      console.log(`${label}: couldn't fetch — ${copy.reason}`);
      continue;
    }
    try {
      const check = await checkBreaks(
        copy.filePath,
        timeline.timings,
        timeline.surahNumber,
        `${t.reciter?.name ?? "unknown"} ${t.title} ${t.id.slice(0, 8)}`,
      );
      if (!check) {
        failed++;
        console.log(`${label}: the check didn't run — see the error above`);
        continue;
      }
      found += check.breaks.length;
      const looked = check.candidates
        .map((c) => `${c.where} ${breakLength(c.endSeconds - c.startSeconds)}`)
        .join(", ");
      const kept = check.breaks
        .map((b) => `${b.startSeconds.toFixed(1)}–${b.endSeconds.toFixed(1)} ${b.holds}`)
        .join(", ");
      const length =
        Math.abs(check.audioSeconds - t.durationSeconds) > 5 && !t.originalAudioUrl
          ? `  [stored length ${Math.round(t.durationSeconds)}s, audio ${check.audioSeconds.toFixed(1)}s]`
          : "";
      console.log(`${label}: looked at ${looked || "nothing"} → ${kept || "no break"}${length}`);
      if (!dryRun) {
        backup.push({ id: t.id, ayahTimings: row });
        await prisma.track.update({
          where: { id: t.id },
          data: {
            ayahTimings: { ...row, breaks: check.breaks, breaksCheck: BREAK_CHECK_VERSION } as Prisma.InputJsonValue,
          },
        });
      }
    } finally {
      await copy.cleanup();
    }
  }

  if (backup.length > 0) {
    const dir = path.join(os.homedir(), ".cache", "forced-align", "backups");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `breaks-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    await fs.writeFile(file, JSON.stringify(backup));
    console.log(`rows as they were: ${file}`);
  }
  console.log(`${found} break(s) confirmed on ${due.length - failed} recording(s)${failed ? `, ${failed} not checked` : ""}`);
  await prisma.$disconnect();
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
