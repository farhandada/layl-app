/**
 * Which gaps in the stored timelines are breaks: measures them and writes
 * the verdicts beside the timings (lib/break-check.ts, lib/gap-skip.ts).
 *
 *   pnpm breaks:check --all [--dry-run] [--force]
 *   pnpm breaks:check <trackId…> [--dry-run]
 *   pnpm breaks:check --all --from <dir>      write what a dry run kept
 *   pnpm breaks:check --all --dry-run --skip-kept   measure only what
 *       BREAKS_KEEP_WORDS has no evidence for yet (a run cut short)
 *
 * Needs FORCED_ALIGN_PYTHON, like everything that measures words. Against
 * production, with the usual dotenv override (CLAUDE.md, "Scripts run against
 * production"); check the `--dry-run` count first.
 *
 * A recording is fetched if its timeline leaves a gap of ten seconds or more
 * (76 of 1,151 in Nov 2026), or if it was timed by a machine rather than
 * published — those also get `readAlong`, the share of words heard that
 * belong to the ayah lit when they were said (lib/read-along.ts), which is
 * what decides whether follow-along is offered. A published timeline with no gap is left
 * exactly as it is: no stamp is written to say so, because the timings
 * already do.
 *
 * A recording already checked by the current checker is skipped unless
 * `--force`. One whose timings were rewritten since by something that builds
 * the row afresh (`pnpm ayat:align`, `pnpm ayat:published`) has lost its
 * stamp with its breaks, and is due again; that is deliberate.
 *
 * The way to run it over a whole library is twice. First `--dry-run` with
 * `BREAKS_KEEP_WORDS=<dir>`, which fetches and measures everything and keeps
 * the evidence; then every break it names is listened to by some other
 * means (a level meter, a transcript) — on the first such run that caught
 * the model leaving a repeated ayah out. Then `--from <dir>` writes the
 * verdicts from what was kept, judged by the rule as it stands, without a
 * second fetch. Evidence measured against timings that have since changed is
 * refused.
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
import {
  BREAK_CHECK_VERSION,
  breakCheckAvailable,
  checkBreaks,
  judgeKept,
  type BreakCheck,
  type KeptEvidence,
} from "@/lib/break-check";
import { breakCandidates, breakLength } from "@/lib/gap-skip";
import { parseEditMap } from "@/lib/edit-map";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const skipKept = args.includes("--skip-kept");
  const keptDir = process.env.BREAKS_KEEP_WORDS;
  const alreadyKept = skipKept && keptDir ? new Set(await fs.readdir(keptDir).catch(() => [] as string[])) : null;
  const all = args.includes("--all");
  const fromAt = args.indexOf("--from");
  const fromDir = fromAt === -1 ? null : args[fromAt + 1];
  // Not `i !== fromAt + 1`: with no --from that is index 0, and the first id
  // given was silently dropped.
  const ids = args.filter((a, i) => !a.startsWith("--") && !(fromAt !== -1 && i === fromAt + 1));
  if ((!all && ids.length === 0) || (fromAt !== -1 && !fromDir)) {
    console.error("usage: pnpm breaks:check <trackId…> | --all  [--dry-run] [--force] [--from <dir>]");
    process.exit(1);
  }
  const evidence = fromDir ? await readKept(fromDir) : null;
  if (!evidence && !breakCheckAvailable()) {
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
    // The file name keep() gives this recording's evidence.
    if (alreadyKept?.has(`${keptLabel(t).replace(/[^\w.-]+/g, "_")}.json`)) return [];
    const original = parseEditMap(t.editMap).sourceDurationSeconds ?? t.durationSeconds;
    const candidates = breakCandidates(timeline.timings, original);
    return candidates.length > 0 || timeline.method !== "published" ? [{ t, timeline, row, candidates }] : [];
  });

  console.log(
    `${tracks.length} timeline(s), ${due.length} with a gap to check${dryRun ? " — dry run, nothing written" : ""}`,
  );

  const backup: { id: string; ayahTimings: unknown }[] = [];
  let found = 0;
  let failed = 0;
  for (const [n, { t, timeline, row }] of due.entries()) {
    const label = `${n + 1}/${due.length} ${t.reciter?.name ?? "?"} · ${t.title}`;
    let cleanup = async () => {};
    try {
      let check: BreakCheck | null;
      if (evidence) {
        // By the whole label. The first run kept only the id's first eight
        // characters, which a batch import shares across a hundred tracks.
        const mine = evidence.filter((k) => k.label === keptLabel(t) || k.label === keptLabel(t, 8));
        if (mine.length !== 1) {
          failed++;
          console.log(`${label}: ${mine.length ? "more than one recording" : "nothing"} kept for it in ${fromDir}`);
          continue;
        }
        // The evidence is for the gaps that were there when it was measured.
        const now = breakCandidates(timeline.timings, mine[0].audioSeconds).filter(
          (c) => c.startSeconds < mine[0].audioSeconds,
        );
        const then = mine[0].heard.map((h) => h.candidate);
        const same =
          now.length === then.length &&
          now.every(
            (c, i) =>
              Math.abs(c.startSeconds - then[i].startSeconds) < 0.01 &&
              Math.abs(c.endSeconds - then[i].endSeconds) < 0.01,
          );
        if (!same) {
          failed++;
          console.log(`${label}: its timings have changed since it was measured — measure it again`);
          continue;
        }
        if (mine[0].quietBar === undefined) {
          failed++;
          console.log(`${label}: kept by an older checker — measure it again`);
          continue;
        }
        check = {
          breaks: judgeKept(mine[0]),
          candidates: now,
          audioSeconds: mine[0].audioSeconds,
          quietBar: mine[0].quietBar,
          readAlong: mine[0].readAlong ?? null,
          wholeWords: mine[0].wholeWords ?? [],
          passChecks: mine[0].passChecks ?? [],
          passes: (mine[0].passChecks ?? [])
            .filter((p) => p.confirmed)
            .map(({ ayah, startSeconds, endSeconds }) => ({ ayah, startSeconds, endSeconds })),
        };
      } else {
        const copy = await localCopy(t.originalAudioUrl ?? t.audioUrl);
        if ("reason" in copy) {
          failed++;
          console.log(`${label}: couldn't fetch — ${copy.reason}`);
          continue;
        }
        cleanup = copy.cleanup;
        check = await checkBreaks(
          copy.filePath,
          timeline.timings,
          timeline.surahNumber,
          keptLabel(t),
        );
      }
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
      const lit = check.readAlong === null ? "" : `  read-along ${check.readAlong.toFixed(3)}`;
      const passed = check.passChecks.length
        ? `  passes ${check.passes.length}/${check.passChecks.length} confirmed (${check.passChecks
            .map((p) => `${p.confirmed ? "✓" : "✗"}${p.ayah}@${p.startSeconds.toFixed(0)}`)
            .join(" ")})`
        : "";
      const bar = check.quietBar > 10.05 ? `  quiet bar ${check.quietBar.toFixed(1)}s` : "";
      console.log(`${label}: looked at ${looked || "nothing"} → ${kept || "no break"}${lit}${passed}${bar}${length}`);
      if (!dryRun) {
        backup.push({ id: t.id, ayahTimings: row });
        await prisma.track.update({
          where: { id: t.id },
          data: {
            ayahTimings: {
              ...row,
              breaks: check.breaks,
              breaksCheck: BREAK_CHECK_VERSION,
              readAlong: check.readAlong,
              passes: check.passes,
            } as Prisma.InputJsonValue,
          },
        });
      }
    } catch (err) {
      // One recording's failure is that recording's: a DNS blip reaching R2
      // ended a whole dry run 14 recordings in (Nov 22 2026).
      failed++;
      console.log(`${label}: failed — ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      await cleanup();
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

/** What a recording's kept evidence is filed under. */
function keptLabel(
  t: { id: string; title: string; reciter: { name: string } | null },
  idLength = t.id.length,
): string {
  return `${t.reciter?.name ?? "unknown"} ${t.title} ${t.id.slice(0, idLength)}`;
}

/** Every recording's evidence in a BREAKS_KEEP_WORDS directory. */
async function readKept(dir: string): Promise<KeptEvidence[]> {
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
  return Promise.all(
    files.map(async (f) => JSON.parse(await fs.readFile(path.join(dir, f), "utf8")) as KeptEvidence),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
