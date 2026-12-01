/**
 * Asks every stored cut whether it leaves every ayah whole (`lib/cut-check.ts`).
 *
 *   pnpm cuts:check                    # every published track with a cut
 *   pnpm cuts:check <id…>              # just these
 *   pnpm cuts:check --clips <dir>      # also a join clip per hard flag, to hear
 *
 * Read-only. Each original is downloaded once and measured once into a cache
 * (`CUTS_CACHE`, default ~/.cache/layl-cuts: <id>.mp3 and <id>.words.json),
 * all of them in ONE `ctc_words.py --batch` run — one model load, not one per
 * track. A first run over ~150 recordings is about an hour of measuring;
 * after that it reads the cache and takes a minute or two. The measurement is
 * of the original, which a cut never changes, so the cache never goes stale.
 * Needs FORCED_ALIGN_PYTHON for anything not yet cached.
 *
 * Against production as the other scripts are (see CLAUDE.md, "Scripts run
 * against production by overriding dotenv").
 */
import "dotenv/config";
import { promises as fs, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { prisma } from "../lib/prisma";
import { loudnessEnvelope } from "../lib/audio-onset";
import { loadBySurah } from "../lib/quran-corpus";
import { checkCut, joinReadsWhole, nearestPlaced, wordsForCheck, type CutIssue } from "../lib/cut-check";

type Seg = { start: number; end: number; keep: boolean };
type EditMap = { segments?: Seg[]; sourceDurationSeconds?: number } | null;
const args = process.argv.slice(2);
const clipsAt = args.indexOf("--clips");
const CLIPS = clipsAt >= 0 ? args[clipsAt + 1] : null;
// Without --clips, clipsAt + 1 is 0: the first id must not be taken for its value.
const ids = args.filter((a, i) => !a.startsWith("--") && (clipsAt < 0 || i !== clipsAt + 1));
const HEAR = args.includes("--hear");
const DIR = process.env.CUTS_CACHE ?? path.join(os.homedir(), ".cache/layl-cuts");

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}

function hear(mp3: string, from: number, seconds: number): string {
  if (from < 0) { seconds += from; from = 0; }
  const wav = path.join(os.tmpdir(), `cuts-check-${process.pid}-${Math.random().toString(36).slice(2)}.wav`);
  try {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(from), "-t", String(seconds), "-i", mp3, "-ar", "16000", "-ac", "1", wav]);
    const model = process.env.WHISPER_MODEL ?? path.join(os.homedir(), ".cache/whisper-models/ggml-quran-base.bin");
    return execFileSync("whisper-cli", ["-m", model, "-l", "ar", "-f", wav, "-nt"], { stdio: ["ignore", "pipe", "ignore"] }).toString().replace(/\s+/g, " ").trim();
  } catch { return "(could not transcribe)"; } finally { fs.rm(wav, { force: true }).catch(() => {}); }
}

