/**
 * The last step of the automated timing loop: decides, by the words, what
 * the loudness can't — and leaves the owner only what neither can.
 *
 *   pnpm timings:confirm [trackId…] [--top N] [--apply]
 *
 * After `timings:snap`, the judge (voiceOnsetNear, lib/audio-onset.ts) still
 * flags starts lit late where a pause lies between the voice it found and the
 * stored start, and the fix rightly refuses to move a start back across a
 * pause: the voice before it may be the previous ayah's last word. Loudness
 * can't tell that tail from a slow opening — words can. So both are heard:
 * three seconds from the voice the judge found, and three from the stored
 * start, each scored for how many of this ayah's opening words it begins
 * with (letters compared across word breaks, as timings:identity does).
 *
 *   more of the opening from the found voice  ->  late, confirmed: moved there
 *   as much or more from the stored start     ->  the judge heard the ayah
 *                                                 before; nothing to do
 *   neither readable                          ->  To check, for the owner
 *
 * Sampled on production first (Nov 2026): Ta-Ha 34 and Yusuf 84 (Maher) began
 * "ونذكرك كثيرا" and "وتولى عنهم" at the found voice, a second before their
 * stored starts — late. At-Takwir 2 and 11 (Maher) began with ayat 1 and 10's
 * words there, and Ash-Shams 2 (Al-Shuraim) with the "-ha" of ayah 1 — the
 * judge was wrong, and the fix had rightly not moved them.
 *
 * Starts lit early past the margin go to To check too: the fix already moves
 * the clear ones, so what's left is the owner's call. Never replaces a
 * verdict the owner gave. With --apply, every timeline it changes is backed
 * up first, as timings:snap does.
 */
import "dotenv/config";
import { measureWordsAfter } from "@/lib/words-after";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { prisma } from "@/lib/prisma";
import { arabicWords, similarity } from "@/lib/arabic";
import { BASMALA_WORDS, hasPrependedBasmala, loadBySurah } from "@/lib/quran-corpus";
import { publicUrl, storageKeyFor } from "@/lib/storage";
import { EARLY_LIT_SECONDS, SERVED_LEAD_SECONDS, loudnessEnvelope, voiceOnsetNear } from "@/lib/audio-onset";

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const WHISPER_BIN = process.env.WHISPER_BIN || "whisper-cli";
const QURAN_MODEL = path.join(os.homedir(), ".cache", "whisper-models", "ggml-quran-base.bin");
const LATE_SECONDS = 0.03;
const HEAR_SECONDS = 3;
/** How many of an ayah's first words are compared. */
const OPENING_WORDS = 4;

type Timing = { ayah: number; startSeconds: number; endSeconds: number };

/**
 * How many of `opening`'s words, in order, the heard words begin with —
 * allowing one stray word first (a syllable of the ayah before), and
 * comparing letters across word breaks: the Qur'an's spelling joins what a
 * transcript splits.
 */
export function openingRun(heard: string[], opening: string[]): number {
  let best = 0;
  for (let t = 0; t <= 1 && t < heard.length; t++) {
    for (let n = 1; n <= opening.length; n++) {
      const want = opening.slice(0, n).join("");
      let found = false;
      for (let k = 1; k <= n + 1 && t + k <= heard.length; k++) {
        if (similarity(heard.slice(t, t + k).join(""), want) >= 0.75) {
          found = true;
          break;
        }
      }
      if (!found) break;
      best = Math.max(best, n);
    }
  }
  return best;
}

export type Decision = "late" | "judge-wrong" | "unclear";

/** The rule in the header, on its own so it can be tested. */
export function decide(fromVoice: number, fromStored: number, openingLength: number): Decision {
  if (fromVoice >= Math.min(2, openingLength) && fromStored < fromVoice) return "late";
  if (fromStored >= 1 && fromStored >= fromVoice) return "judge-wrong";
  return "unclear";
}

