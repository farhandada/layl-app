/**
 * Asks, of a stored follow-along timeline, whether each ayah lit is the ayah
 * being recited — the "wrong ayah" complaint, which `timings:flag` (starts
 * only) cannot see.
 *
 * For a sample of ayat it cuts the audio from the stored start for as long as
 * the ayah lasts (3-7s), transcribes that slice on its own with the detection
 * model, and asks which ayah *of this surah* the slice quotes longest
 * (three words or more, as detect-ayah.ts requires). Independent of the
 * aligner: no timing, cursor or order goes into the answer. A slice that
 * quotes nothing is "unreadable", not wrong — mujawwad defeats short slices.
 *
 * --opening asks the stricter question a tap asks: from where Follow along
 * seeks to (the ayah's first recitation, less the served lead), is the
 * ayah's own opening the first thing heard? The plain sweep counted a slice
 * as right if it quoted the ayah *anywhere*, so a tap landing mid-ayah
 * passed — the owner found five such on Maher (Al-Ma'idah 46, 48, 69, 118;
 * Al-Baqarah 278) on Nov 19 that it had called fine. Every ayah is probed
 * in this mode unless --per-track says otherwise.
 *
 * Read-only unless --apply, which puts each wrong one in To check.
 *
 *   pnpm timings:identity [trackId…] [--top N] [--per-track N] [--opening] [--control] [--apply]
 */
import "dotenv/config";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { prisma } from "@/lib/prisma";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { arabicWords, similarity, wordsMatch } from "@/lib/arabic";
import { BASMALA_WORDS, hasPrependedBasmala, loadBySurah } from "@/lib/quran-corpus";
import { publicUrl, storageKeyFor } from "@/lib/storage";

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const WHISPER_BIN = process.env.WHISPER_BIN || "whisper-cli";
const QURAN_MODEL = path.join(os.homedir(), ".cache", "whisper-models", "ggml-quran-base.bin");
/** Shorter ayat can't carry a three-word quotation through a transcript. */
const MIN_WORDS = 4;
/** Mirrors ONSET_LEAD_SECONDS in app/api/tracks/[id]/ayat/route.ts. */
const SERVED_LEAD = 0.12;
/** What a tap is judged on: the first few seconds after it. */
const OPENING_SECONDS = 4;
/**
 * How many words may come before the ayah's opening and still be a right
 * tap — the tail of the ayah before, which is early, not wrong.
 */
const OPENING_SLACK_WORDS = 2;

/**
 * Where a run of the ayah's words first appears among those heard, or -1.
 * Compared on letters across word breaks, not word by word: the Qur'an's
 * spelling joins what a transcript splits ("يَٰقَوْمِ" is one word to the
 * corpus and "يا قوم" to whisper), and Al-Ma'idah 21's right start read as
 * mid-ayah until this did.
 */
function phraseAt(heard: string[], phrase: string[], maxT: number): number {
  const want = phrase.join("");
  if (want.length < 4) return -1;
  for (let t = 0; t <= Math.min(maxT, heard.length - 1); t++) {
    for (let k = 1; k <= 4 && t + k <= heard.length; k++) {
      if (similarity(heard.slice(t, t + k).join(""), want) >= 0.75) return t;
    }
  }
  return -1;
}

