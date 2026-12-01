/**
 * The follow-along timing benchmark: recordings whose every ayah start is
 * known exactly, run through the real aligner, and scored the way the owner
 * judges by ear — so a change to alignment is measured, not listened to.
 *
 *   pnpm timings:bench fetch          download the per-ayah recordings (cached)
 *   pnpm timings:bench build          join them into recordings + truth (cached)
 *   pnpm timings:bench run [ids…]     align each on a throwaway track, score, save
 *   pnpm timings:bench score [file]   re-score a saved run (default: the latest)
 *   pnpm timings:bench judge [file]   how timings:flag's audio-only check agrees with the truth
 *   pnpm timings:bench whatif [file]  the score if starts were moved onto the measured voice onset
 *   pnpm timings:bench self-test      prove the scorer catches known errors
 *   pnpm timings:bench all            fetch, build, run
 *
 * Why (Nov 2026): the timing loop was the owner listening to ayat in Check
 * timings and saying Right / Early / Late / Cut off / Wrong ayah, and their
 * ear was the bottleneck — two verdicts in days. A machine can't judge
 * without a truth to judge against, and the only one in the database, the
 * 1,009 timelines mp3quran publishes, measured 100-300 ms ahead of the voice:
 * they mark the pause, not the sound. So the truth is built. everyayah.com
 * publishes each ayah as its own file, cut from the reciter's continuous
 * recitation at the pause; decoded and joined back sample for sample, the
 * file boundaries are exact, and each ayah's first sound is measured inside
 * its own file, where nothing comes before it but silence.
 *
 * The scenarios are the shapes that have broken alignment before: a plain
 * surah with its Basmala, openings on the muqatta'at (Ya-Sin, Al-Baqarah), a
 * Taraweeh shape (Al-Fatihah, then the surah, a rakah's silence, Al-Fatihah
 * again), and a reciter going back over ayat.
 *
 * Verdicts are the owner's, in numbers. The app lights an ayah at its stored
 * start less ONSET_LEAD (0.12 s), and the owner's first verdicts put the line
 * at 30 ms: lit 30 ms after the voice read as fine, 40-80 ms as clipped.
 * Lit more than 350 ms before it is early (timings:flag's margin). A start a
 * second or more out, or outside its own ayah, is the wrong ayah.
 *
 * Writes only throwaway rows (a "Bench" reciter, draft tracks with an
 * example.test source) and their files, all deleted whether a run passes,
 * fails or throws. Needs FORCED_ALIGN_PYTHON for forced alignment, which is
 * what production's timelines are made with; without it the run says so.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  backgroundLevel,
  loudnessEnvelope,
  onsetNear,
  snapStartsToVoice,
  sustainedOnset,
  voiceLevel,
  voiceOnsetNear,
} from "../lib/audio-onset";

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const ROOT = path.join(os.homedir(), ".cache", "layl-bench");
const SOURCE = path.join(ROOT, "everyayah");
const BUILT = path.join(ROOT, "recordings");
const RESULTS = path.join(ROOT, "results");
const RATE = 44100;
/** Mirrors ONSET_LEAD_SECONDS in app/api/tracks/[id]/ayat/route.ts. */
const SERVED_LEAD = 0.12;
const LATE_SECONDS = 0.03;
const EARLY_SECONDS = 0.35;
const WRONG_SECONDS = 1.0;

const RECITERS = [
  { folder: "Alafasy_128kbps", name: "Alafasy" },
  { folder: "Husary_128kbps_Mujawwad", name: "Husary (mujawwad)" },
  { folder: "Abdul_Basit_Mujawwad_128kbps", name: "Abdul Basit (mujawwad)" },
  { folder: "MaherAlMuaiqly128kbps", name: "Maher Al-Muaiqly" },
  { folder: "Saood_ash-Shuraym_128kbps", name: "Al-Shuraim" },
  { folder: "ahmed_ibn_ali_al_ajamy_128kbps", name: "Al-Ajmy" },
];

type Segment =
  | { kind: "ayah"; surah: number; ayah: number; as?: number }
  | { kind: "silence"; seconds: number };

