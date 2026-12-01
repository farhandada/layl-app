/**
 * Takes partly recited ayat off the ends of stored clips (lib/trim-partial-ayat.ts),
 * then re-measures their follow-along.
 *
 *   pnpm partial-ayat --dry-run              # every clip from a link, nothing written
 *   pnpm partial-ayat --dry-run <id> [...]   # just these
 *   pnpm partial-ayat <id> [...]             # trim these and re-align them
 *   pnpm partial-ayat --screen               # every stored recitation, ends only
 *
 * --screen measures only the first and last 90 seconds of each file, in one
 * batch with the model loaded once (cached in ~/.cache/layl-partial), and
 * lists the ones worth a full --dry-run: 372 files, 37 hours of audio, would
 * be three hours measured whole (Dec 1 2026). A window may place words
 * differently from the whole file, so it only ever nominates.
 *
 * "Clips" are tracks from a link (Instagram, TikTok, YouTube) or an upload:
 * mp3quran's full surahs open on the Basmala and are never in scope. Against
 * production, override dotenv as CLAUDE.md says, with FORCED_ALIGN_PYTHON.
 */
import "dotenv/config";
import { execFile } from "node:child_process";
import { existsSync, promises as fs, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { prisma } from "../lib/prisma";
import { wordsForCheck } from "../lib/cut-check";
import { keepRanges, parseEditMap, wholeTrack } from "../lib/edit-map";
import { findPartialAyat } from "../lib/partial-ayat";
import { storageKeyFor } from "../lib/storage";
import { localCopy } from "../lib/align-track";
import { alignTrack } from "../lib/align-track";
import { trimPartialAyat } from "../lib/trim-partial-ayat";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const ids = args.filter((a) => !a.startsWith("--"));
const run = promisify(execFile);
const CACHE = path.join(os.homedir(), ".cache", "layl-partial");
const WINDOW = 90;

async function screen() {
  const tracks = await prisma.track.findMany({
    where: { surahNumber: { not: null }, NOT: { audioUrl: { contains: "mp3quran" } } },
    select: { id: true, title: true, surahNumber: true, ayahStart: true, ayahEnd: true, audioUrl: true, originalAudioUrl: true, editMap: true },
    orderBy: { createdAt: "asc" },
  });
  await fs.mkdir(CACHE, { recursive: true });
  const todo: { audio: string; out: string }[] = [];
  const plan: { t: (typeof tracks)[number]; parts: { out: string; offset: number }[]; duration: number }[] = [];
  let i = 0;
  // Four downloads at a time.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < tracks.length) {
      const t = tracks[i++];
      const url = t.originalAudioUrl ?? t.audioUrl;
      if (!storageKeyFor(url)) continue;
      const base = path.join(CACHE, `${t.id}-${path.basename(url, ".mp3")}`);
      const head = `${base}-head.json`, tail = `${base}-tail.json`;
      const headMp3 = `${base}-head.mp3`, tailMp3 = `${base}-tail.mp3`;
      const durFile = `${base}.dur`;
      if (!existsSync(durFile)) {
        const copy = await localCopy(url);
        if ("reason" in copy) { console.log(`skip ${t.id}: ${copy.reason}`); continue; }
        try {
          const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", copy.filePath]);
          const d = Number(stdout.trim());
          await run("ffmpeg", ["-v", "error", "-y", "-i", copy.filePath, "-t", String(WINDOW), "-c", "copy", headMp3]);
          if (d > WINDOW * 2) await run("ffmpeg", ["-v", "error", "-y", "-ss", String(d - WINDOW), "-i", copy.filePath, "-c", "copy", tailMp3]);
          await fs.writeFile(durFile, String(d));
        } finally {
          await copy.cleanup();
        }
      }
      const duration = Number(await fs.readFile(durFile, "utf8"));
      const long = duration > WINDOW * 2;
      const parts = [{ out: head, offset: 0 }];
      if (long) parts.push({ out: tail, offset: duration - WINDOW });
      if (!existsSync(head)) todo.push({ audio: headMp3, out: head });
      if (long && !existsSync(tail)) todo.push({ audio: tailMp3, out: tail });
      plan.push({ t, parts, duration });
    }
  }));
  console.log(`${plan.length} recitations, ${todo.length} windows to measure`);
  if (todo.length) {
    const jobs = path.join(CACHE, "jobs.json");
    await fs.writeFile(jobs, JSON.stringify(todo));
    await run(process.env.FORCED_ALIGN_PYTHON!, [path.join(process.cwd(), "scripts", "ctc_words.py"), "--batch", jobs], { maxBuffer: 64 << 20, timeout: 6 * 3600_000 });
  }
  let flagged = 0;
  for (const { t, parts, duration } of plan) {
    const map = parseEditMap(t.editMap);
    const ranges = keepRanges({ ...map, segments: map.segments.length ? map.segments : wholeTrack(duration) }, duration);
    const kept = (x: number) => ranges.some((g) => x >= g.start && x < g.end);
    // Each window judges only its own end: with nothing placed in a long
    // recording's last 90 seconds, the first screen read its end off the
    // opening window instead.
    const judge = (p: (typeof parts)[number]) => {
      if (!existsSync(p.out)) return null;
      const raw = (JSON.parse(readFileSync(p.out, "utf8")) as { text: string; start: number; end: number }[])
        .map((w) => ({ ...w, start: w.start + p.offset, end: w.end + p.offset }));
      return findPartialAyat(wordsForCheck(raw), t.surahNumber!, null, kept);
    };
    const one = parts.length === 1;
    const h = judge(parts[0]);
    const tl = one ? h : judge(parts[1]);
    const head = h?.head ?? null;
    const tail = tl?.tail ?? null;
    const none = one && !!h?.noWholeAyah;
    const unsure = [...(h?.unsure.filter((u) => u.startsWith("opens")) ?? []), ...(tl?.unsure.filter((u) => u.startsWith("ends")) ?? [])]
      .filter((u) => one || !u.includes("no whole ayah"));
    if (!head && !tail && !none && !unsure.length) continue;
    flagged++;
    console.log(`${t.id} ${t.surahNumber}:${t.ayahStart ?? "–"}-${t.ayahEnd ?? "–"} ${t.title}` +
      (head ? `\n    head: ${head.detail}` : "") + (tail ? `\n    tail: ${tail.detail}` : "") +
      (none ? "\n    NO WHOLE AYAH" : "") + (unsure.length ? `\n    unsure: ${unsure.join("; ")}` : ""));
  }
  console.log(`${flagged} of ${plan.length} nominated`);
}