async function localCopy(url: string, dir: string): Promise<string> {
  const key = storageKeyFor(url);
  if (key && process.env.STORAGE_DRIVER !== "r2") return path.join(process.cwd(), "storage", key);
  const src = key ? publicUrl(key) : url;
  const res = await fetch(src);
  if (!res.ok) throw new Error(`fetch ${res.status} ${src}`);
  const file = path.join(dir, "audio" + (path.extname(new URL(src).pathname) || ".mp3"));
  await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

async function hear(audio: string, at: number, dir: string): Promise<string[]> {
  const wav = path.join(dir, "slice.wav");
  await run(FFMPEG, ["-y", "-loglevel", "error", "-ss", String(Math.max(0, at)), "-i", audio, "-t", String(HEAR_SECONDS),
    "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav], { timeout: 60_000 });
  const { stdout } = await run(WHISPER_BIN, ["-m", QURAN_MODEL, "-f", wav, "-l", "ar", "--no-timestamps", "-np"],
    { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
  return arabicWords(stdout);
}

function openingOf(surah: number, ayah: number): string[] {
  const a = loadBySurah().get(surah)?.find((x) => x.ayah === ayah);
  if (!a) return [];
  const words = ayah === 1 && hasPrependedBasmala(surah) ? a.words.slice(BASMALA_WORDS) : a.words;
  return words.slice(0, OPENING_WORDS);
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const topIdx = args.indexOf("--top");
  const top = topIdx >= 0 ? Number(args[topIdx + 1]) : 12;
  let ids = args.filter((a, i) => !a.startsWith("--") && !(topIdx >= 0 && i === topIdx + 1));
  if (ids.length === 0) {
    const states = await prisma.trackState.findMany({
      where: { accountId: "owner", playCount: { gt: 0 } },
      orderBy: { playCount: "desc" },
      take: top,
      select: { trackId: true },
    });
    ids = states.map((s) => s.trackId);
  }

  const backupDir = path.join(os.homedir(), ".cache", "forced-align", "backups");
  await fs.mkdir(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `confirm-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const backup: { id: string; ayahTimings: unknown }[] = [];
  const totals = { late: 0, "judge-wrong": 0, unclear: 0, early: 0 };

  for (const id of ids) {
    const t = await prisma.track.findUnique({
      where: { id },
      select: { title: true, surahNumber: true, audioUrl: true, originalAudioUrl: true, ayahTimings: true, reciter: { select: { name: true } } },
    });
    const row = t?.ayahTimings as ({ method?: string; timings?: Timing[] } & Record<string, unknown>) | null;
    if (!t || !t.surahNumber || !row?.timings || row.method !== "forced") continue;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "layl-confirm-"));
    try {
      // Stored times are offsets into the original.
      const audio = await localCopy(t.originalAudioUrl ?? t.audioUrl, dir);
      const env = await loudnessEnvelope(audio);
      const verdicts = new Map(
        (await prisma.timingFeedback.findMany({ where: { trackId: id }, select: { ayah: true, verdict: true } })).map((r) => [r.ayah, r.verdict]),
      );
      const timings = row.timings.map((x) => ({ ...x })).sort((a, b) => a.startSeconds - b.startSeconds);
      const toCheck: Timing[] = [];
      const lines: string[] = [];
      let moved = 0;
      for (let i = 0; i < timings.length; i++) {
        const x = timings[i];
        if (x.ayah === 0) continue;
        const prior = verdicts.get(x.ayah);
        if (prior && prior !== "check") continue;
        const onset = voiceOnsetNear(env, x.startSeconds);
        if (onset === null) continue;
        const lit = x.startSeconds - SERVED_LEAD_SECONDS;
        if (onset - lit > EARLY_LIT_SECONDS) {
          totals.early++;
          toCheck.push(x);
          lines.push(`  ayah ${x.ayah}: lit ${(onset - lit).toFixed(2)}s early -> To check`);
          continue;
        }
        if (lit - onset <= LATE_SECONDS) continue;
        const opening = openingOf(t.surahNumber, x.ayah);
        if (opening.length === 0) continue;
        const fromVoice = openingRun(await hear(audio, onset - 0.05, dir), opening);
        const fromStored = openingRun(await hear(audio, x.startSeconds - 0.05, dir), opening);
        const decision = decide(fromVoice, fromStored, opening.length);
        totals[decision]++;
        const floor = i > 0 ? timings[i - 1].startSeconds + 0.05 : 0;
        if (decision === "late" && onset > floor) {
          const old = x.startSeconds;
          x.startSeconds = onset;
          if (i > 0 && (Math.abs(timings[i - 1].endSeconds - old) < 0.01 || timings[i - 1].endSeconds > onset)) {
            timings[i - 1].endSeconds = onset;
          }
          moved++;
        } else if (decision === "unclear" || decision === "late") {
          // Late by the words but not movable without passing the ayah before
          // (its stored start is after this one's voice — that one is wrong
          // too), which only a person can sort out. Dropped silently once:
          // Al-Qiyamah 24 (Maher), whose stored start has lost "ووجوه".
          toCheck.push(x);
        }
        lines.push(
          `  ayah ${x.ayah}: lit ${(lit - onset).toFixed(2)}s after the voice found; opening words ${fromVoice} from there, ${fromStored} from the stored start -> ${decision}`,
        );
      }
      console.log(`${t.title} — ${t.reciter.name}: ${moved} moved, ${toCheck.length} to check`);
      if (lines.length) console.log(lines.join("\n"));
      if (apply) {
        if (moved) {
          backup.push({ id, ayahTimings: row });
          await fs.writeFile(backupFile, JSON.stringify(backup));
          await prisma.track.update({ where: { id }, data: { ayahTimings: { ...row, timings } } });
        }
        for (const x of toCheck) {
          await prisma.timingFeedback.upsert({
            where: { trackId_ayah: { trackId: id, ayah: x.ayah } },
            create: { trackId: id, ayah: x.ayah, verdict: "check", startSeconds: x.startSeconds - SERVED_LEAD_SECONDS, endSeconds: x.endSeconds, method: "forced" },
            update: { verdict: "check", startSeconds: x.startSeconds - SERVED_LEAD_SECONDS, endSeconds: x.endSeconds, method: "forced" },
          });
        }
      }
    } catch (err) {
      console.log(`${t.title} — ${t.reciter.name}: skipped (${String(err).slice(0, 120)})`);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  console.log(
    `\nlate and confirmed by the words: ${totals.late}   judge heard the ayah before: ${totals["judge-wrong"]}   unclear: ${totals.unclear}   early: ${totals.early}` +
      (apply ? "" : "   (dry run: nothing written)"),
  );
  if (backup.length) console.log(`previous timelines of ${backup.length} tracks saved to ${backupFile}`);
  await prisma.$disconnect();
  measureWordsAfter(backup.map((b) => b.id));
}

if (process.argv[1]?.endsWith("timing-confirm.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