(async () => {
  await fs.mkdir(DIR, { recursive: true });
  const tracks = await prisma.track.findMany({
    // Named ids are checked whether published or not: a draft's cuts are the
    // ones that most need asking before it goes out (Dec 1 2026, Majid
    // Rahman's TikTok drafts came back "0 tracks" when named).
    where: { originalAudioUrl: { not: null }, ...(ids.length ? { id: { in: ids } } : { publishedAt: { not: null } }) },
    select: { id: true, title: true, surahNumber: true, editMap: true, originalAudioUrl: true, durationSeconds: true, reciter: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const withCut = tracks.filter((t) => ((t.editMap as EditMap)?.segments ?? []).some((s: Seg) => !s.keep));
  console.error(`${withCut.length} tracks with cuts; cache ${DIR}`);
  await pool(withCut, 8, async (t) => {
    const f = path.join(DIR, `${t.id}.mp3`);
    if (existsSync(f)) return;
    const res = await fetch(t.originalAudioUrl!);
    if (!res.ok) throw new Error(`${t.id}: ${res.status}`);
    await fs.writeFile(f, Buffer.from(await res.arrayBuffer()));
  });
  const jobs = withCut
    .filter((t) => !existsSync(path.join(DIR, `${t.id}.words.json`)))
    .map((t) => ({ audio: path.join(DIR, `${t.id}.mp3`), out: path.join(DIR, `${t.id}.words.json`) }));
  if (jobs.length) {
    if (!process.env.FORCED_ALIGN_PYTHON) throw new Error(`${jobs.length} recordings not measured yet; set FORCED_ALIGN_PYTHON`);
    console.error(`measuring ${jobs.length} in one batch`);
    await fs.writeFile(path.join(DIR, "jobs.json"), JSON.stringify(jobs));
    await new Promise<void>((res, rej) => {
      const p = spawn(process.env.FORCED_ALIGN_PYTHON!, ["scripts/ctc_words.py", "--batch", path.join(DIR, "jobs.json")], { stdio: ["ignore", "ignore", "inherit"] });
      p.on("exit", (c) => (c === 0 ? res() : rej(new Error(`ctc_words exit ${c}`))));
    });
  }
  if (CLIPS) await fs.mkdir(CLIPS, { recursive: true });

  const report: string[] = [];
  let cuts = 0, hard = 0, soft = 0, clean = 0, heardOk = 0, listen = 0;
  await pool(withCut, 4, async (t) => {
    const mp3 = path.join(DIR, `${t.id}.mp3`);
    const words = wordsForCheck(JSON.parse(await fs.readFile(path.join(DIR, `${t.id}.words.json`), "utf8")));
    const env = await loudnessEnvelope(mp3);
    const segs = (t.editMap as EditMap)!.segments!;
    const total = (t.editMap as EditMap)?.sourceDurationSeconds ?? segs[segs.length - 1].end;
    const kept = (x: number) => segs.some((s) => s.keep && x >= s.start && x < s.end);
    const lines: string[] = [];
    let n = 0;
    for (const c of segs.filter((s) => !s.keep)) {
      cuts++;
      const issues: CutIssue[] = checkCut(c, words, t.surahNumber, env, kept, total);
      if (!issues.length) { clean++; continue; }
      const isHard = issues.some((i) => i.severity === "hard");
      if (isHard) hard++; else soft++;
      lines.push(`   ${isHard ? "HARD" : "soft"} cut ${c.start.toFixed(2)}-${c.end.toFixed(2)}: ` + issues.map((i) => `${i.kind}@${i.at.toFixed(2)} (${i.detail})`).join("; "));
      let needEar = isHard;
      if (HEAR) {
        // A flag is confirmed or not by what the join says, by the Qur'an model
        // (it keeps a partial tail word where the general one drops it; see
        // timings:confirm): the kept side before must end on its ayah's last
        // word and the kept side after must open on an ayah's first word. The
        // sound check alone flagged 125 cuts on its first run; read this way
        // the real ones were the joins whose words did not line up.
        const { prev: kb, next: ka } = nearestPlaced(words, c);
        const ay = (p: typeof kb) => (p ? loadBySurah().get(p.surah)?.[p.ayah - 1] : undefined);
        const opening = c.start <= 1, tail = c.end >= total - 0.05;
        const beforeText = opening ? null : hear(mp3, c.start - 6, 6);
        const afterText = tail ? null : hear(mp3, c.end, 6);
        const { beforeOk, afterOk } = joinReadsWhole(beforeText, afterText, kb, ka);
        const ok = beforeOk && afterOk;
        if (ok) heardOk++; else listen++;
        needEar = !ok;
        lines.push(`      ${ok ? "heard ok" : "LISTEN"}${beforeOk ? "" : " (before)"}${afterOk ? "" : " (after)"}`);
        if (!opening) lines.push(`      before: ${beforeText}${kb ? `   [${kb.surah}:${kb.ayah} ends …${ay(kb)?.text.split(" ").slice(-2).join(" ")}]` : ""}`);
        if (!tail) lines.push(`      after:  ${afterText}${ka ? `   [${ka.surah}:${ka.ayah} opens ${ay(ka)?.text.split(" ").slice(0, 2).join(" ")}…]` : ""}`);
      }
      if (CLIPS && needEar) {
        // What the join sounds like: six seconds kept before, six after.
        const out = path.join(CLIPS, `${t.id}-${++n}.mp3`);
        const a = Math.max(0, c.start - 6), b = c.end;
        // aresample after the concat: without it lame refuses the joined frames.
        try {
          execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp3, "-filter_complex",
            `[0]atrim=${a}:${c.start},asetpts=PTS-STARTPTS[x];[0]atrim=${b}:${b + 6},asetpts=PTS-STARTPTS[y];[x][y]concat=n=2:v=0:a=1,aresample=44100[o]`,
            "-map", "[o]", out], { stdio: ["ignore", "ignore", "pipe"] });
        } catch { lines.push(`   (no clip for ${out})`); }
      }
    }
    if (lines.length) report.push(`${t.id} ${t.reciter?.name} | ${t.title}\n${lines.join("\n")}`);
  });
  console.log(report.sort().join("\n"));
  console.log(`\n${cuts} cuts on ${withCut.length} tracks: ${clean} clean, ${soft} soft, ${hard} hard` + (HEAR ? `; of the flagged, ${heardOk} heard ok, ${listen} to listen to` : ""));
  process.exit(0);
})();