type Scenario = {
  id: string;
  surah: number;
  ayahStart: number;
  ayahEnd: number;
  segments: Segment[];
};

const range = (surah: number, a: number, b: number): Segment[] =>
  Array.from({ length: b - a + 1 }, (_, i) => ({ kind: "ayah" as const, surah, ayah: a + i }));
/** The Basmala as reciters say it before a surah: Al-Fatihah 1, carried as ayah 0. */
const basmala: Segment = { kind: "ayah", surah: 1, ayah: 1, as: 0 };
const fatihah = (): Segment[] => range(1, 1, 7).map((s) => ({ ...s, as: -1 }));
const gap = (seconds: number): Segment => ({ kind: "silence", seconds });

function scenariosFor(): Scenario[] {
  return [
    { id: "mulk", surah: 67, ayahStart: 1, ayahEnd: 30, segments: [basmala, ...range(67, 1, 30)] },
    { id: "naba", surah: 78, ayahStart: 1, ayahEnd: 40, segments: [basmala, ...range(78, 1, 40)] },
    { id: "duha", surah: 93, ayahStart: 1, ayahEnd: 11, segments: [basmala, ...range(93, 1, 11)] },
    { id: "ikhlas", surah: 112, ayahStart: 1, ayahEnd: 4, segments: [basmala, ...range(112, 1, 4)] },
    { id: "yasin", surah: 36, ayahStart: 1, ayahEnd: 21, segments: [basmala, ...range(36, 1, 21)] },
    { id: "baqarah", surah: 2, ayahStart: 1, ayahEnd: 10, segments: [basmala, ...range(2, 1, 10)] },
    {
      // Two rakahs: Al-Fatihah before each half, a rakah's silence between.
      id: "taraweeh",
      surah: 67,
      ayahStart: 1,
      ayahEnd: 30,
      segments: [...fatihah(), gap(2), ...range(67, 1, 15), gap(30), ...fatihah(), gap(2), ...range(67, 16, 30)],
    },
    {
      // Going back: 1-10, then 6-10 again, then on to 20.
      id: "repeat",
      surah: 67,
      ayahStart: 1,
      ayahEnd: 20,
      segments: [basmala, ...range(67, 1, 10), gap(1), ...range(67, 6, 10), ...range(67, 11, 20)],
    },
  ];
}

const pad3 = (n: number) => String(n).padStart(3, "0");
const fileOf = (folder: string, surah: number, ayah: number) =>
  path.join(SOURCE, folder, `${pad3(surah)}${pad3(ayah)}.mp3`);

// ---- fetch ---------------------------------------------------------------

async function fetchAll() {
  const want = new Set<string>();
  for (const s of scenariosFor()) for (const seg of s.segments) if (seg.kind === "ayah") want.add(`${seg.surah}:${seg.ayah}`);
  let got = 0;
  let bytes = 0;
  for (const r of RECITERS) {
    await fs.mkdir(path.join(SOURCE, r.folder), { recursive: true });
    for (const key of want) {
      const [surah, ayah] = key.split(":").map(Number);
      const dest = fileOf(r.folder, surah, ayah);
      if (existsSync(dest)) continue;
      const url = `https://everyayah.com/data/${r.folder}/${pad3(surah)}${pad3(ayah)}.mp3`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await fs.writeFile(dest, buf);
      got++;
      bytes += buf.length;
    }
    console.log(`  ${r.name}: ${want.size} ayat on disk`);
  }
  console.log(`fetched ${got} files, ${(bytes / 1e6).toFixed(1)} MB`);
}

// ---- build ---------------------------------------------------------------

async function decode(file: string): Promise<Float32Array> {
  const { stdout } = await run(FFMPEG, ["-v", "error", "-i", file, "-f", "f32le", "-ac", "1", "-ar", String(RATE), "-"], {
    encoding: "buffer",
    maxBuffer: 1 << 30,
  });
  const buf = stdout as unknown as Buffer;
  return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4).slice();
}

/** 10 ms RMS frames in dB. */
function envelope(pcm: Float32Array): Float64Array {
  const hop = RATE / 100;
  const n = Math.floor(pcm.length / hop);
  const out = new Float64Array(n);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) sum += pcm[i] * pcm[i];
    out[f] = 10 * Math.log10(sum / hop + 1e-12);
  }
  return out;
}