async function main() {
  if (args.includes("--screen")) return screen();
  const tracks = await prisma.track.findMany({
    where: ids.length
      ? { id: { in: ids } }
      : { surahNumber: { not: null }, NOT: { audioUrl: { contains: "mp3quran" } }, sourceUrl: { not: null, startsWith: "http" } },
    select: { id: true, title: true, surahNumber: true, ayahStart: true, ayahEnd: true, sourceUrl: true },
    orderBy: { createdAt: "asc" },
  });
  console.log(`${tracks.length} track(s)${dryRun ? ", dry run" : ""}`);
  const tally: Record<string, number> = {};
  for (const [i, t] of tracks.entries()) {
    const label = `${t.surahNumber}:${t.ayahStart ?? "–"}-${t.ayahEnd ?? "–"}`;
    let line: string;
    try {
      const r = await trimPartialAyat(t.id, { dryRun });
      tally[r.kind] = (tally[r.kind] ?? 0) + 1;
      if (r.kind === "trimmed" || r.kind === "wouldTrim") {
        const show = (x: { ayahStart: number | null; ayahEnd: number | null }) => `${x.ayahStart ?? "–"}-${x.ayahEnd ?? "–"}`;
        line = `${r.kind.toUpperCase()} ${show(r.wasRange)} → ${show(r.range)}` +
          (r.head ? `\n      head: cut to ${r.head.endSeconds.toFixed(2)}s — ${r.head.detail}` : "") +
          (r.tail ? `\n      tail: cut from ${r.tail.startSeconds.toFixed(2)}s — ${r.tail.detail}` : "") +
          (r.refused.length ? `\n      also: ${r.refused.join("; ")}` : "");
        if (r.kind === "trimmed") {
          const a = await alignTrack(t.id);
          line += a.ok ? `\n      aligned ${a.firstAyah}-${a.lastAyah} (${a.method}, coverage ${a.coverage.toFixed(2)})` : `\n      not aligned: ${a.reason}`;
        }
      } else if (r.kind === "noWholeAyah") {
        line = `NO WHOLE AYAH — ${r.found.unsure.join("; ")}`;
      } else if (r.kind === "whole") {
        line = `whole${r.note ? ` (${r.note})` : ""}`;
      } else if (r.kind === "skipped") {
        line = `skipped: ${r.reason}`;
      } else {
        line = "?";
      }
    } catch (err) {
      tally.error = (tally.error ?? 0) + 1;
      line = `ERROR ${String(err).slice(0, 300)}`;
    }
    console.log(`[${i + 1}/${tracks.length}] ${t.id} ${label} ${t.title} — ${line}`);
  }
  console.log(JSON.stringify(tally));
}

main().finally(() => prisma.$disconnect());