function ayahOf(text: string, surah: number): { winners: number[]; run: number } {
  const words = arabicWords(text);
  const ayat = loadBySurah().get(surah) ?? [];
  let best = 0;
  const runs = new Map<number, number>();
  for (const ayah of ayat) {
    let longest = 0;
    for (let a = 0; a < ayah.words.length; a++) {
      for (let t = 0; t < words.length; t++) {
        if (!wordsMatch(ayah.words[a], words[t])) continue;
        let n = 1;
        while (a + n < ayah.words.length && t + n < words.length && wordsMatch(ayah.words[a + n], words[t + n])) n++;
        if (n > longest) longest = n;
      }
    }
    runs.set(ayah.ayah, longest);
    if (longest > best) best = longest;
  }
  if (best < 3) return { winners: [], run: best };
  return { winners: [...runs].filter(([, r]) => r === best).map(([a]) => a), run: best };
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

async function hear(audio: string, at: number, seconds: number, dir: string): Promise<string> {
  const wav = path.join(dir, "slice.wav");
  await run(FFMPEG, ["-y", "-loglevel", "error", "-ss", String(at), "-i", audio, "-t", String(seconds),
    "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav], { timeout: 60_000 });
  const { stdout } = await run(WHISPER_BIN, ["-m", QURAN_MODEL, "-f", wav, "-l", "ar", "--no-timestamps", "-np"],
    { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
  return stdout.trim();
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  // --control listens 40s past each stored start: a probe that still reads
  // "right" there is proving nothing.
  const shift = args.includes("--control") ? 40 : 0;
  const opening = args.includes("--opening");
  const opt = (name: string, dflt: number) => {
    const i = args.indexOf(name);
    return i >= 0 ? Number(args[i + 1]) : dflt;
  };
  const top = opt("--top", 12);
  const perTrack = opt("--per-track", opening ? Infinity : 15);
  const valued = new Set(["--top", "--per-track"].map((n) => args.indexOf(n) + 1).filter((i) => i > 0));
  let ids = args.filter((a, i) => !a.startsWith("--") && !valued.has(i));
  if (ids.length === 0) {
    const states = await prisma.trackState.findMany({
      where: { accountId: "owner", playCount: { gt: 0 } },
      orderBy: { playCount: "desc" }, take: top, select: { trackId: true },
    });
    ids = states.map((s) => s.trackId);
  }

  const totals = { probed: 0, right: 0, wrong: 0, unreadable: 0 };
  for (const id of ids) {
    const t = await prisma.track.findUnique({
      where: { id },
      select: { title: true, surahNumber: true, audioUrl: true, originalAudioUrl: true, ayahTimings: true,
        reciter: { select: { name: true } } },
    });
    const tl = t && parseAyahTimeline(t.ayahTimings);
    if (!t || !tl || !t.surahNumber) continue;
    const surah = tl.surahNumber ?? t.surahNumber;
    const corpus = new Map((loadBySurah().get(surah) ?? []).map((a) => [a.ayah, a.words]));
    // The ayah's own words: the corpus prints the Basmala inside ayah 1.
    const own = (ayah: number) => {
      const w = corpus.get(ayah) ?? [];
      return ayah === 1 && hasPrependedBasmala(surah) ? w.slice(BASMALA_WORDS) : w;
    };
    // A tap seeks to an ayah's first recitation; the view lists each once.
    const firsts = [...new Map([...tl.timings].reverse().map((x) => [x.ayah, x])).values()]
      .sort((a, b) => a.startSeconds - b.startSeconds);
    const candidates = (opening ? firsts : tl.timings)
      .filter((x) => x.ayah > 0 && own(x.ayah).length >= (opening ? 2 : MIN_WORDS));
    const step = Math.max(1, candidates.length / Math.min(perTrack, candidates.length));
    const sample = candidates.filter((_, i) => Math.floor(i % step) === 0).slice(0, perTrack);

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "timing-identity-"));
    const lines: string[] = [];
    let right = 0, wrong = 0, unreadable = 0;
    try {
      const audio = await localCopy(t.originalAudioUrl ?? t.audioUrl, dir);
      for (const x of sample) {
        let why: string;
        if (opening) {
          const at = Math.max(0, x.startSeconds - (tl.method === "published" ? 0 : SERVED_LEAD)) + shift;
          const text = await hear(audio, at, OPENING_SECONDS, dir);
          const heardWords = arabicWords(text);
          const words = own(x.ayah);
          if (phraseAt(heardWords, words.slice(0, 2), OPENING_SLACK_WORDS) >= 0) { right++; continue; }
          // Not the opening. Its second and third words first: the first
          // word lost to a late start is the "wa" the owner hears clipped,
          // which is late, not lost.
          if (words.length >= 3 && phraseAt(heardWords, words.slice(1, 3), 1) >= 0) {
            why = "first word clipped";
          } else {
            // Any later pair of its own words heard first means the tap
            // landed inside the ayah — two words is enough here, since a
            // four-second slice often holds no more (Al-Ma'idah 46: the tap
            // played only "وآتيناه الإنجيل").
            let inside = -1;
            for (let j = 2; j + 1 < words.length && inside < 0; j++) {
              if (phraseAt(heardWords, words.slice(j, j + 2), 1) >= 0) inside = j;
            }
            const heard = ayahOf(text, surah);
            if (inside >= 0) why = `starts mid-ayah, at word ${inside + 1}`;
            else if (heard.winners.length > 0) why = `heard ${heard.winners.join("/")}`;
            else { unreadable++; continue; }
          }
        } else {
          const seconds = Math.min(7, Math.max(3, x.endSeconds - x.startSeconds));
          const heard = ayahOf(await hear(audio, x.startSeconds + shift, seconds, dir), surah);
          if (heard.winners.length === 0) { unreadable++; continue; }
          if (heard.winners.includes(x.ayah)) { right++; continue; }
          why = `heard ${heard.winners.join("/")} (${heard.run} words)`;
        }
        wrong++;
        lines.push(`  ayah ${x.ayah} at ${x.startSeconds.toFixed(1)}s: ${why}`);
        if (apply && !shift) {
          const prior = await prisma.timingFeedback.findUnique({ where: { trackId_ayah: { trackId: id, ayah: x.ayah } } });
          if (prior && prior.verdict !== "check") continue;
          await prisma.timingFeedback.upsert({
            where: { trackId_ayah: { trackId: id, ayah: x.ayah } },
            create: { trackId: id, ayah: x.ayah, verdict: "check", startSeconds: x.startSeconds, endSeconds: x.endSeconds, method: tl.method },
            update: { verdict: "check", startSeconds: x.startSeconds, endSeconds: x.endSeconds, method: tl.method },
          });
        }
      }
    } catch (err) {
      lines.push(`  error: ${(err as Error).message}`);
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
    totals.probed += sample.length; totals.right += right; totals.wrong += wrong; totals.unreadable += unreadable;
    console.log(`${t.title} — ${t.reciter.name} [${tl.method}] ${id}: ${right} right, ${wrong} wrong, ${unreadable} unreadable`);
    if (lines.length) console.log(lines.join("\n"));
  }
  console.log(`\n${totals.probed} probed: ${totals.right} right, ${totals.wrong} wrong, ${totals.unreadable} unreadable` +
    (apply ? " — wrong ones put in To check" : " (dry run)"));
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