/**
 * Where the voice starts and stops inside one ayah's own file. Nothing comes
 * before the ayah in its file but the lead-in, so the first syllable found
 * from the file's start is the ayah's.
 *
 * Certain only when the file doesn't open already inside that syllable (the
 * cut may have gone through it, putting the true start before the file), and
 * when the start holds with the line drawn 6 dB lower. An uncertain start is
 * scored for which ayah it is, never for early or late.
 */
function voiceSpan(env: Float64Array): { onset: number; end: number; certain: boolean } {
  const voice = voiceLevel(env);
  const background = backgroundLevel(env);
  const first = sustainedOnset(env, 0, env.length, voice, background);
  if (first === null) return { onset: 0, end: env.length / 100, certain: false };
  const line = Math.max(voice - 18, background + 8);
  let last = env.length - 1;
  while (last > first && env[last] < line) last--;
  const lower = sustainedOnset(env, 0, env.length, voice, background - 6);
  const certain = first > 0 && lower !== null && Math.abs(first - lower) <= 3;
  return { onset: first / 100, end: (last + 1) / 100, certain };
}

type TruthAyah = {
  ayah: number;
  /** Where its file begins in the recording. */
  fileStart: number;
  onset: number;
  voiceEnd: number;
  fileEnd: number;
  /** False where the first sound can't be placed exactly (see voiceSpan). */
  certain?: boolean;
};
type Truth = {
  id: string;
  reciter: string;
  folder: string;
  surah: number;
  ayahStart: number;
  ayahEnd: number;
  duration: number;
  ayat: TruthAyah[];
  /** Stretches that are not the surah (Al-Fatihah in a Taraweeh, silence). */
  foreign: { from: number; to: number; what: string }[];
};

async function buildAll() {
  await fs.mkdir(BUILT, { recursive: true });
  for (const r of RECITERS) {
    for (const s of scenariosFor()) {
      const id = `${r.folder}__${s.id}`;
      const mp3 = path.join(BUILT, `${id}.mp3`);
      const truthFile = path.join(BUILT, `${id}.json`);
      if (existsSync(mp3) && existsSync(truthFile)) continue;
      const parts: Float32Array[] = [];
      const truth: Truth = {
        id,
        reciter: r.name,
        folder: r.folder,
        surah: s.surah,
        ayahStart: s.ayahStart,
        ayahEnd: s.ayahEnd,
        duration: 0,
        ayat: [],
        foreign: [],
      };
      let at = 0;
      for (const seg of s.segments) {
        let pcm: Float32Array;
        if (seg.kind === "silence") {
          pcm = new Float32Array(Math.round(seg.seconds * RATE));
          truth.foreign.push({ from: at / RATE, to: (at + pcm.length) / RATE, what: "silence" });
        } else {
          pcm = await decode(fileOf(r.folder, seg.surah, seg.ayah));
          const span = voiceSpan(envelope(pcm));
          const start = at / RATE;
          if (seg.as === -1) {
            truth.foreign.push({ from: start, to: start + pcm.length / RATE, what: `Al-Fatihah ${seg.ayah}` });
          } else {
            truth.ayat.push({
              ayah: seg.as ?? seg.ayah,
              fileStart: start,
              onset: start + span.onset,
              voiceEnd: start + span.end,
              fileEnd: start + pcm.length / RATE,
              certain: span.certain,
            });
          }
        }
        parts.push(pcm);
        at += pcm.length;
      }
      truth.duration = at / RATE;
      const all = new Float32Array(at);
      let o = 0;
      for (const p of parts) {
        all.set(p, o);
        o += p.length;
      }
      const raw = path.join(BUILT, `${id}.f32`);
      await fs.writeFile(raw, Buffer.from(all.buffer));
      // Stored the way imports are: constant-bitrate MP3 (lib/extract.ts).
      await run(FFMPEG, ["-v", "error", "-y", "-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", raw, "-c:a", "libmp3lame", "-b:a", "160k", mp3]);
      await fs.rm(raw);
      // The encoder adds a delay that a decoder is told to remove; if it
      // didn't, every truth time would be off by it. Checked, not assumed.
      const back = await decode(mp3);
      const drift = Math.abs(back.length - all.length) / RATE;
      let offset = 0;
      {
        const a = envelope(all);
        const b = envelope(back);
        let best = Infinity;
        for (let lag = -10; lag <= 10; lag++) {
          let d = 0;
          for (let f = 100; f < Math.min(a.length, b.length) - 100; f += 7) d += Math.abs(a[f] - b[f + lag]);
          if (d < best) {
            best = d;
            offset = lag * 10;
          }
        }
      }
      if (drift > 0.05 || offset !== 0) throw new Error(`${id}: encoded file is ${drift.toFixed(3)}s longer and ${offset}ms shifted`);
      await fs.writeFile(truthFile, JSON.stringify(truth));
      console.log(`  ${id}: ${(truth.duration / 60).toFixed(1)} min, ${truth.ayat.length} ayat`);
    }
  }
}

// ---- score ---------------------------------------------------------------

type Stored = { ayah: number; startSeconds: number; endSeconds: number };
type Verdict = "right" | "late" | "early" | "wrong" | "missing" | "unsure";
type Scored = {
  ayah: number;
  verdict: Verdict;
  /** Lit time less the voice's first sound, seconds: + is late. */
  litError: number | null;
  cutOff: boolean;
  /** The stored start it was matched to. */
  start?: number;
};

/**
 * The owner's verdict, from the numbers. Occurrences are matched in order, so
 * an ayah recited twice is scored twice and a timeline that only lit it once
 * has one of them missing.
 */
function scoreRecording(truth: Truth, stored: Stored[], lead = SERVED_LEAD) {
  const used = new Set<number>();
  const byTime = stored.map((s, i) => ({ ...s, i })).sort((a, b) => a.startSeconds - b.startSeconds);
  const out: Scored[] = [];
  for (const t of truth.ayat) {
    const cand = byTime.find((s) => s.ayah === t.ayah && !used.has(s.i) && s.endSeconds > t.fileStart - 2);
    if (!cand) {
      out.push({ ayah: t.ayah, verdict: "missing", litError: null, cutOff: false });
      continue;
    }
    used.add(cand.i);
    const lit = cand.startSeconds - lead;
    const err = lit - t.onset;
    let verdict: Verdict = "right";
    if (Math.abs(err) > WRONG_SECONDS || cand.startSeconds > t.voiceEnd || cand.endSeconds < t.onset) verdict = "wrong";
    else if (t.certain === false) verdict = "unsure";
    else if (err > LATE_SECONDS) verdict = "late";
    else if (err < -EARLY_SECONDS) verdict = "early";
    // Off while the reciter is still on it: the highlight leaves early.
    const cutOff = verdict !== "wrong" && cand.endSeconds < t.voiceEnd - 0.15;
    out.push({ ayah: t.ayah, verdict, litError: err, cutOff, start: cand.startSeconds });
  }
  // Lit over what isn't the surah for more than a second.
  const overForeign = stored.filter((s) =>
    truth.foreign.some((f) => f.what !== "silence" && Math.min(s.endSeconds, f.to) - Math.max(s.startSeconds, f.from) > 1),
  ).length;
  return { ayat: out, overForeign };
}

function summarize(label: string, scored: Scored[], overForeign = 0) {
  const n = scored.length;
  const count = (v: Verdict) => scored.filter((s) => s.verdict === v).length;
  const errs = scored.filter((s) => s.litError !== null && s.verdict !== "wrong" && s.verdict !== "unsure").map((s) => Math.abs(s.litError!) * 1000);
  errs.sort((a, b) => a - b);
  const q = (p: number) => (errs.length ? Math.round(errs[Math.floor(p * (errs.length - 1))]) : NaN);
  const scoredN = n - count("unsure");
  const pct = (k: number) => `${((100 * k) / Math.max(1, scoredN)).toFixed(0)}%`;
  const cut = scored.filter((s) => s.cutOff).length;
  console.log(
    `${label.padEnd(34)} ${String(n).padStart(4)} ayat  right ${pct(count("right")).padStart(4)}  late ${String(count("late")).padStart(3)}` +
      `  early ${String(count("early")).padStart(3)}  wrong ${String(count("wrong")).padStart(3)}  missing ${String(count("missing")).padStart(3)}` +
      `  cut-off ${String(cut).padStart(3)}  unsure ${String(count("unsure")).padStart(3)}  |err| p50 ${q(0.5)}ms p90 ${q(0.9)}ms` +
      (overForeign ? `  lit over Fatihah ${overForeign}` : ""),
  );
  return { n, right: count("right"), late: count("late"), early: count("early"), wrong: count("wrong"), missing: count("missing"), unsure: count("unsure"), cut };
}

type RunFile = {
  at: string;
  git: string;
  forced: boolean;
  recordings: { id: string; outcome: string; stored: Stored[] | null }[];
};

async function scoreRun(file: string) {
  const runData = JSON.parse(await fs.readFile(file, "utf8")) as RunFile;
  console.log(`run ${path.basename(file)} at ${runData.git}, forced alignment ${runData.forced ? "on" : "OFF"}\n`);
  const all: Scored[] = [];
  const byScenario = new Map<string, Scored[]>();
  const byReciter = new Map<string, Scored[]>();
  let foreignTotal = 0;
  for (const rec of runData.recordings) {
    const truth = JSON.parse(await fs.readFile(path.join(BUILT, `${rec.id}.json`), "utf8")) as Truth;
    const scenario = rec.id.split("__")[1];
    if (!rec.stored) {
      const missing = truth.ayat.map((t) => ({ ayah: t.ayah, verdict: "missing" as const, litError: null, cutOff: false }));
      summarize(`${truth.reciter} / ${scenario} (${rec.outcome})`, missing);
      all.push(...missing);
      continue;
    }
    const { ayat, overForeign } = scoreRecording(truth, rec.stored);
    foreignTotal += overForeign;
    summarize(`${truth.reciter} / ${scenario}`, ayat, overForeign);
    all.push(...ayat);
    byScenario.set(scenario, [...(byScenario.get(scenario) ?? []), ...ayat]);
    byReciter.set(truth.reciter, [...(byReciter.get(truth.reciter) ?? []), ...ayat]);
  }
  console.log("\nby scenario");
  for (const [k, v] of byScenario) summarize(`  ${k}`, v);
  console.log("by reciter");
  for (const [k, v] of byReciter) summarize(`  ${k}`, v);
  console.log("");
  return summarize("ALL", all, foreignTotal);
}

// ---- judge ---------------------------------------------------------------

async function judgeRun(file: string) {
  const runData = JSON.parse(await fs.readFile(file, "utf8")) as RunFile;
  type Row = { truth: Verdict; flagLate: number | null; voiceLate: number | null; reciter: string };

  const rows: Row[] = [];
  for (const rec of runData.recordings) {
    if (!rec.stored) continue;
    const truth = JSON.parse(await fs.readFile(path.join(BUILT, `${rec.id}.json`), "utf8")) as Truth;
    const env = await loudnessEnvelope(path.join(BUILT, `${rec.id}.mp3`));
    for (const sc of scoreRecording(truth, rec.stored).ayat) {
      if (sc.ayah === 0 || sc.start === undefined || sc.verdict === "unsure" || sc.verdict === "missing") continue;
      const onset = onsetNear(env, sc.start);
      const vo = voiceOnsetNear(env, sc.start);
      rows.push({
        truth: sc.verdict,
        flagLate: onset === null ? null : sc.start - SERVED_LEAD - onset,
        voiceLate: vo === null ? null : sc.start - SERVED_LEAD - vo,
        reciter: truth.reciter,
      });
    }
  }
  const truthLate = rows.filter((r) => r.truth === "late").length;
  const truthRight = rows.filter((r) => r.truth === "right").length;
  console.log(`${rows.length} ayat with a certain truth: ${truthLate} late, ${truthRight} right, ${rows.filter((r) => r.truth === "early").length} early, ${rows.filter((r) => r.truth === "wrong").length} wrong`);
  console.log(`no onset found by the check (it stays silent on these): ${rows.filter((r) => r.flagLate === null).length}\n`);
  console.log("late line   catches late   false alarms on right   flags in all");
  for (const line of [0.0, 0.02, 0.03, 0.05, 0.07, 0.1, 0.15]) {
    const flagged = (r: Row) => r.flagLate !== null && (r.flagLate > line || -r.flagLate > EARLY_SECONDS);
    const caught = rows.filter((r) => r.truth === "late" && flagged(r)).length;
    const fa = rows.filter((r) => r.truth === "right" && flagged(r)).length;
    console.log(
      `  ${(line * 1000).toFixed(0).padStart(4)} ms     ${String(caught).padStart(4)}/${truthLate}          ${String(fa).padStart(4)}/${truthRight}               ${rows.filter(flagged).length}` +
        (line === 0.1 ? "   <- timings:flag today" : ""),
    );
  }
  console.log("\nthe same sweep with voiceOnsetNear (lib/audio-onset.ts), what timings:flag now uses");
  console.log("late line   catches late   false alarms on right   catches early   flags in all");
  const truthEarly = rows.filter((r) => r.truth === "early").length;
  for (const line of [0.0, 0.02, 0.03, 0.05, 0.07, 0.1]) {
    const flagged = (r: Row) => r.voiceLate !== null && (r.voiceLate > line || -r.voiceLate > EARLY_SECONDS);
    const caught = rows.filter((r) => r.truth === "late" && flagged(r)).length;
    const fa = rows.filter((r) => r.truth === "right" && flagged(r)).length;
    const ce = rows.filter((r) => r.truth === "early" && flagged(r)).length;
    console.log(
      `  ${(line * 1000).toFixed(0).padStart(4)} ms     ${String(caught).padStart(4)}/${truthLate}          ${String(fa).padStart(4)}/${truthRight}             ${String(ce).padStart(4)}/${truthEarly}        ${rows.filter(flagged).length}`,
    );
  }
  {
    const flaggedOld = (r: Row) => r.flagLate !== null && (r.flagLate > 0.1 || -r.flagLate > EARLY_SECONDS);
    console.log(`  (timings:flag today catches early ${rows.filter((r) => r.truth === "early" && flaggedOld(r)).length}/${truthEarly})`);
    const errs = rows.filter((r) => r.voiceLate !== null && r.truth !== "wrong").map((r) => r.voiceLate!);
    const errsOld = rows.filter((r) => r.flagLate !== null && r.truth !== "wrong").map((r) => r.flagLate!);
    console.log(`  rows measured: voice rule ${errs.length}, old rule ${errsOld.length}`);
  }
  const wrong = rows.filter((r) => r.truth === "wrong");
  const wrongFlagged = wrong.filter((r) => r.flagLate === null || r.flagLate > 0.1 || -r.flagLate > EARLY_SECONDS).length;
  console.log(`\nwrong ayat the onset check notices at all: ${wrongFlagged}/${wrong.length} (wrong ayat are timings:identity's job)`);
}


/**
 * What the score would be if every stored start were moved onto its voice
 * by snapStartsToVoice (lib/audio-onset.ts) — the check used as the fix, and
 * the same function timings:snap applies.
 */
async function whatIfRun(file: string) {
  const runData = JSON.parse(await fs.readFile(file, "utf8")) as RunFile;
  const before: Scored[] = [];
  const after: Scored[] = [];
  let moved = 0;
  for (const rec of runData.recordings) {
    if (!rec.stored) continue;
    const truth = JSON.parse(await fs.readFile(path.join(BUILT, `${rec.id}.json`), "utf8")) as Truth;
    const env = await loudnessEnvelope(path.join(BUILT, `${rec.id}.mp3`));
    const snapped = snapStartsToVoice(rec.stored, env);
    const fixed = snapped.timings;
    moved += snapped.moved;
    const b = scoreRecording(truth, rec.stored).ayat;
    const a = scoreRecording(truth, fixed).ayat;
    if (process.env.BENCH_DEBUG) {
      a.forEach((x, i) => {
        if (x.verdict === "late" && b[i].verdict !== "late") {
          const t = truth.ayat[i];
          console.log(`  made late: ${rec.id} ayah ${x.ayah}: truth ${t.onset.toFixed(2)} was ${b[i].start?.toFixed(2)} (${b[i].verdict}) now ${x.start?.toFixed(2)}`);
        }
      });
    }
    before.push(...b);
    after.push(...a);
  }
  console.log(`${moved} starts moved\n`);
  summarize("as aligned", before);
  summarize("starts moved to the voice onset", after);
}

// ---- self-test -----------------------------------------------------------

/**
 * The scorer is the judge, so it is checked first: a timeline that is the
 * truth itself must score right throughout, and each kind of error put into
 * it must come back as that verdict and nothing else.
 */
function selfTest() {
  const truth: Truth = {
    id: "t",
    reciter: "t",
    folder: "t",
    surah: 1,
    ayahStart: 1,
    ayahEnd: 3,
    duration: 30,
    ayat: [
      { ayah: 1, fileStart: 0, onset: 0.5, voiceEnd: 8, fileEnd: 9 },
      { ayah: 2, fileStart: 9, onset: 9.4, voiceEnd: 18, fileEnd: 19 },
      { ayah: 3, fileStart: 19, onset: 19.3, voiceEnd: 28, fileEnd: 29 },
    ],
    foreign: [],
  };
  // Stored as the aligner would: start on the onset, end at the next start.
  const perfect: Stored[] = truth.ayat.map((t, i) => ({
    ayah: t.ayah,
    startSeconds: t.onset,
    endSeconds: truth.ayat[i + 1]?.onset ?? t.voiceEnd + 0.3,
  }));
  let failed = 0;
  const expect = (label: string, stored: Stored[], want: Verdict[], wantCut = false) => {
    const got = scoreRecording(truth, stored).ayat;
    const ok = got.every((g, i) => g.verdict === want[i]) && got.some((g) => g.cutOff) === wantCut;
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(40)} ${got.map((g) => g.verdict + (g.cutOff ? "+cut" : "")).join(" ")}`);
  };
  const shift = (i: number, by: number) => perfect.map((s, j) => (j === i ? { ...s, startSeconds: s.startSeconds + by } : s));
  expect("the truth itself", perfect, ["right", "right", "right"]);
  expect("ayah 2 stored 40 ms after its onset (+lead)", shift(1, SERVED_LEAD + 0.04), ["right", "late", "right"]);
  expect("ayah 2 stored 30 ms after, past lead (fine)", shift(1, SERVED_LEAD + 0.025), ["right", "right", "right"]);
  expect("ayah 2 lit 0.5 s early", shift(1, -0.5 + SERVED_LEAD), ["right", "early", "right"]);
  expect("ayah 2 placed 3 s late", shift(1, 3), ["right", "wrong", "right"]);
  expect("ayah 2 dropped", perfect.filter((s) => s.ayah !== 2), ["right", "missing", "right"]);
  {
    // An uncertain truth is never called late or early, but is still wrong.
    const saved = truth.ayat[1].certain;
    truth.ayat[1].certain = false;
    expect("uncertain ayah 2, 40 ms late: unsure", shift(1, SERVED_LEAD + 0.04), ["right", "unsure", "right"]);
    expect("uncertain ayah 2, 3 s off: still wrong", shift(1, 3), ["right", "wrong", "right"]);
    truth.ayat[1].certain = saved;
  }
  expect(
    "ayah 1 switched off 2 s before its end",
    perfect.map((s, j) => (j === 0 ? { ...s, endSeconds: 6 } : s)),
    ["right", "right", "right"],
    true,
  );
  console.log(failed ? `\n${failed} failed` : "\nscorer: all passed");
  return failed;
}

// ---- run -----------------------------------------------------------------

async function runAll(only: string[]) {
  const [{ prisma }, { alignTrack }, { publicUrl }] = await Promise.all([
    import("../lib/prisma"),
    import("../lib/align-track"),
    import("../lib/storage"),
  ]);
  if ((process.env.STORAGE_DRIVER ?? "local") === "r2") throw new Error("Run against local storage, not R2.");
  const forced = Boolean(process.env.FORCED_ALIGN_PYTHON);
  if (!forced) console.log("FORCED_ALIGN_PYTHON is not set: this measures whisper timings, not what production stores.\n");
  const truths = (await fs.readdir(BUILT)).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
  const ids = truths.filter((id) => only.length === 0 || only.some((o) => id.includes(o))).sort();
  const git = (await run("git", ["rev-parse", "--short", "HEAD"])).stdout.trim();
  const out: RunFile = { at: new Date().toISOString(), git, forced, recordings: [] };
  await fs.mkdir(RESULTS, { recursive: true });
  const resultFile = path.join(RESULTS, `${out.at.replace(/[:.]/g, "-")}.json`);

  const reciter = await prisma.reciter.upsert({
    where: { name: "Bench (temporary)" },
    create: { id: `bench-${Date.now()}`, name: "Bench (temporary)" },
    update: {},
  });
  const storageDir = path.join(process.cwd(), "storage", "audio");
  try {
    for (const id of ids) {
      const truth = JSON.parse(await fs.readFile(path.join(BUILT, `${id}.json`), "utf8")) as Truth;
      const key = `audio/bench-${id}.mp3`;
      await fs.copyFile(path.join(BUILT, `${id}.mp3`), path.join(storageDir, `bench-${id}.mp3`));
      const track = await prisma.track.create({
        data: {
          reciterId: reciter.id,
          title: `Bench ${id}`,
          surahNumber: truth.surah,
          ayahStart: truth.ayahStart,
          ayahEnd: truth.ayahEnd,
          audioUrl: publicUrl(key),
          durationSeconds: Math.round(truth.duration),
          sourceUrl: `https://example.test/bench/${id}`,
        },
      });
      const t0 = Date.now();
      try {
        const outcome = await alignTrack(track.id, {});
        const row = await prisma.track.findUnique({ where: { id: track.id }, select: { ayahTimings: true } });
        const stored = ((row?.ayahTimings as { timings?: Stored[] } | null)?.timings ?? null) as Stored[] | null;
        out.recordings.push({ id, outcome: outcome.ok ? outcome.method : outcome.reason, stored });
        console.log(`  ${id}: ${outcome.ok ? outcome.method : `refused — ${outcome.reason}`} in ${Math.round((Date.now() - t0) / 1000)}s`);
      } finally {
        await prisma.track.delete({ where: { id: track.id } }).catch(() => {});
        await fs.rm(path.join(storageDir, `bench-${id}.mp3`), { force: true });
      }
      // Saved as it goes, so a run that dies still has its scores.
      await fs.writeFile(resultFile, JSON.stringify(out));
    }
  } finally {
    const left = await prisma.track.count({ where: { reciterId: reciter.id } });
    if (left === 0) await prisma.reciter.delete({ where: { id: reciter.id } }).catch(() => {});
    const stray = (await fs.readdir(storageDir)).filter((f) => f.startsWith("bench-"));
    if (left || stray.length) console.log(`LEAK: ${left} bench tracks and ${stray.length} bench files left behind`);
    await prisma.$disconnect();
  }
  console.log("");
  await scoreRun(resultFile);
}

async function latestRun(): Promise<string> {
  const files = (await fs.readdir(RESULTS)).filter((f) => f.endsWith(".json")).sort();
  if (!files.length) throw new Error("No saved run yet: pnpm timings:bench run");
  return path.join(RESULTS, files.at(-1)!);
}

async function main() {
  const [cmd = "all", ...rest] = process.argv.slice(2);
  if (cmd === "fetch") await fetchAll();
  else if (cmd === "build") await buildAll();
  else if (cmd === "run") await runAll(rest);
  else if (cmd === "score") await scoreRun(rest[0] ?? (await latestRun()));
  else if (cmd === "judge") await judgeRun(rest[0] ?? (await latestRun()));
  else if (cmd === "whatif") await whatIfRun(rest[0] ?? (await latestRun()));
  else if (cmd === "self-test") process.exit(selfTest() ? 1 : 0);
  else if (cmd === "all") {
    if (selfTest()) process.exit(1);
    await fetchAll();
    await buildAll();
    await runAll(rest);
  } else {
    console.error("usage: pnpm timings:bench fetch|build|run [ids…]|score [file]|judge [file]|whatif [file]|self-test|all");
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
